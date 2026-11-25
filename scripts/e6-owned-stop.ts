/** The identity of a stack that the dev registry holds a record for: its supervisor's start time. */
export interface StackIdentity {
  startedAt: number;
}

export interface StackCapture {
  /** Null when the stack has no record, so no retry can be tied to it. */
  identity: StackIdentity | null;
  /** The process groups of the stack's own services, read before the first stop. */
  pgids: number[];
}

export interface StopDeps {
  isAlive(pid: number): boolean;
  isOwnRunner(pid: number): boolean;
  supervisorPid(): number | null;
  devStop(supervisor: number): number | null;
  /** Everything that the most recent dev:stop printed, when it kept it. */
  devStopOutput?(): string;
  /** The stack's identity and service process groups; called before the first dev:stop. */
  captureStack?(supervisor: number): StackCapture;
  /** The stack's registry record as it is now, or null when it has been removed. */
  stackRecord?(supervisor: number): StackIdentity | null;
  /** The processes that are alive in a process group, or "unknown" when ps could not be read. */
  groupMembers?(pgid: number): number[] | "unknown";
  signal(pid: number, signal: NodeJS.Signals): void;
  sleep(milliseconds: number): Promise<void>;
  now(): number;
}

export interface StopResult {
  ok: boolean;
  detail: string;
  signalled: boolean;
  /** The full output of every dev:stop run, for a file; the detail keeps the error lines. */
  log: string[];
}

const POLL_MS = 250;
const GROUP_GRACE_MS = 10_000;
const ERROR_LINE = /ERROR|WARN|outlived|Cannot confirm|unresolved/u;

/** The groups that may be judged: real groups, not this script's own, each once. */
export function ownedGroups(pgids: readonly number[], ownPgid: number): number[] {
  return [...new Set(pgids.filter((pgid) => Number.isInteger(pgid) && pgid > 1 && pgid !== ownPgid))];
}

async function waitUntilGone(pid: number, deps: StopDeps, timeoutMs: number): Promise<boolean> {
  const deadline = deps.now() + timeoutMs;
  while (deps.isAlive(pid)) {
    if (deps.now() >= deadline) return false;
    await deps.sleep(POLL_MS);
  }
  return true;
}

async function stillOwnedAfterRetries(pid: number, deps: StopDeps): Promise<"gone" | "owned" | "foreign"> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (!deps.isAlive(pid)) return "gone";
    if (deps.isOwnRunner(pid)) return "owned";
    await deps.sleep(500);
  }
  return deps.isAlive(pid) ? "foreign" : "gone";
}

/**
 * Stops the app that this script started. The stack's identity and its service process groups are read before the
 * first dev:stop, because the supervisor removes its own record while it shuts down. Whatever dev:stop exits with, the
 * stop is judged by what is left: the runner must be gone and every captured group, and every group dev:stop named,
 * must be empty on a check of its own (a group that ps cannot be read for fails). A dev:stop that exits non-zero is
 * run once more only when the registry still holds the record of the same stack; with no record there is nothing to
 * signal, and an exit 0 of "no matching stack" would prove nothing. The caller adds a check of the sampled processes.
 */
