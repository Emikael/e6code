import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { constants } from "node:os";
import { join } from "node:path";
import { createOwnedTempFolder, fakeHomeEnvironment, ROOT_PREFIX } from "./fake-home";

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT", "SIGALRM"] as const;
const LEFTOVER_GRACE_MS = 5_000;

const [execArgv = "[]", script = "", ...args] = process.argv.slice(2);
let group: number | undefined;
let stoppedBy: NodeJS.Signals | undefined;

function signalGroup(id: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-id, signal);
    return true;
  } catch {
    return false;
  }
}

async function groupEnds(id: number): Promise<boolean> {
  const deadline = Date.now() + LEFTOVER_GRACE_MS;
  while (signalGroup(id, 0)) {
    if (Date.now() > deadline) return false;
    await new Promise((done) => setTimeout(done, 25));
  }
  return true;
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

for (const signal of STOP_SIGNALS)
  process.on(signal, () => {
    stoppedBy ??= signal;
    if (group !== undefined) signalGroup(group, signal);
  });

const root = createOwnedTempFolder(ROOT_PREFIX);
const home = join(root.path, "home");
mkdirSync(home);
const child = spawn(process.execPath, [...JSON.parse(execArgv), script, ...args], {
  stdio: "inherit",
  env: fakeHomeEnvironment(root, home),
  detached: true,
});
group = child.pid;
const ended = await new Promise<{ status: number } | { error: Error }>((done) => {
  child.once("error", (error) => done({ error }));
  child.once("exit", (code, signal) => done({ status: code ?? 128 + (signal ? constants.signals[signal] : 0) }));
});

if (stoppedBy !== undefined && group !== undefined && !(await groupEnds(group))) {
  signalGroup(group, "SIGKILL");
  if (!(await groupEnds(group))) fail(`Left ${root.path} in place: processes of the stopped script are still running.`);
}
if (!root.remove()) fail(`Left ${root.path} in place: it is not provably the folder that this run created.`);
if ("error" in ended) fail(`The script did not start again in its made-up home: ${ended.error.message}`);
if (stoppedBy !== undefined) {
  process.removeAllListeners(stoppedBy);
  process.kill(process.pid, stoppedBy);
  await new Promise((done) => setTimeout(done, 1_000));
  process.exit(128 + constants.signals[stoppedBy]);
}
process.exit(ended.status);
