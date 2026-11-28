import { lstatSync } from "node:fs";

export const DEV_PROFILE_PREFIX = "E6 Code 2 Dev";

export function isForkProfileName(name: string): boolean {
  return name.startsWith(DEV_PROFILE_PREFIX) && !name.includes("/") && !name.includes("\\") && !name.includes("\0");
}

export function assertPlainFolder(path: string): void {
  let info: ReturnType<typeof lstatSync>;
  try {
    info = lstatSync(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  if (info.isSymbolicLink()) throw new Error(`${path} is a link, so the run will not write under it.`);
  if (!info.isDirectory()) throw new Error(`${path} is not a folder, so the run will not write under it.`);
}

export function runnerEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  overrides: Readonly<Record<string, string>>,
): Record<string, string | undefined> {
  const inherited = Object.entries(environment).filter(([name]) => !/^CLAUDE|^AI_AGENT$/u.test(name));
  return { ...Object.fromEntries(inherited), ...overrides };
}

export interface ProcessRow {
  pid: number;
  parent: number;
  command: string;
}

export function isDescendant(pid: number, ancestor: number, rows: readonly ProcessRow[]): boolean {
  const parents = new Map(rows.map((row) => [row.pid, row.parent]));
  for (let current = pid, hops = 0; hops < 64; hops += 1) {
    if (current === ancestor) return true;
    const parent = parents.get(current);
    if (parent === undefined || parent <= 1) return false;
    current = parent;
  }
  return false;
}

export function chainBelow(pid: number, ancestor: number, rows: readonly ProcessRow[]): number[] | null {
  const parents = new Map(rows.map((row) => [row.pid, row.parent]));
  const chain: number[] = [];
  for (let current = pid, hops = 0; hops < 64; hops += 1) {
    if (current === ancestor) return chain;
    chain.push(current);
    const parent = parents.get(current);
    if (parent === undefined || parent <= 1) return null;
    current = parent;
  }
  return null;
}

export function isOwnRunnerRow(rows: readonly ProcessRow[], runnerPid: number, ownPid: number): boolean {
  const row = rows.find((candidate) => candidate.pid === runnerPid);
  return row !== undefined && row.parent === ownPid && /\bbun\b/u.test(row.command) && /\brun dev\b/u.test(row.command);
}

export interface OwnershipInput {
  rows: readonly ProcessRow[];
  ownPid: number;
  runnerPid: number;
  instancePid: number;
  instanceProjectRoot: string;
  projectRoot: string;
  tokenSeen: boolean;
}

export interface OwnershipGate {
  allowed: boolean;
  reasons: string[];
}

export function ownershipGate(input: OwnershipInput): OwnershipGate {
  const reasons: string[] = [];
  if (!isOwnRunnerRow(input.rows, input.runnerPid, input.ownPid)) {
    reasons.push(`PID ${input.runnerPid} is not a "bun run dev" runner that this script started.`);
  }
  if (!isDescendant(input.instancePid, input.runnerPid, input.rows)) {
    reasons.push(`The app (PID ${input.instancePid}) is not a descendant of this run's runner.`);
  }
  if (input.instanceProjectRoot !== input.projectRoot) {
    reasons.push("The app belongs to a different project folder than this worktree.");
  }
  if (!input.tokenSeen) {
    reasons.push("The run token was not found in the app this run started.");
  }
  return { allowed: reasons.length === 0, reasons };
}

export class OwnershipError extends Error {
  constructor(gate: OwnershipGate) {
    super(`The app on the debug port is not proven to be this run's, so nothing was driven. ${gate.reasons.join(" ")}`);
    this.name = "OwnershipError";
  }
}

export function requireOwnership(input: OwnershipInput): OwnershipGate {
  const gate = ownershipGate(input);
  if (!gate.allowed) throw new OwnershipError(gate);
  return gate;
}

export interface StopOutcome {
  ok: boolean;
  detail: string;
  error: string | null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface InterruptReport {
  signal: string;
  stop: StopOutcome;
  cleanupProblems: string[];
}

export class RunLifecycle {
  readonly #stop: () => Promise<{ ok: boolean; detail: string }>;
  readonly #cleanup: () => Promise<string[]>;
  #stopping: Promise<StopOutcome> | null = null;
  #cleaning: Promise<string[]> | null = null;
  #interrupting = false;

  constructor(stop: () => Promise<{ ok: boolean; detail: string }>, cleanup: () => Promise<string[]>) {
    this.#stop = stop;
    this.#cleanup = cleanup;
  }

  stopOnce(): Promise<StopOutcome> {
    this.#stopping ??= this.#stop().then(
      (outcome) => ({ ok: outcome.ok, detail: outcome.detail, error: null }),
      (error: unknown) => ({
        ok: false,
        detail: `The stop threw: ${messageOf(error)}`,
        error: messageOf(error),
      }),
    );
    return this.#stopping;
  }

  cleanupOnce(): Promise<string[]> {
    this.#cleaning ??= this.#cleanup().then(
      (problems) => problems,
      (error: unknown) => [`The cleanup threw: ${messageOf(error)}`],
    );
    return this.#cleaning;
  }

  async finish(): Promise<{ stop: StopOutcome; cleanupProblems: string[] }> {
    const stop = await this.stopOnce();
    const cleanupProblems = await this.cleanupOnce();
    return { stop, cleanupProblems };
  }

  async interrupt(
    signal: string,
    writeReport: (report: InterruptReport) => Promise<void> | void,
    exit: (code: number) => void,
  ): Promise<void> {
    if (this.#interrupting) return;
    this.#interrupting = true;
    try {
      const { stop, cleanupProblems } = await this.finish();
      await writeReport({ signal, stop, cleanupProblems });
    } catch (error) {
      process.stderr.write(`The report of the interrupted run could not be written: ${messageOf(error)}\n`);
    } finally {
      exit(1);
    }
  }
}
