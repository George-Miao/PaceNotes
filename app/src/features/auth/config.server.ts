import { createHash } from "node:crypto";

export type AuthConfig = Readonly<{
  origin: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  tokenAuthMethod?: "client_secret_basic" | "client_secret_post";
  claim: Readonly<{ name: string; value: string }> | null;
  admissionPolicy: string;
}>;

const settings = {
  origin: "PACENOTES_AUTH_ORIGIN",
  issuer: "PACENOTES_OIDC_ISSUER",
  clientId: "PACENOTES_OIDC_CLIENT_ID",
  clientSecret: "PACENOTES_OIDC_CLIENT_SECRET",
  tokenAuthMethod: "PACENOTES_OIDC_TOKEN_AUTH_METHOD",
  claim: "PACENOTES_OIDC_CLAIM",
  value: "PACENOTES_OIDC_CLAIM_VALUE",
} as const;
const knownSettings = new Set<string>(Object.values(settings));

function configuredUrl(name: string, value: string): URL {
  const url = URL.canParse(value) ? new URL(value) : null;
  const loopback = url && /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(url.hostname);
  if (
    !url ||
    !/^https?:\/\//.test(value) ||
    /[\s\\?#\p{Cc}]/u.test(value) ||
    url.hostname.includes("*") ||
    url.username ||
    url.password ||
    (url.protocol !== "https:" && !loopback)
  ) {
    throw new Error(`${name} must be an HTTPS URL (HTTP is allowed only on loopback)`);
  }
  return url;
}

export function parseAuthConfig(env: NodeJS.ProcessEnv): AuthConfig | null {
  let configured = false;
  for (const key in env) {
    if (!/^PACENOTES_(?:AUTH|OIDC)_/.test(key) || !env[key]) continue;
    if (!knownSettings.has(key)) {
      // A mistyped admission rule must not silently fall back to admitting everyone.
      throw new Error(`Unrecognized authentication setting: ${key}`);
    }
    configured = true;
  }
  if (!configured) return null;
  const origin = env[settings.origin];
  const issuer = env[settings.issuer];
  const clientId = env[settings.clientId];
  const clientSecret = env[settings.clientSecret];
  const tokenAuthMethod = env[settings.tokenAuthMethod] || undefined;
  const claimName = env[settings.claim];
  const claimValue = env[settings.value];
  if (!origin || !issuer || !clientId?.trim() || !clientSecret?.trim()) {
    throw new Error("OIDC requires PACENOTES_AUTH_ORIGIN, issuer, client ID and client secret");
  }
  if (
    tokenAuthMethod !== undefined &&
    tokenAuthMethod !== "client_secret_basic" &&
    tokenAuthMethod !== "client_secret_post"
  ) {
    throw new Error(
      "PACENOTES_OIDC_TOKEN_AUTH_METHOD must be client_secret_basic or client_secret_post",
    );
  }
  if ((claimName || claimValue) && (!claimName?.trim() || !claimValue?.trim())) {
    throw new Error("PACENOTES_OIDC_CLAIM and PACENOTES_OIDC_CLAIM_VALUE must be set together");
  }
  const base = configuredUrl("PACENOTES_AUTH_ORIGIN", origin);
  if (base.pathname !== "/") throw new Error("PACENOTES_AUTH_ORIGIN must not include a path");
  const provider = configuredUrl("PACENOTES_OIDC_ISSUER", issuer);
  if (provider.pathname.includes("/.well-known/")) {
    throw new Error("PACENOTES_OIDC_ISSUER must be the issuer, not its discovery URL");
  }
  const claim = claimName && claimValue ? { name: claimName, value: claimValue } : null;
  // A deployment changing issuer, client or claim cannot trust yesterday's admission decision.
  const admissionPolicy = createHash("sha256")
    .update(JSON.stringify([base.origin, issuer, clientId, claim]))
    .digest("hex");
  return {
    origin: base.origin,
    issuer,
    clientId,
    clientSecret,
    ...(tokenAuthMethod && { tokenAuthMethod }),
    claim,
    admissionPolicy,
  };
}

let current: AuthConfig | null | undefined;

export function authConfig(): AuthConfig | null {
  if (current === undefined) current = parseAuthConfig(process.env);
  return current;
}
