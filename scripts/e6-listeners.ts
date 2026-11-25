export interface LsofResult {
  status: number | null;
  failed: boolean;
  output: string;
}

export interface ListenerListing extends LsofResult {
  /** How many times lsof was run. */
  attempts: number;
  /** One line per attempt: its exit status, how many processes were asked for, and which of them were gone. */
  log: string[];
}

/**
 * Lists the listening sockets of a process tree, which changes while it is listed: a short-lived child can exit
 * between the process listing and lsof, and lsof then exits 1. It exits 1 as well when no process it was asked about
 * listens, and it names nothing, so an exit 1 is explained only by the process table: the processes that were asked
 * for and are gone now.
 *
 * The tree is read again for every attempt, so new processes are included and dead ones are not, and lsof is run up
 * to `attempts` times. The listing passes when a run exits 0. When the last run still exits 1, it passes only if at
 * least one of the processes it was asked for is confirmed gone; otherwise it fails closed with the exit status as
 * it was. Every attempt is recorded in `log`.
 */
export function listListeners(options: {
  pids: () => readonly number[];
  lsof: (pids: readonly number[]) => LsofResult;
  isAlive: (pid: number) => boolean;
  attempts?: number;
}): ListenerListing {
  const attempts = options.attempts ?? 3;
  const log: string[] = [];
  let last: ListenerListing = { status: null, failed: true, output: "", attempts: 0, log };
  let lastGone: number[] = [];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const pids = options.pids();
    if (pids.length === 0) {
      log.push(`attempt ${attempt}: no process left to list`);
      return { ...last, attempts: attempt - 1, log };
    }
    const result = options.lsof(pids);
    lastGone = pids.filter((pid) => !options.isAlive(pid));
    log.push(
      `attempt ${attempt}: exit ${result.failed ? "none (lsof did not run)" : (result.status ?? "none")}, ${pids.length} processes asked for${lastGone.length > 0 ? `, ${lastGone.length} gone now (${lastGone.slice(0, 5).join(", ")})` : ""}`,
    );
    last = { ...result, attempts: attempt, log };
    if (result.failed || result.status === 0) return last;
  }
  if (last.status === 1 && lastGone.length > 0) {
    log.push(`accepted: the exit 1 of the last attempt is explained by ${lastGone.length} process(es) that are gone`);
    return { ...last, status: 0, log };
  }
  return last;
}
