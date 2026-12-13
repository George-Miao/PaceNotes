import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, open, rename, unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { z } from "zod";

const saved = z.object({
  clientId: z.string().min(1).max(1024),
  refreshToken: z.string().min(1).max(4096),
});
export type SavedGrant = z.infer<typeof saved>;
export interface GrantStore {
  rotate<T extends { grant: SavedGrant }>(
    renew: (grant: SavedGrant) => Promise<T | null>,
  ): Promise<T | null>;
  save(grant: SavedGrant): Promise<void>;
  logout(): Promise<boolean>;
}

type Slot = { service: string; name: string };
type Keyring = {
  get(slot: Slot): Promise<string | null>;
  set(slot: Slot & { value: string; persist: "local" }): Promise<void>;
  delete(slot: Slot): Promise<boolean>;
};
const bun = (globalThis as typeof globalThis & { Bun?: { secrets?: Keyring } }).Bun;
const require = createRequire(import.meta.url);
const exec = promisify(execFile);

function hasCode(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code;
}

// chmod alone does not restrict other users on Windows. Create the directory with a
// protected DACL from the outset, and refuse existing objects granting anyone else access.
const windowsAcl = `
$ErrorActionPreference = 'Stop'
$path = $env:PACENOTES_PRIVATE_PATH
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
if ($env:PACENOTES_CREATE_DIRECTORY -eq '1') {
  $d = [Security.AccessControl.DirectorySecurity]::new()
  $d.SetOwner($me)
  $d.SetAccessRuleProtection($true, $false)
  $d.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($me,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  [void][IO.Directory]::CreateDirectory($path, $d)
}
$acl = Get-Acl -LiteralPath $path
$rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
if (($acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $me) -or ($rules.Count -eq 0)) { exit 1 }
foreach ($rule in $rules) {
  if (($rule.AccessControlType -eq 'Allow') -and ($rule.IdentityReference -ne $me)) { exit 1 }
}
`;

