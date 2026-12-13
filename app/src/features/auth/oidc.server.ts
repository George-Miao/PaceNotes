import * as oidc from "openid-client";
import type { AuthConfig } from "./config.server";

type Challenge = { state: string; nonce: string; verifier: string };
export type OidcIdentity = { subject: string; admitted: boolean };

// The client also caches the issuer's verification keys and handles key rotation.
const clients = new WeakMap<AuthConfig, Promise<oidc.Configuration>>();

async function discover(config: AuthConfig): Promise<oidc.Configuration> {
  const issuer = new URL(config.issuer);
  const execute = [oidc.enableNonRepudiationChecks]; // Verify the ID token's JWS, not just TLS.
  if (issuer.protocol === "http:") execute.push(oidc.allowInsecureRequests);
  const basic = oidc.ClientSecretBasic(config.clientSecret);
  const post = oidc.ClientSecretPost(config.clientSecret);
  const client = await oidc.discovery(
    issuer,
    config.clientId,
    undefined,
    (server, client, body, headers) => {
      // Discovery describes the issuer, not the method registered for this client.
      const methods = server.token_endpoint_auth_methods_supported ?? ["client_secret_basic"];
      if (!Array.isArray(methods)) throw new Error("Invalid OIDC token authentication methods");
      const method =
        config.tokenAuthMethod ??
        (methods.includes("client_secret_basic") ? "client_secret_basic" : "client_secret_post");
      if (!methods.includes(method)) {
        throw new Error("OIDC provider does not support the client authentication method");
      }
      const authenticate = method === "client_secret_basic" ? basic : post;
      return authenticate(server, client, body, headers);
    },
    { execute, timeout: 10 },
  );
  const metadata = client.serverMetadata();
  if (metadata.issuer !== config.issuer) throw new Error("Unexpected OIDC issuer");
  for (const value of [
    metadata.authorization_endpoint,
    metadata.token_endpoint,
    metadata.jwks_uri,
  ]) {
    const url = value && URL.canParse(value) ? new URL(value) : null;
    if (
      !url ||
      url.username ||
      url.password ||
      url.href.includes("#") ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && url.origin === issuer.origin))
    ) {
      throw new Error("Invalid OIDC provider endpoint");
    }
  }
  return client;
}

function provider(config: AuthConfig): Promise<oidc.Configuration> {
  let ready = clients.get(config);
  if (!ready) {
    ready = discover(config).catch((error: unknown) => {
      clients.delete(config);
      throw error;
    });
    clients.set(config, ready);
  }
  return ready;
}

export async function beginOidcLogin(config: AuthConfig): Promise<Challenge & { url: string }> {
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const url = oidc.buildAuthorizationUrl(await provider(config), {
    redirect_uri: `${config.origin}/auth/callback`,
    scope: "openid",
    response_type: "code",
    response_mode: "query",
    code_challenge_method: "S256",
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    state,
    nonce,
    ...(config.claim && {
      claims: JSON.stringify({ id_token: { [config.claim.name]: { essential: true } } }),
    }),
  });
  return { verifier, state, nonce, url: url.href };
}

export async function finishOidcLogin(
  config: AuthConfig,
  search: string,
  challenge: Challenge,
): Promise<OidcIdentity> {
  // Proxies may rewrite Host. Never use it (or a forwarded header) to select the redirect URI.
  const callback = new URL("/auth/callback", config.origin);
  callback.search = search;
  const tokens = await oidc.authorizationCodeGrant(await provider(config), callback, {
    expectedState: challenge.state,
    expectedNonce: challenge.nonce,
    pkceCodeVerifier: challenge.verifier,
    idTokenExpected: true,
  });
  const claims = tokens.claims();
  if (
    !claims ||
    claims.iss !== config.issuer ||
    !claims.sub ||
    claims.sub.length > 255 ||
    (claims.azp !== undefined && claims.azp !== config.clientId)
  ) {
    throw new Error("Invalid OIDC identity");
  }
  const rule = config.claim;
  const value = rule && Object.hasOwn(claims, rule.name) ? claims[rule.name] : undefined;
  const admitted =
    !rule ||
    value === rule.value ||
    (Array.isArray(value) &&
      value.every((v) => typeof v === "string") &&
      value.includes(rule.value));
  // Never persist or expose upstream tokens, profiles, or the full claims set.
  return { subject: claims.sub, admitted };
}
