import { execFile } from "node:child_process";
import { reverse } from "node:dns/promises";
import { isIP } from "node:net";
import { promisify } from "node:util";

const run = promisify(execFile);

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export const SAMPLE_MS = 1_500;
const PATHS_AT_ONCE = 16;
const RECHECK_MS = 15_000;
const LSOF_TIMEOUT_MS = 15_000;
const UNINTERESTING = ["/System/Library/", "/usr/lib/", "/usr/share/", "/dev/", "/private/var/db/", "/Library/Apple/"];

export interface OpenFileHit {
  path: string;
  pid: number;
  command: string;
  firstSeen: string;
}

export interface NetworkPeer {
  host: string;
  port: number;
  pids: number[];
  commands: string[];
  firstSeen: string;
  name: string | null;
}

interface ProcessRow {
  pid: number;
  parent: number;
  command: string;
}

export interface SamplerOptions {
  rootPid: number;
  ownPid: number;
  isProtected: (path: string) => Promise<boolean>;
  skipPrefixes: readonly string[];
}

export function forkProcesses(
  rows: readonly ProcessRow[],
  rootPid: number,
  ownPid: number,
  seen: ReadonlyMap<number, string>,
): Map<number, string> {
  const children = new Map<number, ProcessRow[]>();
  for (const row of rows) children.set(row.parent, [...(children.get(row.parent) ?? []), row]);
  const found = new Map<number, string>();
  const queue = rows.filter((row) => row.pid === rootPid || seen.get(row.pid) === row.command);
  for (let row = queue.shift(); row !== undefined; row = queue.shift()) {
    if (found.has(row.pid) || row.pid === ownPid) continue;
    found.set(row.pid, row.command);
    queue.push(...(children.get(row.pid) ?? []));
  }
  return found;
}

export class ForkSampler {
  readonly #options: SamplerOptions;
  readonly #seenPids = new Map<number, string>();
  readonly #checkedAt = new Map<string, number>();
  readonly #hits = new Map<string, OpenFileHit>();
  readonly #peers = new Map<string, NetworkPeer>();
  #timer: ReturnType<typeof setInterval> | null = null;
  #busy = false;
  samples = 0;
  pathsChecked = 0;
  failures: string[] = [];
  emptySamples = 0;
  failedSamples = 0;

  constructor(options: SamplerOptions) {
    this.#options = options;
  }

  start(): void {
    void this.#tick();
    this.#timer = setInterval(() => void this.#tick(), SAMPLE_MS);
  }

  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    while (this.#busy) await new Promise((done) => setTimeout(done, 100));
    await this.#tick();
  }

