import { spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";

export function openBrowser(url: URL): Promise<void> {
  const windows = process.platform === "win32";
  const program = windows
    ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "rundll32.exe")
    : process.platform === "darwin"
      ? "/usr/bin/open"
      : "xdg-open";
  const args = windows ? ["url.dll,FileProtocolHandler", url.href] : [url.href];
  // A desktop browser must not inherit a trip capability or API key from its launcher.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("PACENOTES_")),
  );
  const result = Promise.withResolvers<void>();
  const child = spawn(program, args, { env, stdio: "ignore", shell: false, windowsHide: true });
  const failed = () => result.reject(new Error("Could not open the system browser"));
  child.once("error", failed);
  child.once("exit", (code) => (code === 0 ? result.resolve() : failed()));
  // Some desktop launchers stay alive for the browser's entire lifetime.
  child.unref();
  return result.promise;
}

/** The callback socket is listening before its exact redirect URI is registered. */
export async function browserCode(
  { issuer, requireIssuer, state }: { issuer: string; requireIssuer: boolean; state: string },
  signal: AbortSignal,
  prepare: (redirectUri: string) => Promise<{ clientId: string; authorize: URL }>,
  open: (url: URL) => Promise<void>,
): Promise<{ clientId: string; code: string; redirectUri: string }> {
  const server = createServer();
  const expected = Buffer.from(state);
  const pending = Promise.withResolvers<{ clientId: string; code: string; redirectUri: string }>();
  const aborted = () => pending.reject(new Error("Browser authorization stopped"));
  signal.throwIfAborted();
  signal.addEventListener("abort", aborted, { once: true });
  let waiting: { clientId: string; redirect: URL } | undefined;
  server.on("request", (request, response) => {
    const end = (status: number, flushed?: () => void) => {
      response.writeHead(status, {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
        Connection: "close",
      });
      response.end(flushed);
    };
    const redirect = waiting?.redirect;
    const url = redirect && request.url && URL.parse(request.url, redirect);
    if (
      !waiting ||
      !url ||
      !redirect ||
      !request.url?.startsWith(`${redirect.pathname}?`) ||
      request.method !== "GET" ||
      request.headers.host !== redirect.host ||
      url.origin !== redirect.origin ||
      url.pathname !== redirect.pathname ||
      url.username ||
      url.password ||
      url.hash
    ) {
      return end(404);
    }
    const params = url.searchParams;
    const states = params.getAll("state");
    const actual = Buffer.from(states[0] ?? "");
    const issuers = params.getAll("iss");
    if (
      states.length !== 1 ||
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected) ||
      ((requireIssuer || issuers.length > 0) && (issuers.length !== 1 || issuers[0] !== issuer))
    ) {
      return end(400); // Ignore unrelated local traffic; do not consume the callback.
    }
    const codes = params.getAll("code");
    if (params.has("error")) {
      waiting = undefined;
      end(400, () => pending.reject(new Error("Browser authorization was not granted")));
    } else if (codes.length !== 1 || !codes[0]) {
      end(400);
    } else {
      response.setHeader("Location", `${issuer}/auth/account`);
      const result = { clientId: waiting.clientId, redirectUri: redirect.href, code: codes[0] };
      waiting = undefined;
      // Leave a translated account page, not a callback URL containing the code.
      end(303, () => pending.resolve(result));
    }
  });
  server.on("error", (error) => pending.reject(error));
  async function begin() {
    const listening = once(server, "listening", { signal });
    server.listen(0, "127.0.0.1");
    await listening;
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No browser callback address");
    const redirectUri = `http://127.0.0.1:${address.port}/callback`;
    const { clientId, authorize } = await prepare(redirectUri);
    signal.throwIfAborted();
    waiting = { clientId, redirect: new URL(redirectUri) };
    await open(authorize);
  }
  try {
    void begin().catch(pending.reject);
    return await pending.promise;
  } finally {
    signal.removeEventListener("abort", aborted);
    server.close();
    server.closeAllConnections();
  }
}