export async function stopOwnedApp(
  runnerPid: number,
  deps: StopDeps,
  waitMs = 15_000,
  earlier?: StackCapture,
): Promise<StopResult> {
  const notes: string[] = [];
  const log: string[] = [];
  let ok = true;
  let signalled = false;
  let devStopFailed = false;
  const named = new Set<number>();
  const supervisor = deps.supervisorPid();
  const now = supervisor !== null && deps.captureStack ? deps.captureStack(supervisor) : null;
  // What was taken while the stack was alive comes first: a shutdown that began earlier may have removed the record.
  const captured: StackCapture | null =
    earlier === undefined && now === null
      ? null
      : {
          identity: earlier?.identity ?? now?.identity ?? null,
          pgids: [...new Set([...(earlier?.pgids ?? []), ...(now?.pgids ?? [])])],
        };
  const runDevStop = (label: string): number | null => {
    if (supervisor === null) return null;
    const status = deps.devStop(supervisor);
    const output = deps.devStopOutput?.() ?? "";
    log.push(output);
    notes.push(`dev:stop --pid=${supervisor}${label} exited with ${status ?? "no status"}.`);
    if (status !== 0) {
      const errors = output.split("\n").filter((line) => ERROR_LINE.test(line));
      if (errors.length > 0) notes.push(`It said: ${errors.join(" | ")}`);
    }
    for (const match of output.matchAll(/process group (\d+)/gu)) named.add(Number(match[1]));
    return status;
  };
  if (supervisor === null) notes.push("No supervisor of this run was found.");
  else devStopFailed = runDevStop("") !== 0;

  // The runner has to be gone before the groups can be judged.
  let runnerGone = await waitUntilGone(runnerPid, deps, waitMs);
  if (runnerGone) {
    notes.push("The runner exited on its own after the stop.");
  } else {
    const owner = await stillOwnedAfterRetries(runnerPid, deps);
    if (owner === "gone") {
      notes.push("The runner exited while it was checked.");
      runnerGone = true;
    } else if (owner === "owned") {
      deps.signal(runnerPid, "SIGTERM");
      signalled = true;
      notes.push(`SIGTERM to the runner ${runnerPid}, which this script started.`);
      runnerGone = await waitUntilGone(runnerPid, deps, waitMs);
      if (!runnerGone) notes.push("The runner is still alive after SIGTERM.");
    } else {
      notes.push(`PID ${runnerPid} is alive but is not verified as this run's runner, so it was not signalled.`);
    }
  }
  if (!runnerGone) return { ok: false, detail: notes.join(" "), signalled, log };

  const groups = [...new Set([...(captured?.pgids ?? []), ...named])];
  if (groups.length === 0 && devStopFailed) {
    notes.push("dev:stop failed and no process group was captured or named, so the final state cannot be judged.");
    ok = false;
  }
  for (const pgid of groups) {
    if (deps.groupMembers === undefined) {
      notes.push(`Process group ${pgid} could not be inspected.`);
      ok = false;
      continue;
    }
    const deadline = deps.now() + GROUP_GRACE_MS;
    let members = deps.groupMembers(pgid);
    while (members !== "unknown" && members.length > 0 && deps.now() < deadline) {
      await deps.sleep(POLL_MS);
      members = deps.groupMembers(pgid);
    }
    if (members === "unknown") {
      notes.push(`Process group ${pgid} could not be inspected.`);
      ok = false;
    } else if (members.length > 0) {
      notes.push(
        `Process group ${pgid} still has member(s) ${members.join(", ")} alive after ${GROUP_GRACE_MS / 1000} s.`,
      );
      ok = false;
    } else {
      notes.push(`Process group ${pgid} has no member left.`);
    }
  }
  if (devStopFailed && supervisor !== null) {
    const record = captured?.identity === null || captured === null ? null : deps.stackRecord?.(supervisor);
    if (captured?.identity === null || captured === null) {
      notes.push("The stack was not identified before the first stop, so dev:stop was not run again.");
    } else if (record === null || record === undefined) {
      notes.push(
        "The stack's record is gone, which its supervisor removes while it shuts down, so dev:stop was not run again.",
      );
    } else if (record.startedAt !== captured.identity.startedAt) {
      notes.push("The registry now holds the record of another stack, so dev:stop was not run again.");
    } else if (runDevStop(" again") !== 0) {
      ok = false;
    }
  }
  return { ok, detail: notes.join(" "), signalled, log };
}

export async function findSurvivors(
  pids: readonly number[],
  deps: Pick<StopDeps, "isAlive" | "sleep" | "now">,
  timeoutMs = 20_000,
): Promise<number[]> {
  const deadline = deps.now() + timeoutMs;
  let remaining = pids.filter((pid) => deps.isAlive(pid));
  while (remaining.length > 0 && deps.now() < deadline) {
    await deps.sleep(POLL_MS);
    remaining = remaining.filter((pid) => deps.isAlive(pid));
  }
  return remaining;
}
