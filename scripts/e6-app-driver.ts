import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger } from "@openbot/logging";
import { connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords, selectDevInstance } from "./dev-automation/instance-registry";
import { isDescendant, isOwnRunnerRow, type ProcessRow } from "./e6-isolation-control";
import type { StopDeps } from "./e6-owned-stop";

export const PROJECT_ROOT = resolve(import.meta.dirname, "..");

const logger = createOpenBotLogger("e6-app-driver", (line) => process.stderr.write(`${line}\n`), "info");

export type Page = Awaited<ReturnType<typeof connectToDevApp>>["page"];

export interface AppInstance {
  remoteDebuggingPort: number;
  rendererPort: number;
  pid: number;
  profile: string;
  projectRoot: string;
}

export function sleep(milliseconds: number): Promise<void> {
  return new Promise((done) => setTimeout(done, milliseconds));
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** gone: no such process. unknown: it exists but this user may not signal or inspect it (EPERM). */
export function pidState(pid: number): "alive" | "gone" | "unknown" {
  try {
    process.kill(pid, 0);
    return "alive";
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : "";
    return code === "ESRCH" ? "gone" : code === "EPERM" ? "unknown" : "unknown";
  }
}

export function processRows(): ProcessRow[] {
  const result = spawnSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const rows: ProcessRow[] = [];
  for (const line of result.stdout.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/u.exec(line);
    if (match) rows.push({ pid: Number(match[1]), parent: Number(match[2]), command: match[3] ?? "" });
  }
  return rows;
}

export function processGroupMembers(pgid: number): number[] {
  const result = spawnSync("ps", ["-axo", "pid=,pgid="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return result.stdout.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s*$/u.exec(line);
    return match !== null && Number(match[2]) === pgid ? [Number(match[1])] : [];
  });
}

export function processEnvironmentHas(pid: number, needle: string): boolean {
  return spawnSync("ps", ["eww", "-p", String(pid)], { encoding: "utf8" }).stdout.includes(needle);
}

function collectSupervisorPids(value: unknown, found: Set<number>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectSupervisorPids(item, found);
    return;
  }
  if (!isDynamicRecord(value)) return;
  if (typeof value.supervisorPid === "number") found.add(value.supervisorPid);
  for (const child of Object.values(value)) collectSupervisorPids(child, found);
}

export function ownSupervisorPid(runnerPid: number): number | null {
  const result = spawnSync("bun", ["scripts/dev-stack.ts", "status"], { cwd: PROJECT_ROOT, encoding: "utf8" });
  const found = new Set<number>();
  try {
    collectSupervisorPids(JSON.parse(result.stdout), found);
  } catch {
    return null;
  }
  const rows = processRows();
  for (const pid of found) if (pid !== process.pid && isDescendant(pid, runnerPid, rows)) return pid;
  return null;
}

let devStopTail = "";

export function realStopDeps(runnerPid: number): StopDeps {
  return {
    isAlive,
    isOwnRunner: (pid) => isOwnRunnerRow(processRows(), pid, process.pid),
    supervisorPid: () => ownSupervisorPid(runnerPid),
    devStop: (supervisor) => {
      const run = spawnSync("bun", ["run", "dev:stop", `--pid=${supervisor}`], { cwd: PROJECT_ROOT, encoding: "utf8" });
      process.stderr.write(run.stdout);
      process.stderr.write(run.stderr);
      devStopTail = `${run.stderr}\n${run.stdout}`
        .split("\n")
        .filter((line) => /ERROR|outlived|Cannot confirm|unresolved/u.test(line))
        .slice(-4)
        .join(" ");
      return run.status;
    },
    devStopOutput: () => devStopTail,
    groupMembers: (pgid) => processGroupMembers(pgid),
    signal: (pid, signal) => process.kill(pid, signal),
    sleep,
    now: () => Date.now(),
  };
}

export async function waitForInstance(runnerPid: number, timeoutMs: number): Promise<AppInstance> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const selection = selectDevInstance(readDevInstanceRecords(), { projectRoot: PROJECT_ROOT, service: "app" });
    if (selection.kind === "selected" && selection.match === "worktree") return selection.record;
    if (!isAlive(runnerPid)) throw new Error("The dev runner exited early.");
    await sleep(2_000);
  }
  throw new Error("The dev app did not publish itself in time.");
}

export async function connectWhenReady(
  instance: { remoteDebuggingPort: number; rendererPort: number; pid: number },
  timeoutMs: number,
): Promise<Awaited<ReturnType<typeof connectToDevApp>>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await connectToDevApp(instance.remoteDebuggingPort, logger, {
        expectedRendererPort: instance.rendererPort,
        ownerPid: instance.pid,
      });
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await sleep(3_000);
    }
  }
}

export async function bridge(
  page: Page,
  expression: string,
): Promise<{ ok: true; value: unknown } | { ok: false; text: string }> {
  try {
    const value = await page.evaluate(`(async () => (${expression}))()`);
    return { ok: true, value };
  } catch (error) {
    return { ok: false, text: errorText(error) };
  }
}

interface AssistantMessage {
  text: string;
  turnId: string | null;
}

function collectAssistantMessages(value: unknown, found: AssistantMessage[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectAssistantMessages(item, found);
    return;
  }
  if (!isDynamicRecord(value)) return;
  if (value.author === "assistant" && typeof value.text === "string") {
    found.push({ text: value.text, turnId: typeof value.turnId === "string" ? value.turnId : null });
  }
  for (const child of Object.values(value)) collectAssistantMessages(child, found);
}

async function conversation(
  page: Page,
  agentId: string,
): Promise<{ messages: AssistantMessage[]; activeTurnId: string | null }> {
  const outcome = await bridge(
    page,
    `window.openbot.agent.readConversationPage(${JSON.stringify({ agentId, limit: 80 })})`,
  );
  const messages: AssistantMessage[] = [];
  if (!outcome.ok) return { messages, activeTurnId: null };
  collectAssistantMessages(outcome.value, messages);
  const active =
    isDynamicRecord(outcome.value) && typeof outcome.value.activeTurnId === "string"
      ? outcome.value.activeTurnId
      : null;
  return { messages, activeTurnId: active };
}

export async function waitForCompletedReply(
  page: Page,
  agentId: string,
  needle: string,
  timeoutMs: number,
): Promise<{ completed: boolean } | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await conversation(page, agentId);
    if (state.messages.some((message) => message.text.includes(needle))) {
      let completed = state.activeTurnId === null;
      for (let wait = 0; wait < 15 && !completed; wait += 1) {
        await sleep(2_000);
        completed = (await conversation(page, agentId)).activeTurnId === null;
      }
      return { completed };
    }
    await sleep(2_000);
  }
  return null;
}
