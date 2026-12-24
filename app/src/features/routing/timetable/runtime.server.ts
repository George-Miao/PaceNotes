import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { startRelay } from "./odpt";
import { japanDay } from "./types";

// Invalidate imported binaries when changing MOTIS, import options or the feed set.
function snapshot(date: string, authenticated: boolean) {
  return `2.11.4-v1-${authenticated ? "odpt" : "public"}-${date}`;
}

export async function latest(root: string, authenticated: boolean, today: string) {
  const prefix = snapshot("", authenticated);
  const target = snapshot(today, authenticated);
  const names = (await readdir(root)).filter(
    (name) =>
      name.startsWith(prefix) &&
      /^\d{4}-\d\d-\d\d$/.test(name.slice(prefix.length)) &&
      name <= target,
  );
  return names
    .sort()
    .reverse()
    .find((name) =>
      ["tt.bin", "config.yml", "tags.bin", "shapes_data.bin"].every((file) =>
        existsSync(join(root, name, file)),
      ),
    );
}

const nativeEnv = {
  PATH: process.env.PATH,
  SSL_CERT_FILE: process.env.SSL_CERT_FILE,
  SSL_CERT_DIR: process.env.SSL_CERT_DIR,
};

async function run(
  command: string,
  args: string[],
  cwd: string,
  signal: AbortSignal,
  token?: string,
) {
  signal.throwIfAborted();
  const worker = token !== undefined;
  const child = spawn(command, args, {
    cwd,
    env: worker
      ? { ...nativeEnv, ODPT_ACCESS_TOKEN: token, NODE_OPTIONS: "--use-openssl-ca" }
      : nativeEnv,
    // Never log MOTIS request parameters or upstream redirect URLs.
    stdio: worker ? ["ignore", "inherit", "inherit"] : "ignore",
  });
  const stop = () => child.kill("SIGTERM");
  signal.addEventListener("abort", stop, { once: true });
  try {
    const [code] = await once(child, "exit");
    if (code !== 0 && !signal.aborted) throw new Error("MOTIS process failed");
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

async function refresh(root: string, token: string, today: string, signal: AbortSignal) {
  const args =
    process.env.NODE_ENV === "production"
      ? [".output/timetable/worker.cjs"]
      : ["--import", "tsx", "src/features/routing/timetable/worker.ts"];
  const start = Date.now();
  await run(process.execPath, [...args, root, today], process.cwd(), signal, token);
  const prepared = Date.now();
  const work = join(root, "timetable-staging");
  await run("motis", ["import"], work, signal);
  signal.throwIfAborted();
  const destination = join(root, snapshot(today, !!token));
  for (const file of ["input-sources.tsv", "input-failures.txt"]) {
    await rename(join(work, file), join(work, "data", file));
  }
  // Only a successful import can replace a previous generation. The serving
  // process keeps its existing memory maps until its replacement is ready.
  await rm(destination, { recursive: true, force: true });
  await rename(join(work, "data"), destination);
  await rm(work, { recursive: true, force: true });
  console.info(`MOTIS: prepared in ${prepared - start}ms, imported in ${Date.now() - prepared}ms`);
}

export async function manageTimetable(directory: string, token: string, signal: AbortSignal) {
  const root = resolve(directory);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const close = token ? await startRelay(token) : undefined;
  let active: { name: string; controller: AbortController; done: Promise<void> } | undefined;
  async function stop() {
    active?.controller.abort();
    await active?.done;
  }
  try {
    while (!signal.aborted) {
      const today = japanDay();
      const name = await latest(root, !!token, today);
      if (name && active?.name !== name) {
        await stop();
        const controller = new AbortController();
        const done = run("motis", ["server", "-d", name], root, controller.signal)
          .catch(() => console.error("MOTIS: server unavailable"))
          .finally(() => {
            active = undefined;
          });
        active = { name, controller, done };
        for (const previous of await readdir(root)) {
          if (previous !== name && /^2\.11\.4-v1-(odpt|public)-\d{4}-\d\d-\d\d$/.test(previous)) {
            await rm(join(root, previous), { recursive: true, force: true });
          }
        }
      }
      let delay = 60_000;
      if (name !== snapshot(today, !!token)) {
        try {
          await refresh(root, token, today, signal);
          continue;
        } catch {
          if (signal.aborted) return;
          console.error("MOTIS: refresh failed; retrying in 15 minutes");
          delay = 15 * 60_000;
        }
      }
      await setTimeout(delay, undefined, { signal });
    }
  } finally {
    close?.();
    await stop();
  }
}
