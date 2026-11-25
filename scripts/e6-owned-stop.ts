export interface StopDeps {
  isAlive(pid: number): boolean;
  isOwnRunner(pid: number): boolean;
  supervisorPid(): number | null;
  devStop(supervisor: number): number | null;
  /** The last lines that the most recent dev:stop printed, when it kept them. */
  devStopOutput?(): string;
  signal(pid: number, signal: NodeJS.Signals): void;
  sleep(milliseconds: number): Promise<void>;
  now(): number;
}

export interface StopResult {
  ok: boolean;
  detail: string;
  signalled: boolean;
}

const POLL_MS = 250;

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

export async function stopOwnedApp(runnerPid: number, deps: StopDeps, waitMs = 15_000): Promise<StopResult> {
  const notes: string[] = [];
  let ok = true;
  let devStopFailed = false;
  let signalled = false;
  const supervisor = deps.supervisorPid();
  if (supervisor === null) {
    notes.push("No supervisor of this run was found.");
  } else {
    const status = deps.devStop(supervisor);
    notes.push(`dev:stop --pid=${supervisor} exited with ${status ?? "no status"}.`);
    if (status !== 0) {
      devStopFailed = true;
      const said = deps.devStopOutput?.().trim();
      if (said) notes.push(`It said: ${said}`);
    }
  }
  // dev:stop looks at its processes once, while they are still going away, so a non-zero exit is not final. When the
  // runner has gone, it is run again: it reports 0 only when nothing of the stack is left.
  const settleDevStop = () => {
    if (!devStopFailed || supervisor === null) return;
    const again = deps.devStop(supervisor);
    notes.push(`dev:stop run again after the runner had gone exited with ${again ?? "no status"}.`);
    devStopFailed = again !== 0;
  };
  const verdict = (): StopResult => ({ ok: ok && !devStopFailed, detail: notes.join(" "), signalled });
  if (await waitUntilGone(runnerPid, deps, waitMs)) {
    notes.push("The runner exited on its own after the stop.");
    settleDevStop();
    return verdict();
  }
  const owner = await stillOwnedAfterRetries(runnerPid, deps);
  if (owner === "gone") {
    notes.push("The runner exited while it was checked.");
    settleDevStop();
  } else if (owner === "owned") {
    deps.signal(runnerPid, "SIGTERM");
    signalled = true;
    notes.push(`SIGTERM to the runner ${runnerPid}, which this script started.`);
    if (await waitUntilGone(runnerPid, deps, waitMs)) {
      settleDevStop();
    } else {
      notes.push("The runner is still alive after SIGTERM.");
      ok = false;
    }
  } else {
    notes.push(`PID ${runnerPid} is alive but is not verified as this run's runner, so it was not signalled.`);
    ok = false;
  }
  return verdict();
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
