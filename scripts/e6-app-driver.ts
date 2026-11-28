import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger } from "@openbot/logging";
import { connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords, selectDevInstance } from "./dev-automation/instance-registry";
import { type DevStackRecord, readAllDevStackRecords } from "./dev-automation/stack-registry";
import { isDescendant, isOwnRunnerRow, type ProcessRow } from "./e6-isolation-control";
import { ownedGroups, type StackCapture, type StopDeps } from "./e6-owned-stop";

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

export interface PsRun {
  status: number | null;
  stdout: string;
  error?: Error | undefined;
}

const realPs = (args: string[]): PsRun => spawnSync("ps", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** The processes of a process group, or "unknown" when ps could not be read: a failed ps is not an empty group. */
export function processGroupMembers(pgid: number, ps: (args: string[]) => PsRun = realPs): number[] | "unknown" {
  const result = ps(["-axo", "pid=,pgid=,stat="]);
  if (result.error !== undefined || result.status !== 0 || result.stdout.trim() === "") return "unknown";
  return result.stdout.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s*$/u.exec(line);
    // A zombie (state Z) is a process that has exited and is only waiting to be collected by its parent.
    return match !== null && Number(match[2]) === pgid && !match[3]?.startsWith("Z") ? [Number(match[1])] : [];
  });
}

