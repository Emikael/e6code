export interface LsofResult {
  status: number | null;
  failed: boolean;
  output: string;
}

export interface ListenerListing extends LsofResult {
  attempts: number;
}

/**
 * Lists the listening sockets of a process tree, which changes while it is listed: a short-lived child can exit
 * between the process listing and lsof, and lsof then exits 1 for the pid it cannot find. The processes are read
 * again for each attempt, so the next one asks only for those that are alive. A listing that still exits non-zero
 * after the last attempt is returned as it is, and the verdict that reads it fails closed.
 */
export function listListeners(options: {
  pids: () => readonly number[];
  lsof: (pids: readonly number[]) => LsofResult;
  attempts?: number;
}): ListenerListing {
  const attempts = options.attempts ?? 3;
  let last: ListenerListing = { status: null, failed: true, output: "", attempts: 0 };
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const pids = options.pids();
    if (pids.length === 0) return { ...last, attempts: attempt - 1 };
    const result = options.lsof(pids);
    last = { ...result, attempts: attempt };
    if (result.failed || result.status === 0) return last;
  }
  return last;
}
