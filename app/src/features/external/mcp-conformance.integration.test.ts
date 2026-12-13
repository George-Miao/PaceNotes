import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createTrip, legacy, type McpVersion, mcpServer, modern } from "../../../tests/support/mcp";

const check = z.object({
  id: z.string(),
  status: z.enum(["SUCCESS", "FAILURE", "WARNING", "SKIPPED", "INFO"]),
  details: z
    .object({
      untestable: z.boolean().optional(),
      error: z.object({ code: z.number() }).optional(),
    })
    .optional(),
});

// The upstream server-stateless scenario calls diagnostic tools from its example server.
// PaceNotes has no logging, elicitation, sampling or prompt capability.
const diagnosticTools = new Set([
  "sep-2575-server-rejects-undeclared-capability",
  "sep-2575-missing-capability-http-400",
  "sep-2575-http-server-no-independent-requests-on-stream",
  "sep-2575-server-no-log-without-loglevel",
]);
function applicable(scenario: string, { id, status, details }: z.infer<typeof check>) {
  if (scenario === "caching" && id === "sep-2549-prompts-list-caching-hints") {
    return details?.error?.code !== -32601;
  }
  if (scenario !== "server-stateless") return true;
  if (diagnosticTools.has(id) && details?.untestable) return false;
  return !(
    status === "SKIPPED" &&
    (id === "sep-2575-server-sends-prompts-list-changed-on-subscription" ||
      id === "sep-2575-server-sends-tools-list-changed-on-subscription")
  );
}

async function runScenario(url: string, version: McpVersion, scenario: string) {
  const dir = await mkdtemp(join(tmpdir(), "pacenotes-conformance-"));
  try {
    // Raw CLI output and reports can contain the private trip URL.
    const cli = spawn(
      "conformance",
      [
        "server",
        "--url",
        url,
        "--spec-version",
        version,
        "--scenario",
        scenario,
        "--timeout",
        "10000",
        "--output-dir",
        dir,
      ],
      {
        env: { PATH: process.env.PATH },
        stdio: "ignore",
        timeout: 15_000,
        killSignal: "SIGKILL",
      },
    );
    const [status, signal] = await once(cli, "close");
    expect(signal).toBeNull();
    const [result] = await readdir(dir);
    if (!result) throw new Error(`No conformance report for ${scenario} (exit ${status})`);
    const report = await readFile(join(dir, result, "checks.json"), "utf8");
    const checks = z.array(check).parse(JSON.parse(report));
    const required = checks.filter((entry) => applicable(scenario, entry));
    if (required.length !== checks.length) {
      const omitted = checks.filter((entry) => !applicable(scenario, entry)).map(({ id }) => id);
      console.info(`Not applicable to PaceNotes: ${omitted.join(", ")}`);
    }
    expect(
      required.some(({ status }) => status === "SUCCESS"),
      "No applicable checks ran",
    ).toBe(true);
    expect(
      required
        .filter(({ status }) => status !== "SUCCESS" && status !== "INFO")
        .map(({ id, status }) => `${id}: ${status}`),
    ).toEqual([]);
    expect(status).toBe(checks.some((entry) => entry.status === "FAILURE") ? 1 : 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!process.env.PACENOTES_MCP_TEST_DATABASE_URL)("Official MCP conformance", () => {
  const origin = mcpServer();
  let trip: string;
  beforeAll(async () => {
    trip = await createTrip(origin());
  });
  for (const version of [legacy, modern] as const) {
    for (const scope of ["bootstrap", "trip"]) {
      const scenarios = [
        "tools-list",
        "dns-rebinding-protection",
        ...(version === legacy
          ? ["server-initialize", "server-session-lifecycle", "ping"]
          : ["http-header-validation"]),
        ...(scope === "trip" ? ["resources-list"] : []),
        ...(scope === "trip" && version === modern
          ? ["sep-2164-resource-not-found", "caching", "server-stateless"]
          : []),
      ];
      it.each(scenarios)(`${version} ${scope}: %s`, { timeout: 20_000 }, async (scenario) => {
        const path = scope === "trip" ? `trips/${trip}` : "bootstrap";
        await runScenario(`${origin()}/mcp/v1/${path}`, version, scenario);
      });
    }
  }
});