/** The process group of a process, or null when it is gone or ps could not be read. */
export function processGroupOf(pid: number): number | null {
  const result = spawnSync("ps", ["-o", "pgid=", "-p", String(pid)], { encoding: "utf8" });
  const value = Number(result.stdout.trim());
  return result.status === 0 && Number.isInteger(value) && value > 0 ? value : null;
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

/**
 * The identity and the process groups of a stack's record. The supervisor spawns every service detached, so a
 * service's pid is its process group's id on Unix: every recorded pid is kept as a group to check, whether or not
 * its leader can still be found, because a child can stay alive in a group whose leader has exited. The group that a
 * lookup finds is kept as well when it differs from the pid.
 */
export function stackCaptureFromRecord(
  record: DevStackRecord,
  ownPgid: number,
  groupOf: (pid: number) => number | null,
): StackCapture {
  const found = record.processes.flatMap((entry) => {
    const group = groupOf(entry.pid);
    return group === null ? [entry.pid] : [entry.pid, group];
  });
  return { identity: { startedAt: record.startedAt }, pgids: ownedGroups(found, ownPgid) };
}

function captureStackOf(supervisor: number): StackCapture {
  const record = readAllDevStackRecords().find(
    (entry) => entry.supervisorPid === supervisor && entry.projectRoot === PROJECT_ROOT,
  );
  if (record === undefined) return { identity: null, pgids: [] };
  return stackCaptureFromRecord(record, processGroupOf(process.pid) ?? 0, processGroupOf);
}

/**
 * The stack's snapshot, taken while it is alive and kept by the caller, so that a shutdown that removes the registry
 * before dev:stop reads it, or a supervisor that can no longer be found, cannot hide a group from the stop proof.
 */
export function snapshotStack(runnerPid: number): StackCapture | null {
  const supervisor = ownSupervisorPid(runnerPid);
  return supervisor === null ? null : captureStackOf(supervisor);
}

export function realStopDeps(runnerPid: number): StopDeps {
  return {
    isAlive,
    isOwnRunner: (pid) => isOwnRunnerRow(processRows(), pid, process.pid),
    supervisorPid: () => ownSupervisorPid(runnerPid),
    devStop: (supervisor) => {
      const run = spawnSync("bun", ["run", "dev:stop", `--pid=${supervisor}`], { cwd: PROJECT_ROOT, encoding: "utf8" });
      process.stderr.write(run.stdout);
      process.stderr.write(run.stderr);
      devStopTail = `${run.stderr}\n${run.stdout}`;
      return run.status;
    },
    devStopOutput: () => devStopTail,
    groupMembers: (pgid) => processGroupMembers(pgid),
    captureStack: (supervisor) => captureStackOf(supervisor),
    stackRecord: (supervisor) => {
      const record = readAllDevStackRecords().find(
        (entry) => entry.supervisorPid === supervisor && entry.projectRoot === PROJECT_ROOT,
      );
      return record === undefined ? null : { startedAt: record.startedAt };
    },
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

interface Evaluator {
  evaluate: (expression: string) => ReturnType<Page["evaluate"]>;
}

export async function bridge(
  page: Evaluator,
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

function reportedTurn(page: Extract<Bridged, { ok: true }>): "idle" | "active" | "unreported" {
  const active = isDynamicRecord(page.value) ? page.value.activeTurnId : undefined;
  if (active === null) return "idle";
  return typeof active === "string" ? "active" : "unreported";
}

async function conversation(
  page: Evaluator,
  agentId: string,
): Promise<{ messages: AssistantMessage[]; turn: "idle" | "active" } | null> {
  const outcome = await bridge(
    page,
    `window.openbot.agent.readConversationPage(${JSON.stringify({ agentId, limit: 80 })})`,
  );
  if (!outcome.ok || !isDynamicRecord(outcome.value) || !Array.isArray(outcome.value.messages)) return null;
  const turn = reportedTurn(outcome);
  if (turn === "unreported") return null;
  const messages: AssistantMessage[] = [];
  collectAssistantMessages(outcome.value, messages);
  return { messages, turn };
}

export async function waitForCompletedReply(
  page: Evaluator,
  agentId: string,
  needle: string,
  timeoutMs: number,
  clock: Pick<SendGate<never>, "sleep" | "now"> = { sleep, now: () => Date.now() },
): Promise<{ completed: boolean } | null> {
  const deadline = clock.now() + timeoutMs;
  while (clock.now() < deadline) {
    const state = await conversation(page, agentId);
    if (state?.messages.some((message) => message.text.includes(needle))) {
      let completed = state.turn === "idle";
      for (let wait = 0; wait < 15 && !completed; wait += 1) {
        await clock.sleep(2_000);
        completed = (await conversation(page, agentId))?.turn === "idle";
      }
      return { completed };
    }
    await clock.sleep(2_000);
  }
  return null;
}

type Bridged = Awaited<ReturnType<typeof bridge>>;

export interface TurnStatus {
  ended: boolean;
  detail: string;
}

const FINISHED_DELIVERIES: ReadonlySet<string> = new Set(["completed", "failed", "interrupted", "cancelled"]);

function agentTurnShown(page: Extract<Bridged, { ok: true }>): "yes" | "no" | "unreadable" {
  const messages = isDynamicRecord(page.value) ? page.value.messages : undefined;
  if (!Array.isArray(messages)) return "unreadable";
  const found = messages.some(
    (message) => isDynamicRecord(message) && message.author === "assistant" && typeof message.turnId === "string",
  );
  return found ? "yes" : "no";
}

export function turnStatus(queue: Bridged, page: Bridged): TurnStatus {
  const held = (detail: string): TurnStatus => ({ ended: false, detail });
  if (!queue.ok) return held(`the agent's queue could not be read: ${queue.text}`);
  if (!page.ok) return held(`the conversation could not be read: ${page.text}`);
  const deliveries = isDynamicRecord(queue.value) ? queue.value.deliveries : undefined;
  if (!Array.isArray(deliveries)) return held("the agent's queue has no message list");
  const welcome = isDynamicRecord(queue.value) ? queue.value.welcome : undefined;
  if (welcome === true) return held("the opening message is still pending");
  if (welcome !== undefined) return held("the queue's welcome flag cannot be read");
  const statuses = deliveries.map((delivery) =>
    isDynamicRecord(delivery) && typeof delivery.status === "string" ? delivery.status : "without a status",
  );
  const unfinished = statuses.find((status) => !FINISHED_DELIVERIES.has(status));
  if (unfinished !== undefined) return held(`a message is still ${unfinished}`);
  const turn = reportedTurn(page);
  if (turn === "active") return held("a turn is still active");
  if (turn === "unreported") return held("the conversation reports no turn state");
  const shown = agentTurnShown(page);
  if (shown === "unreadable") return held("the conversation has no message list");
  if (shown === "no") return held("no message from the agent with a turn ID is in the conversation yet");
  const messages =
    statuses.length === 0
      ? "the opening message is no longer pending"
      : `every listed message is finished (${[...new Set(statuses)].join(", ")})`;
  return { ended: true, detail: `${messages}, no turn is active and the conversation has the agent's turn` };
}

interface SendGate<T> {
  read: () => Promise<TurnStatus>;
  send: () => Promise<T>;
  sleep: (milliseconds: number) => Promise<void>;
  now: () => number;
  timeoutMs: number;
  pollMs: number;
}

export async function sendAfterTurnsEnd<T>(
  gate: SendGate<T>,
): Promise<{ sent: true; result: T; status: string } | { sent: false; status: string }> {
  const deadline = gate.now() + gate.timeoutMs;
  for (;;) {
    const status = await gate.read();
    if (status.ended) return { sent: true, result: await gate.send(), status: status.detail };
    if (gate.now() >= deadline) return { sent: false, status: status.detail };
    await gate.sleep(gate.pollMs);
  }
}

export async function turnReads(page: Evaluator, agentId: string) {
  return {
    queue: await bridge(page, `window.openbot.agent.listQueue(${JSON.stringify(agentId)})`),
    conversation: await bridge(
      page,
      `window.openbot.agent.readConversationPage(${JSON.stringify({ agentId, limit: 80 })})`,
    ),
  };
}

export function sendWhenTurnsEnd(
  page: Evaluator,
  agentId: string,
  text: string,
  wait: Pick<SendGate<never>, "sleep" | "now" | "timeoutMs" | "pollMs">,
) {
  return sendAfterTurnsEnd({
    ...wait,
    read: async () => {
      const { queue, conversation } = await turnReads(page, agentId);
      return turnStatus(queue, conversation);
    },
    send: () => bridge(page, `window.openbot.agent.sendMessage(${JSON.stringify({ agentId, text })})`),
  });
}
