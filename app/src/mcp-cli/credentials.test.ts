import { chmod, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createGrantStore } from "./credentials";

const origin = "https://notes.example";
const grant = { clientId: "registered-local-client", refreshToken: "sensitive-refresh-1" };

it("keeps an unavailable keyring's token only in the running process by default", async () => {
  const home = await mkdtemp(join(tmpdir(), "pacenotes-memory-"));
  try {
    const options = { home, allowPlaintext: false, keyring: null, notice: vi.fn() };
    const active = createGrantStore(origin, options);
    await active.save(grant);
    const renew = vi.fn(async () => ({ grant: { ...grant, refreshToken: "sensitive-refresh-2" } }));
    await active.rotate(renew);
    expect(renew).toHaveBeenCalledWith(grant);
    expect(await createGrantStore(origin, options).rotate(renew)).toBeNull();
    expect(renew).toHaveBeenCalledTimes(1);
    expect(await readdir(home)).toEqual([]);
    expect(options.notice.mock.calls.flat().join(" ")).not.toContain(grant.refreshToken);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("uses the OS credential store even when plaintext is allowed; logout forgets only the selected origin", async () => {
  const home = await mkdtemp(join(tmpdir(), "pacenotes-keyring-"));
  const values = new Map<string, string>();
  const options = {
    home,
    allowPlaintext: true,
    notice: vi.fn(),
    keyring: {
      get: async ({ name }: { name: string }) => values.get(name) ?? null,
      set: async ({ name, value }: { name: string; value: string }) => {
        values.set(name, value);
      },
      delete: async ({ name }: { name: string }) => values.delete(name),
    },
  };
  try {
    const first = createGrantStore(origin, options);
    const second = createGrantStore("https://other.example", options);
    await first.save(grant);
    await second.save({ ...grant, refreshToken: "other-origin" });
    const dir = join(home, ".pacenotes-mcp");
    for (const file of await readdir(dir)) {
      const data = await readFile(join(dir, file));
      expect(data.includes(grant.refreshToken)).toBe(false);
      expect(data.includes("other-origin")).toBe(false);
    }
    expect(await first.logout()).toBe(true);
    const renew = vi.fn(async () => null);
    expect(await first.rotate(renew)).toBeNull();
    await second.rotate(renew);
    expect(renew.mock.calls).toEqual([[{ ...grant, refreshToken: "other-origin" }]]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 30_000);

it("rotates shared opted-in tokens without replay, and can erase the private file without opting in again", async () => {
  const home = await mkdtemp(join(tmpdir(), "pacenotes-private-"));
  try {
    const options = { home, keyring: null, allowPlaintext: true, notice: vi.fn() };
    const first = createGrantStore(origin, options);
    const second = createGrantStore(origin, options);
    await first.save(grant);
    const dir = join(home, ".pacenotes-mcp");
    const file = (await readdir(dir)).find((name) => name.endsWith(".json"));
    if (!file) throw new Error("No opted-in cache");
    const path = join(dir, file);
    if (process.platform !== "win32") {
      expect((await stat(dir)).mode & 0o777).toBe(0o700);
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      await chmod(path, 0o644);
      const renew = vi.fn(async () => null);
      await expect(second.rotate(renew)).rejects.toThrow();
      expect(renew).not.toHaveBeenCalled();
      await chmod(path, 0o600);
    }
    const used: string[] = [];
    const rotate = async (previous: typeof grant) => {
      used.push(previous.refreshToken);
      return { grant: { ...previous, refreshToken: `sensitive-refresh-${used.length + 1}` } };
    };
    await Promise.all([first.rotate(rotate), second.rotate(rotate)]);
    expect(used).toEqual(["sensitive-refresh-1", "sensitive-refresh-2"]);
    expect(JSON.parse(await readFile(path, "utf8")).refreshToken).toBe("sensitive-refresh-3");
    await createGrantStore(origin, { ...options, allowPlaintext: false }).logout();
    expect(await first.rotate(rotate)).toBeNull();
    expect(await readdir(dir)).not.toContain(file);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 30_000);
