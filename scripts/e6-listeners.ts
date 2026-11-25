export interface LsofRun {
  status: number | null;
  /** lsof could not be started. */
  failed: boolean;
  output: string;
  stderr: string;
}

export type PidState = "alive" | "gone" | "unknown";

export interface ListenerListing {
  status: number | null;
  failed: boolean;
  /** The listing that the verdicts read, in lsof's `-F pcn` format. */
  output: string;
  /** What produced it: lsof's own listener listing, or the per-pid inventories. */
  method: "listing" | "inventory";
  /** How many times the listing was asked for. */
  attempts: number;
  /** The output of every attempt, kept so that a listener seen once is not lost when a later attempt is cleaner. */
  outputs: string[];
  /** Processes that are alive but could not be inspected; any of them fails the listing. */
  unverified: number[];
  /** One line per attempt and per inventory: its exit, its stderr, and which processes were gone or unreadable. */
  log: string[];
  /** Every lsof run, in order, with its exit and its full stderr; for a file of the run. */
  runs: LsofRecord[];
}

export interface LsofRecord {
  kind: "listing" | "inventory";
  /** The attempt number of a listing; 0 for an inventory run. */
  attempt: number;
  pids: number[];
  status: number | null;
  failed: boolean;
  outputBytes: number;
  /** lsof's stderr, cut at STDERR_LIMIT, so the warnings of a scan that exited 0 can still be read. */
  stderr: string;
}

const STDERR_LIMIT = 4_000;

const keepStderr = (text: string): string =>
  text.length > STDERR_LIMIT ? `${text.slice(0, STDERR_LIMIT)} [cut]` : text;

export interface InventoryListener {
  pid: number;
  command: string;
  name: string;
}

/**
 * The TCP sockets in LISTEN state that a per-pid descriptor inventory (`lsof -T s -F pcfPTn -p <pid>`) shows. The state
 * comes from the TST field of each socket, so a connected or closed socket is not a listener.
 */
export function inventoryListeners(output: string): InventoryListener[] {
  const found: InventoryListener[] = [];
  let pid = 0;
  let command = "";
  let protocol = "";
  let name = "";
  let state = "";
  const flush = () => {
    if (protocol === "TCP" && state === "LISTEN" && name !== "") found.push({ pid, command, name });
    protocol = "";
    name = "";
    state = "";
  };
  for (const line of output.split("\n")) {
    const tag = line.slice(0, 1);
    const value = line.slice(1);
    if (tag === "p") {
      flush();
      pid = Number(value);
      command = "";
    } else if (tag === "c") command = value;
    else if (tag === "f") flush();
    else if (tag === "P") protocol = value;
    else if (tag === "n") name = value;
    else if (tag === "T" && value.startsWith("ST=")) state = value.slice(3);
  }
  flush();
  return found;
}

const namesPid = (output: string, pid: number): boolean => output.split("\n").includes(`p${pid}`);

const snippet = (text: string): string =>
  text.trim() === "" ? "" : `, stderr: ${text.trim().replace(/\s+/gu, " ").slice(0, 160)}`;

/**
 * Lists the listening sockets of a process tree, which changes while it is listed. lsof exits 1 for a process that has
 * gone, for one it may not read, and for one without a matching socket, and in each case it prints nothing about it, so
 * an exit 1 says nothing about which. The exit status is never changed.
 *
 * The tree is read again for every attempt, and lsof is asked up to `attempts` times; an attempt that exits 0 is the
 * listing. When the last one still exits 1, the listing is built from a descriptor inventory of every process that is
 * alive, taking the LISTEN state from the inventory's own fields. A process is skipped only when it is confirmed gone;
 * one that is alive but cannot be inspected, or whose inventory does not succeed and name it, fails the listing. Every
 * attempt's output is kept in `outputs`, so a listener that any attempt showed is still counted.
 */
