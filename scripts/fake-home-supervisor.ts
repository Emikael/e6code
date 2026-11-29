import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { constants } from "node:os";
import { join } from "node:path";
import { createOwnedTempFolder, fakeHomeEnvironment, ROOT_PREFIX } from "./fake-home";

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT", "SIGALRM"] as const;
const SIGNALS_TO_END_BY: ReadonlySet<NodeJS.Signals> = new Set([
  "SIGHUP",
  "SIGINT",
  "SIGKILL",
  "SIGPIPE",
  "SIGALRM",
  "SIGTERM",
]);
const STOP_GRACE_MS = 5_000;
const GROUP_END_WAIT_MS = STOP_GRACE_MS * 2;

const [execArgv = "[]", script = "", ...args] = process.argv.slice(2);
let group: number | undefined;
let stoppedBy: NodeJS.Signals | undefined;
let escalation: ReturnType<typeof setTimeout> | undefined;

function signalGroup(id: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-id, signal);
    return true;
  } catch {
    return false;
  }
}

async function groupEnds(id: number): Promise<boolean> {
  const deadline = Date.now() + GROUP_END_WAIT_MS;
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

async function endBy(signal: NodeJS.Signals): Promise<never> {
  process.removeAllListeners(signal);
  if (signal !== "SIGKILL") {
    const restoreDefault = () => {};
    process.on(signal, restoreDefault);
    process.removeListener(signal, restoreDefault);
  }
  process.kill(process.pid, signal);
  await new Promise((done) => setTimeout(done, 1_000));
  process.exit(128 + constants.signals[signal]);
}

for (const signal of STOP_SIGNALS)
  process.on(signal, () => {
    stoppedBy ??= signal;
    escalation ??= setTimeout(() => {
      if (group !== undefined) signalGroup(group, "SIGKILL");
    }, STOP_GRACE_MS);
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
const ended = await new Promise<{ code: number | null; signal: NodeJS.Signals | null } | { error: Error }>((done) => {
  child.once("error", (error) => done({ error }));
  child.once("exit", (code, signal) => done({ code, signal }));
});

if (stoppedBy !== undefined && group !== undefined && !(await groupEnds(group)))
  fail(`Left ${root.path} in place: processes of the stopped script are still running.`);
clearTimeout(escalation);
if (!root.remove()) fail(`Left ${root.path} in place: it is not provably the folder that this run created.`);
if ("error" in ended) fail(`The script did not start again in its made-up home: ${ended.error.message}`);
if (stoppedBy === undefined && ended.signal !== null && !SIGNALS_TO_END_BY.has(ended.signal))
  fail(
    `The script ended by a signal that Bun reports as ${ended.signal}. Bun can misname a signal, and some signals write a crash report, so this run only fails.`,
  );
const endSignal = stoppedBy ?? ended.signal;
if (endSignal) await endBy(endSignal);
process.exit(ended.code ?? 1);