  get pids(): number[] {
    return [...this.#seenPids.keys()].sort((a, b) => a - b);
  }

  get commands(): Record<number, string> {
    return Object.fromEntries(this.#seenPids);
  }

  get openFileHits(): OpenFileHit[] {
    return [...this.#hits.values()];
  }

  get peers(): NetworkPeer[] {
    return [...this.#peers.values()];
  }

  async resolveNames(): Promise<void> {
    await Promise.all(
      this.peers.map(async (peer) => {
        if (isIP(peer.host) === 0) return;
        try {
          const names = await Promise.race([
            reverse(peer.host),
            new Promise<string[]>((_, reject) => setTimeout(() => reject(new Error("timeout")), 3_000)),
          ]);
          peer.name = names[0] ?? null;
        } catch {
          peer.name = null;
        }
      }),
    );
  }

  async #processes(): Promise<ProcessRow[]> {
    const { stdout } = await run("ps", ["-axo", "pid=,ppid=,command="], { maxBuffer: 64 * 1024 * 1024 });
    const rows: ProcessRow[] = [];
    for (const line of stdout.split("\n")) {
      const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/u.exec(line);
      if (match) rows.push({ pid: Number(match[1]), parent: Number(match[2]), command: match[3] ?? "" });
    }
    return rows;
  }

  async #lsof(args: string[], pids: readonly number[]): Promise<string> {
    try {
      const { stdout } = await run("lsof", ["-n", "-P", ...args, "-p", pids.join(","), "-F", "pcfn"], {
        maxBuffer: 256 * 1024 * 1024,
        timeout: LSOF_TIMEOUT_MS,
      });
      return stdout;
    } catch (error) {
      const stdout =
        error instanceof Error && "stdout" in error && typeof error.stdout === "string" ? error.stdout : "";
      const exitedNormally = error instanceof Error && "code" in error && typeof error.code === "number";
      if (exitedNormally) return stdout;
      this.failedSamples += 1;
      this.failures.push(error instanceof Error ? error.message : String(error));
      return stdout;
    }
  }

  async #tick(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      const rows = await this.#processes();
      const forkPids = forkProcesses(rows, this.#options.rootPid, this.#options.ownPid, this.#seenPids);
      for (const [pid, command] of forkPids) if (!this.#seenPids.has(pid)) this.#seenPids.set(pid, command);
      const alive = [...forkPids.keys()];
      this.samples += 1;
      if (alive.length === 0) return;
      await this.#samplePaths(alive);
      await this.#sampleNetwork(alive);
    } catch (error) {
      this.failedSamples += 1;
      this.failures.push(error instanceof Error ? error.message : String(error));
    } finally {
      this.#busy = false;
    }
  }

  async #samplePaths(pids: readonly number[]): Promise<void> {
    const output = await this.#lsof([], pids);
    if (output.trim() === "" && pids.some(isAlive)) this.emptySamples += 1;
    const now = Date.now();
    const fresh: { path: string; pid: number; command: string }[] = [];
    let pid = 0;
    let command = "";
    for (const line of output.split("\n")) {
      const tag = line.slice(0, 1);
      const value = line.slice(1);
      if (tag === "p") pid = Number(value);
      else if (tag === "c") command = value;
      else if (tag === "n" && value.startsWith("/")) {
        const checkedAt = this.#checkedAt.get(value);
        if (checkedAt !== undefined && now - checkedAt < RECHECK_MS) continue;
        this.#checkedAt.set(value, now);
        if (this.#skipped(value)) continue;
        fresh.push({ path: value, pid, command });
      }
    }
    for (let index = 0; index < fresh.length; index += PATHS_AT_ONCE) {
      const batch = fresh.slice(index, index + PATHS_AT_ONCE);
      const verdicts = await Promise.all(
        batch.map((item) =>
          this.#options.isProtected(item.path).catch((error: unknown) => {
            this.failedSamples += 1;
            this.failures.push(error instanceof Error ? error.message : String(error));
            return false;
          }),
        ),
      );
      for (const [position, item] of batch.entries()) {
        this.pathsChecked += 1;
        if (verdicts[position] !== true || this.#hits.has(item.path)) continue;
        this.#hits.set(item.path, { ...item, firstSeen: new Date().toISOString() });
      }
    }
  }

  #skipped(path: string): boolean {
    return [...UNINTERESTING, ...this.#options.skipPrefixes].some((prefix) => path.startsWith(prefix));
  }

  async #sampleNetwork(pids: readonly number[]): Promise<void> {
    const output = await this.#lsof(["-i", "-a"], pids);
    let pid = 0;
    let command = "";
    for (const line of output.split("\n")) {
      const tag = line.slice(0, 1);
      const value = line.slice(1);
      if (tag === "p") pid = Number(value);
      else if (tag === "c") command = value;
      else if (tag === "n" && value.includes("->")) this.#recordPeer(value.split("->")[1] ?? "", pid, command);
    }
  }

  #recordPeer(remote: string, pid: number, command: string): void {
    const separator = remote.lastIndexOf(":");
    if (separator < 0) return;
    const host = remote.slice(0, separator).replace(/^\[|\]$/gu, "");
    const port = Number(remote.slice(separator + 1));
    if (!Number.isInteger(port) || host === "" || host === "127.0.0.1" || host === "::1" || host === "localhost")
      return;
    const key = `${host}:${port}`;
    const known = this.#peers.get(key);
    if (known) {
      if (!known.pids.includes(pid)) known.pids.push(pid);
      if (!known.commands.includes(command)) known.commands.push(command);
      return;
    }
    this.#peers.set(key, {
      host,
      port,
      pids: [pid],
      commands: [command],
      firstSeen: new Date().toISOString(),
      name: null,
    });
  }
}