async function checkWindowsAcl(path: string, createDirectory = false) {
  const shell = join(
    process.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  await exec(shell, ["-NoProfile", "-NonInteractive", "-Command", windowsAcl], {
    windowsHide: true,
    timeout: 10_000,
    env: {
      ...process.env,
      PACENOTES_PRIVATE_PATH: path,
      PACENOTES_CREATE_DIRECTORY: createDirectory ? "1" : "0",
    },
  });
}

async function ensurePrivateDirectory(path: string) {
  if (process.platform === "win32") {
    await checkWindowsAcl(path, true);
    if (!(await lstat(path)).isDirectory()) throw new Error("Refusing a linked cache directory");
  } else {
    await mkdir(path, { mode: 0o700 }).catch((error: unknown) => {
      if (!hasCode(error, "EEXIST")) throw error;
    });
    await privateObject(path, true);
  }
}

async function privateObject(path: string, directory: boolean) {
  const stat = await lstat(path);
  if (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) {
    throw new Error("Refusing a linked or non-regular authorization cache");
  }
  if (process.platform === "win32") await checkWindowsAcl(path);
  else if (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) {
    throw new Error("Authorization cache must be private to its owner");
  }
  return stat;
}

/** The SQLite transaction is only an OS-managed, crash-released mutex. No tokens go
 * into this file. Separate stdio processes must never redeem the same rotating token. */
async function withRotationLock<T>(dir: string, lock: string, operation: () => Promise<T>) {
  await ensurePrivateDirectory(dir);
  try {
    const fd = await open(lock, "wx", 0o600);
    await fd.close();
  } catch (error) {
    if (!hasCode(error, "EEXIST")) throw error;
  }
  await privateObject(lock, false);
  // Compiled executables use Bun's built-in SQLite; native Node is used by source clients/tests.
  const Database = bun ? require("bun:sqlite").Database : require("node:sqlite").DatabaseSync;
  const db: { exec(sql: string): void; close(): void } = new Database(lock);
  try {
    db.exec("PRAGMA busy_timeout = 0");
    const deadline = Date.now() + 30_000;
    for (;;) {
      try {
        db.exec("BEGIN IMMEDIATE");
        break;
      } catch (error) {
        const busy =
          hasCode(error, "SQLITE_BUSY") ||
          (error instanceof Error && "errcode" in error && error.errcode === 5);
        if (!busy || Date.now() >= deadline) throw error;
        await delay(50);
      }
    }
    return await operation();
  } finally {
    db.close();
  }
}

export function createGrantStore(
  origin: string,
  options: {
    allowPlaintext: boolean;
    notice: (text: string) => void;
    home?: string;
    keyring?: Keyring | null;
  },
): GrantStore {
  const name = createHash("sha256").update(origin).digest("hex");
  const slot = { service: "PaceNotes MCP", name };
  const dir = join(options.home ?? homedir(), ".pacenotes-mcp");
  const file = join(dir, `${name}.json`);
  const temp = join(dir, `${name}.tmp`);
  const lock = join(dir, `${name}.lock`);
  let keyring = options.keyring;
  let memory: SavedGrant | null = null;
  let warned = false;

  // Do not touch a native credential backend just to print help or relay a legacy/keyed request.
  function loadKeyring() {
    if (keyring !== undefined) return;
    try {
      keyring = bun?.secrets ?? null;
    } catch {
      keyring = null;
    }
  }

  function fallback() {
    keyring = null;
    if (warned) return;
    warned = true;
    options.notice(
      options.allowPlaintext
        ? "OS credential store unavailable; using the opted-in user-private plaintext cache."
        : "OS credential store unavailable; keeping the refresh token only in memory.",
    );
  }

  async function nativeRead() {
    if (keyring) {
      try {
        return await keyring.get(slot);
      } catch {
        // The keyring may be locked or unavailable.
      }
    }
    fallback();
    return null;
  }

  async function removeFile(path: string) {
    try {
      await unlink(path);
    } catch (error) {
      if (!hasCode(error, "ENOENT")) throw error;
    }
  }

  async function persist(grant: SavedGrant) {
    // Persist only the public client ID and the refresh token, never the access token.
    const value = JSON.stringify({ clientId: grant.clientId, refreshToken: grant.refreshToken });
    if (keyring) {
      try {
        await keyring.set({ ...slot, value, persist: "local" });
      } catch {
        fallback();
      }
      if (keyring) {
        await removeFile(file);
        await removeFile(temp);
        return;
      }
    }
    if (!options.allowPlaintext) {
      memory = grant;
      return;
    }
    // Only one rotating writer holds the lock; recover any interrupted atomic write.
    await removeFile(temp);
    const fd = await open(temp, "wx", 0o600);
    try {
      try {
        await privateObject(temp, false);
        await fd.writeFile(value, "utf8");
        await fd.sync();
      } finally {
        await fd.close();
      }
      await rename(temp, file);
    } finally {
      await removeFile(temp);
    }
  }

  return {
    async rotate(renew) {
      if (memory) {
        const previous = memory;
        memory = null;
        const next = await renew(previous);
        memory = next?.grant ?? null;
        return next;
      }
      // Legacy clients never reach this module. Headless/no-keyring clients need no files.
      loadKeyring();
      if (keyring) await nativeRead();
      if (!keyring) {
        fallback();
        if (!options.allowPlaintext) return null;
      }
      return withRotationLock(dir, lock, async () => {
        let value = keyring ? await nativeRead() : null;
        if (value && keyring) {
          // Consume before the network request. If its result is lost, reauthorize rather
          // than replay a spent token and have the server revoke the entire grant family.
          try {
            if (!(await keyring.delete(slot))) return null;
          } catch {
            fallback();
            return null; // Do not redeem a stored token we could not consume locally.
          }
          await removeFile(file);
        } else if (options.allowPlaintext) {
          try {
            const stat = await privateObject(file, false);
            if (stat.size > 32 * 1024) throw new Error("Invalid private authorization cache");
            const fd = await open(file, "r");
            try {
              value = await fd.readFile("utf8");
            } finally {
              await fd.close();
            }
            await removeFile(file);
          } catch (error) {
            if (!hasCode(error, "ENOENT")) throw error;
          }
        }
        if (!value) return null;
        const next = await renew(saved.parse(JSON.parse(value)));
        if (next) await persist(next.grant);
        return next;
      });
    },
    async save(grant) {
      loadKeyring();
      if (!keyring) fallback();
      if (!keyring && !options.allowPlaintext) memory = grant;
      else await withRotationLock(dir, lock, () => persist(grant));
    },
    async logout() {
      memory = null;
      let removed = false;
      loadKeyring();
      await withRotationLock(dir, lock, async () => {
        // A prior run may have opted in even when this invocation did not.
        await removeFile(file);
        await removeFile(temp);
        if (keyring) {
          try {
            await keyring.delete(slot);
            removed = true;
          } catch {
            // Report an unverified logout.
          }
        }
      });
      return removed;
    },
  };
}