export function listListeners(options: {
  pids: () => readonly number[];
  lsof: (pids: readonly number[]) => LsofRun;
  inventory: (pid: number) => LsofRun;
  pidState: (pid: number) => PidState;
  attempts?: number;
}): ListenerListing {
  const attempts = options.attempts ?? 3;
  const log: string[] = [];
  const outputs: string[] = [];
  const none: number[] = [];
  const runs: LsofRecord[] = [];
  const base = { outputs, unverified: none, log, runs };
  let last: ListenerListing = { status: null, failed: true, output: "", method: "listing", attempts: 0, ...base };
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const pids = options.pids();
    if (pids.length === 0) {
      log.push(`attempt ${attempt}: no process left to list`);
      return { ...last, attempts: attempt - 1 };
    }
    const answer = options.lsof(pids);
    runs.push({
      kind: "listing",
      attempt,
      pids: [...pids],
      status: answer.status,
      failed: answer.failed,
      outputBytes: answer.output.length,
      stderr: keepStderr(answer.stderr),
    });
    outputs.push(answer.output);
    log.push(
      `attempt ${attempt}: exit ${answer.failed ? "none (lsof did not run)" : (answer.status ?? "none")}, ${pids.length} processes asked for${snippet(answer.stderr)}`,
    );
    last = {
      status: answer.status,
      failed: answer.failed,
      output: answer.output,
      method: "listing",
      attempts: attempt,
      ...base,
    };
    if (answer.status !== 1) return last;
  }
  const pids = options.pids();
  if (pids.length === 0) {
    log.push("no process left to inventory");
    return last;
  }
  const unverified: number[] = [];
  let synthesized = "";
  let inventoried = 0;
  for (const pid of pids) {
    const state = options.pidState(pid);
    if (state === "gone") {
      log.push(`pid ${pid} is gone`);
      continue;
    }
    if (state === "unknown") {
      log.push(`pid ${pid} is alive but cannot be inspected`);
      unverified.push(pid);
      continue;
    }
    const inventory = options.inventory(pid);
    runs.push({
      kind: "inventory",
      attempt: 0,
      pids: [pid],
      status: inventory.status,
      failed: inventory.failed,
      outputBytes: inventory.output.length,
      stderr: keepStderr(inventory.stderr),
    });
    if (!inventory.failed && inventory.status === 0 && namesPid(inventory.output, pid)) {
      for (const listener of inventoryListeners(inventory.output)) {
        synthesized += `p${listener.pid}\nc${listener.command}\nn${listener.name}\n`;
      }
      inventoried += 1;
    } else if (options.pidState(pid) === "gone") {
      log.push(`pid ${pid} exited while it was inventoried; it is gone`);
    } else {
      log.push(
        `pid ${pid}: inventory exit ${inventory.failed ? "none" : (inventory.status ?? "none")}, not usable${snippet(inventory.stderr)}`,
      );
      unverified.push(pid);
    }
  }
  if (unverified.length > 0) {
    log.push(
      `not accepted: ${unverified.length} live process(es) without a successful inventory (${unverified.slice(0, 5).join(", ")})`,
    );
    return { ...last, unverified };
  }
  log.push(`accepted: ${inventoried} live process(es) have a successful inventory, and the listeners come from them`);
  outputs.push(synthesized);
  return {
    status: 0,
    failed: false,
    output: synthesized,
    method: "inventory",
    attempts,
    outputs,
    unverified,
    log,
    runs,
  };
}

/**
 * The final listing plus every listener of any attempt that was not on loopback: one seen once is not forgotten when a
 * later attempt is cleaner. Listeners are keyed by pid, address and port, so a socket that every attempt shows counts
 * once.
 */
export function mergeListeners<L extends { pid: number; address: string; port: number; scope: string }>(
  finalOutput: string,
  allOutputs: readonly string[],
  parse: (output: string) => L[],
): L[] {
  const key = (item: L) => `${item.pid}|${item.address}|${item.port}`;
  const merged = new Map<string, L>(parse(finalOutput).map((item) => [key(item), item]));
  for (const output of allOutputs) {
    for (const item of parse(output))
      if (item.scope !== "loopback" && !merged.has(key(item))) merged.set(key(item), item);
  }
  return [...merged.values()];
}
