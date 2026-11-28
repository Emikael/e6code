import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

export const OWNER_FILE = ".channel-create-e2e-owner";
const ROOT_PREFIX = "openbot-channel-create-";
const ROOT_VARIABLE = "CHANNEL_CREATE_E2E_ROOT";
const TOKEN_VARIABLE = "CHANNEL_CREATE_E2E_TOKEN";

async function isOwnTempFolder(root: string, owner: string): Promise<boolean> {
  try {
    return (
      basename(root).startsWith(ROOT_PREFIX) &&
      dirname(await realpath(root)) === (await realpath(tmpdir())) &&
      (await readFile(join(root, OWNER_FILE), "utf8")) === owner
    );
  } catch {
    return false;
  }
}

async function runInNewRoot(script: string): Promise<never> {
  const root = await mkdtemp(join(tmpdir(), ROOT_PREFIX));
  const created = await lstat(root);
  const token = randomUUID();
  const owner = `${process.pid}:${token}`;
  await writeFile(join(root, OWNER_FILE), owner, { flag: "wx" });
  const home = join(root, "home");
  await mkdir(home);
  const run = spawnSync(process.execPath, [script], {
    stdio: "inherit",
    env: { ...process.env, HOME: home, [ROOT_VARIABLE]: root, [TOKEN_VARIABLE]: token },
  });
  const found = await lstat(root).catch(() => null);
  const unchanged = found?.isDirectory() === true && found.dev === created.dev && found.ino === created.ino;
  if (!unchanged || !(await isOwnTempFolder(root, owner))) {
    process.stderr.write(`Left ${root} in place: it is not provably the folder that this run created.\n`);
    process.exit(1);
  }
  await rm(root, { recursive: true, force: true });
  process.exit(run.status ?? 1);
}

export async function enterOwnedRoot(script: string): Promise<string> {
  const root = process.env[ROOT_VARIABLE];
  const token = process.env[TOKEN_VARIABLE];
  if (root === undefined && token === undefined) return runInNewRoot(script);
  if (
    root === undefined ||
    token === undefined ||
    homedir() !== join(root, "home") ||
    !(await isOwnTempFolder(root, `${process.ppid}:${token}`))
  ) {
    throw new Error(
      `Refusing to start: ${ROOT_VARIABLE} or ${TOKEN_VARIABLE} is set, but not by this script's own parent run. Unset both. Nothing was changed or removed.`,
    );
  }
  delete process.env[ROOT_VARIABLE];
  delete process.env[TOKEN_VARIABLE];
  return root;
}
