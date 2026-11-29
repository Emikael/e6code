import { randomUUID } from "node:crypto";
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

export const OWNER_FILE = ".e6-owner";
export const ROOT_PREFIX = "e6-home-";
export const ROOT_VARIABLE = "E6_FAKE_HOME_ROOT";
export const TOKEN_VARIABLE = "E6_FAKE_HOME_TOKEN";

const SUPERVISOR = join(import.meta.dirname, "fake-home-supervisor.ts");
const SUPERVISOR_CHECK_MS = 200;

const HOME_OVERRIDES: ReadonlySet<string> = new Set([
  "APPDATA",
  "CFFIXED_USER_HOME",
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "COPILOT_HOME",
  "CURSOR_CONFIG_DIR",
  "CURSOR_DATA_DIR",
  "GEMINI_HOME",
  "GH_CONFIG_DIR",
  "GROK_CONFIG_PATH",
  "GROK_HOME",
  "HERMES_HOME",
  "HERMES_MANAGED_DIR",
  "HOMEDRIVE",
  "HOMEPATH",
  "KIMI_CODE_HOME",
  "KIMI_SHARE_DIR",
  "LOCALAPPDATA",
  "OPENCODE_CONFIG_DIR",
  "PI_CODING_AGENT_DIR",
  "VIBE_HOME",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
]);

const overridesHome = (name: string) => HOME_OVERRIDES.has(name) || name.startsWith("CLINE_");

export interface OwnedTempFolder {
  path: string;
  token: string;
  remove(): boolean;
}

function isOwnTempFolder(path: string, prefix: string, owner: string): boolean {
  try {
    return (
      basename(path).startsWith(prefix) &&
      dirname(realpathSync(path)) === realpathSync(tmpdir()) &&
      readFileSync(join(path, OWNER_FILE), "utf8") === owner
    );
  } catch {
    return false;
  }
}

export function createOwnedTempFolder(prefix: string): OwnedTempFolder {
  const path = mkdtempSync(join(tmpdir(), prefix));
  const created = lstatSync(path);
  const token = randomUUID();
  const owner = `${process.pid}:${token}`;
  writeFileSync(join(path, OWNER_FILE), owner, { flag: "wx" });
  return {
    path,
    token,
    remove() {
      const found = lstatSync(path, { throwIfNoEntry: false });
      const sameEntry = found?.isDirectory() === true && found.dev === created.dev && found.ino === created.ino;
      if (!sameEntry || !isOwnTempFolder(path, prefix, owner)) return false;
      rmSync(path, { recursive: true, force: true, maxRetries: 3 });
      return true;
    },
  };
}

export function fakeHomeEnvironment(root: OwnedTempFolder, home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    [ROOT_VARIABLE]: root.path,
    [TOKEN_VARIABLE]: root.token,
  };
  for (const name of Object.keys(env)) if (overridesHome(name)) delete env[name];
  return env;
}

function pinnedBun(): string {
  return JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8")).packageManager;
}

function replaceWithSupervisor(script: string): never {
  if (typeof process.execve !== "function") {
    throw new Error(
      `This script cannot start in a made-up home: Bun ${process.versions.bun} has no process.execve. The repository pins ${pinnedBun()} (packageManager in package.json). Nothing was changed.`,
    );
  }
  return process.execve(
    process.execPath,
    [process.execPath, SUPERVISOR, JSON.stringify(process.execArgv), script, ...process.argv.slice(2)],
    process.env,
  );
}

function endWithSupervisor(supervisor: number): void {
  setInterval(() => {
    if (process.ppid === supervisor) return;
    try {
      process.kill(-process.pid, "SIGKILL");
    } catch {
      process.kill(process.pid, "SIGKILL");
    }
  }, SUPERVISOR_CHECK_MS).unref();
}

export interface FakeHome {
  root: string;
  home: string;
}

export function enterFakeHome(script: string): FakeHome {
  const root = process.env[ROOT_VARIABLE];
  const token = process.env[TOKEN_VARIABLE];
  if (root === undefined && token === undefined) replaceWithSupervisor(script);
  if (
    root === undefined ||
    token === undefined ||
    homedir() !== join(root, "home") ||
    !isOwnTempFolder(root, ROOT_PREFIX, `${process.ppid}:${token}`)
  ) {
    throw new Error(
      `Refusing to start: ${ROOT_VARIABLE} or ${TOKEN_VARIABLE} is set, but not by this script's own parent run. Unset both. Nothing was changed or removed.`,
    );
  }
  endWithSupervisor(process.ppid);
  delete process.env[ROOT_VARIABLE];
  delete process.env[TOKEN_VARIABLE];
  for (const name of Object.keys(process.env)) if (overridesHome(name)) delete process.env[name];
  return { root, home: join(root, "home") };
}
