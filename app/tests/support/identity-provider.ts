import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createServer, type Server } from "node:http";
import { text } from "node:stream/consumers";

export async function listenLocal(server: Server) {
  const ready = Promise.withResolvers<void>();
  server.once("error", ready.reject);
  server.listen(0, "127.0.0.1", ready.resolve);
  await ready.promise;
  server.off("error", ready.reject);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP listener");
  return `http://127.0.0.1:${address.port}`;
}

function matchesClientSecretBasic(header: string | undefined, client: string, secret: string) {
  if (!header?.startsWith("Basic ")) return false;
  const pair = Buffer.from(header.slice(6), "base64").toString("utf8");
  const split = pair.indexOf(":");
  if (split < 0) return false;
  // OAuth form-encodes each value before joining with the Basic credentials separator.
  try {
    return (
      decodeURIComponent(pair.slice(0, split).replaceAll("+", " ")) === client &&
      decodeURIComponent(pair.slice(split + 1).replaceAll("+", " ")) === secret
    );
  } catch {
    return false;
  }
}

// The same signing issuer serves the offline contract tests and the loopback browser test.
export function createTestIssuer(
  origin: string,
  tokenClaims: Partial<{ iss: string; aud: string; exp: number }> = {},
) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = randomUUID();
  const client = "pacenotes-test";
  const secret = randomUUID();
  const subject = randomUUID();
  let groups: string[] = ["editors"];
  const codes = new Map<string, { nonce: string; challenge: string; redirect: string }>();
  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const json = (value: unknown, status = 200) =>
      Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
    if (url.origin !== origin) return json({}, 404);
    if (url.pathname === "/.well-known/openid-configuration") {
      return json({
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        jwks_uri: `${origin}/jwks`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (url.pathname === "/jwks")
      return json({
        keys: [{ ...publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" }],
      });
    if (url.pathname === "/authorize") {
      const q = url.searchParams;
      const redirect = new URL(q.get("redirect_uri") ?? "about:blank");
      const nonce = q.get("nonce"),
        challenge = q.get("code_challenge"),
        state = q.get("state");
      if (
        redirect.hostname !== "127.0.0.1" ||
        redirect.pathname !== "/auth/callback" ||
        q.get("client_id") !== client ||
        q.get("code_challenge_method") !== "S256" ||
        !nonce ||
        !challenge ||
        !state
      )
        return json({ error: "invalid_request" }, 400);
      const code = randomUUID();
      codes.set(code, { nonce, challenge, redirect: redirect.href });
      redirect.searchParams.set("state", state);
      redirect.searchParams.set("code", code);
      return new Response(null, { status: 302, headers: { Location: redirect.href } });
    }
    if (url.pathname === "/token" && request.method === "POST") {
      const form = new URLSearchParams(await request.text());
      const code = form.get("code") ?? "";
      const grant = codes.get(code);
      codes.delete(code);
      if (
        !grant ||
        grant.redirect !== form.get("redirect_uri") ||
        (!matchesClientSecretBasic(
          request.headers.get("authorization") ?? undefined,
          client,
          secret,
        ) &&
          !(form.get("client_id") === client && form.get("client_secret") === secret)) ||
        createHash("sha256")
          .update(form.get("code_verifier") ?? "")
          .digest("base64url") !== grant.challenge
      )
        return json({ error: "invalid_grant" }, 400);
      const now = Math.floor(Date.now() / 1000);
      const encode = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
      const payload = `${encode({ alg: "RS256", kid })}.${encode({
        iss: origin,
        sub: subject,
        aud: client,
        iat: now,
        exp: now + 120,
        auth_time: now,
        nonce: grant.nonce,
        groups,
        ...tokenClaims,
      })}`;
      return json({
        token_type: "Bearer",
        access_token: randomUUID(),
        id_token: `${payload}.${sign("RSA-SHA256", Buffer.from(payload), privateKey).toString("base64url")}`,
      });
    }
    return json({}, 404);
  }
  return {
    origin,
    client,
    secret,
    handle,
    deny() {
      groups = [];
    },
  };
}

export async function startTestIssuer() {
  const server = createServer();
  const origin = await listenLocal(server);
  const issuer = createTestIssuer(origin);
  server.on("request", async (req, res) => {
    const request = new Request(new URL(req.url ?? "/", origin), {
      method: req.method ?? "GET",
      headers: req.headers.authorization ? { Authorization: req.headers.authorization } : {},
      ...(req.method === "POST" && { body: await text(req) }),
    });
    const response = await issuer.handle(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  });
  return {
    ...issuer,
    async close() {
      server.closeAllConnections();
      await server[Symbol.asyncDispose]();
    },
  };
}
