import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { parseAuthConfig } from "./config.server";

const base = {
  PACENOTES_AUTH_ORIGIN: "https://trips.example/",
  PACENOTES_OIDC_ISSUER: "https://login.example/realms/pacenotes",
  PACENOTES_OIDC_CLIENT_ID: "pacenotes",
  PACENOTES_OIDC_CLIENT_SECRET: "test-secret",
};

it("stops the production entrypoint before migrations on incomplete configuration", () => {
  const path = fileURLToPath(new URL("../../launch.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [path], {
    encoding: "utf8",
    env: { PACENOTES_OIDC_CLIENT_SECRET: "never-echo-this-value" },
    timeout: 3000,
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("OIDC requires");
  expect(result.stderr).not.toContain("never-echo-this-value");
});

it("rejects an incomplete development .env before serving requests", async () => {
  const envDir = await mkdtemp(join(tmpdir(), "pacenotes-auth-"));
  try {
    await writeFile(join(envDir, ".env.development"), "PACENOTES_OIDC_CLAIM=groups\n");
    const env = { ...process.env };
    for (const key in env) if (/^PACENOTES_(?:AUTH|OIDC)_/.test(key)) delete env[key];
    const result = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import("vite").then(({ resolveConfig }) =>
          resolveConfig({ envDir: process.argv[1], logLevel: "silent" }, "serve")
        ).catch(error => { console.error(error.message); process.exit(1) })`,
        envDir,
      ],
      { cwd: new URL("../../../", import.meta.url), encoding: "utf8", env, timeout: 5000 },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("OIDC requires");
  } finally {
    await rm(envDir, { recursive: true, force: true });
  }
});

it("keeps sign-in disabled with absent or entirely empty Compose settings", () => {
  expect(parseAuthConfig({})).toBeNull();
  expect(parseAuthConfig(Object.fromEntries(Object.keys(base).map((key) => [key, ""])))).toBeNull();
});

it.each(Object.keys(base))(
  "refuses to start if %s is missing from an enabled deployment",
  (key) => {
    expect(() => parseAuthConfig({ ...base, [key]: "" })).toThrow();
  },
);

it("requires a complete confidential client when a token authentication method is set", () => {
  expect(parseAuthConfig({ PACENOTES_OIDC_TOKEN_AUTH_METHOD: "" })).toBeNull();
  expect(() => parseAuthConfig({ PACENOTES_OIDC_TOKEN_AUTH_METHOD: "client_secret_post" })).toThrow(
    "OIDC requires",
  );
  expect(() => parseAuthConfig({ ...base, PACENOTES_OIDC_TOKEN_AUTH_METHOD: "none" })).toThrow(
    "PACENOTES_OIDC_TOKEN_AUTH_METHOD",
  );
});

it("never interprets a partial admission rule as unrestricted admission", () => {
  expect(() => parseAuthConfig({ PACENOTES_OIDC_CLAIM: "groups" })).toThrow();
  expect(() => parseAuthConfig({ ...base, PACENOTES_OIDC_CLAIM_VALUE: "editors" })).toThrow();
  expect(() => parseAuthConfig({ ...base, PACENOTES_OIDC_CLAIM: "groups" })).toThrow();
  expect(() => parseAuthConfig({ ...base, PACENOTES_OIDC_ALLOWED_GROUPS: "editors" })).toThrow();
});

it.each([
  ["PACENOTES_AUTH_ORIGIN", "http://localhost.example"],
  ["PACENOTES_AUTH_ORIGIN", "https://*.example"],
  ["PACENOTES_AUTH_ORIGIN", "https://trips.example/a/trip"],
  ["PACENOTES_AUTH_ORIGIN", "https://trips.example?"],
  ["PACENOTES_OIDC_ISSUER", "http://192.168.0.2"],
  ["PACENOTES_OIDC_ISSUER", "https://user:password@login.example"],
  ["PACENOTES_OIDC_ISSUER", "https://login.example/.well-known/openid-configuration"],
])("rejects unsafe deployment URLs: %s = %s", (key, value) => {
  expect(() => parseAuthConfig({ ...base, [key]: value })).toThrow();
});

it("permits a local loopback issuer and callbacks without allowing cleartext off-host", () => {
  expect(
    parseAuthConfig({
      ...base,
      PACENOTES_AUTH_ORIGIN: "http://[::1]:3000/",
      PACENOTES_OIDC_ISSUER: "http://127.0.0.1:4000/realms/test",
    }),
  ).toMatchObject({ origin: "http://[::1]:3000", issuer: "http://127.0.0.1:4000/realms/test" });
});

it("requires re-admission after a policy change, not a client secret rotation", () => {
  const initial = parseAuthConfig(base)?.admissionPolicy;
  expect(typeof initial).toBe("string");
  expect(
    parseAuthConfig({ ...base, PACENOTES_OIDC_CLIENT_SECRET: "rotated" })?.admissionPolicy,
  ).toBe(initial);
  for (const changed of [
    { PACENOTES_OIDC_ISSUER: "https://other.example" },
    { PACENOTES_OIDC_CLAIM: "groups", PACENOTES_OIDC_CLAIM_VALUE: "editors" },
  ]) {
    expect(parseAuthConfig({ ...base, ...changed })?.admissionPolicy).not.toBe(initial);
  }
});
