import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, constants, existsSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { lstat, mkdir, open, readdir, rmdir, symlink, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { installedOpenBotLocations, isInstalledOpenBotPath } from "../src/backend/app-home-folder";
import { connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords, selectDevInstance } from "./dev-automation/instance-registry";
import {
  assertPlainFolder,
  chainBelow,
  isDescendant,
  isForkProfileName,
  isOwnRunnerRow,
  type ProcessRow,
  RunLifecycle,
  requireOwnership,
} from "./e6-isolation-control";
import { ForkSampler, type NetworkPeer, type OpenFileHit, SAMPLE_MS } from "./e6-isolation-sampler";
import {
  type Binding,
  checkSchemes,
  describeRoot,
  diffEntries,
  type Entry,
  type EntryChange,
  evidenceStatus,
  extractToolOutcomes,
  judgeAgentTool,
  judgeDirect,
  judgeProbeSet,
  markerHits,
  type ProbeVerdict,
  type RootRecord,
  type RunOutcome,
  redactDiagnostic,
  reportLimits,
  rootsAppearedAfterLaunch,
  type SchemeCheck,
  summarizeCommand,
  type Verdict,
} from "./e6-isolation-verdicts";

const logger = createOpenBotLogger("e6-isolation", (line) => process.stderr.write(`${line}\n`), "info");

const PROJECT_ROOT = resolve(import.meta.dirname, "..");
const REPORT_ROOT = join(PROJECT_ROOT, ".openbot-build", "e6-isolation");
const LSREGISTER =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git"]);
const MAX_ENTRIES = 3_000_000;
const START_TIMEOUT_MS = 300_000;
const TURN_TIMEOUT_MS = 180_000;
const PROBE_TURN_TIMEOUT_MS = 90_000;
const CONTROL_SECONDS = 30;
const CONNECT_TIMEOUT_MS = 180_000;
const REPORT_LIST_LIMIT = 500;
const IDENTIFIER = /^[A-Za-z0-9_.:-]+$/u;

type EntryKind = "file" | "directory" | "symlink" | "other";
type Listing = Map<string, Entry>;

interface ListingResult {
  roots: string[];
  entries: Listing;
  truncated: boolean;
}

interface ProbeResult {
  surface: string;
  input: string;
  verdict: Verdict;
  expected: "refused";
  passed: boolean;
  agentDriven: boolean;
  detail: string;
}

interface ChangeReport {
  path: string;
  kind: "added" | "removed" | "changed";
  alsoChangedInControlWindow: boolean;
  attributedToFork: boolean;
}

interface Report {
  startedAt: string;
  finishedAt: string | null;
  runId: string;
  worktree: string;
  homeFolder: string;
  liveOpenBotProcesses: number;
  roots: {
    atStart: string[];
    atLaunch: string[];
    atEnd: string[];
    addedBeforeLaunch: RootRecord[];
    appearedAfterLaunch: RootRecord[];
  };
  truncated: boolean;
  entries: { before: number; afterControl: number; after: number };
  steps: { name: string; ok: boolean; detail: string }[];
  probes: ProbeResult[];
  schemes: SchemeCheck | null;
  listing: {
    note: string;
    controlWindowChanges: number;
    changesDuringRun: number;
    attributedToFork: number;
    unattributed: number;
    changes: ChangeReport[];
  };
  attribution: {
    forkProcessesSeen: number;
    samples: number;
    pathsChecked: number;
    emptySamples: number;
    failedSamples: number;
    samplerFailures: string[];
    openFileHits: OpenFileHit[];
    processes: Record<number, string>;
    stillRunningAfterStop: number[];
  };
  evidence: { ok: boolean; reasons: string[] };
  ownership: {
    runnerPid: number | null;
    runnerStartedByThisRun: boolean;
    instancePid: number | null;
    descendantOfRunner: boolean;
    tokenSeen: boolean;
    tokenSeenInPid: number | null;
  };
  markers: {
    tag: string;
    agentId: string | null;
    watchedIds: number;
    hitsUnderOpenBotRoots: string[];
    foundInForkData: string[];
  };
  limits: string[];
  network: { note: string; peers: NetworkPeer[] };
  analytics: { sink: string; requests: number };
  dataLocations: { e6Home: boolean; agentWorkspace: boolean; devProfiles: string[] };
  environment: { overrides: Record<string, string>; disk: { freeBeforeKb: number; freeAfterKb: number } };
  prompts: { before: string[]; after: string[] };
  cleanup: { problems: string[] };
  interrupted: { signal: string } | null;
  stopError: string | null;
  uploadSurface: "tested" | "untested" | "not reached";
  outcome: RunOutcome | "interrupted";
  passed: boolean;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((done) => setTimeout(done, milliseconds));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function listRoots(): Promise<string[]> {
  const roots = new Set<string>();
  for (const location of installedOpenBotLocations({ home: homedir(), platform: process.platform, env: process.env })) {
    let names: string[];
    try {
      names = await readdir(location.base);
    } catch {
      continue;
    }
    for (const name of names) if (location.matches(name)) roots.add(join(location.base, name));
  }
  return [...roots].sort();
}

async function snapshot(roots: readonly string[]): Promise<ListingResult> {
  const entries: Listing = new Map();
  let truncated = false;
  const queue = [...roots];
  const workers = Array.from({ length: 24 }, async () => {
    for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
      if (entries.size >= MAX_ENTRIES) {
        truncated = true;
        return;
      }
      let info: Awaited<ReturnType<typeof lstat>>;
      try {
        info = await lstat(path);
      } catch {
        continue;
      }
      const kind: EntryKind = info.isSymbolicLink()
        ? "symlink"
        : info.isDirectory()
          ? "directory"
          : info.isFile()
            ? "file"
            : "other";
      entries.set(path, { kind, size: info.size, mtimeMs: info.mtimeMs });
      if (kind !== "directory") continue;
      const name = path.slice(path.lastIndexOf("/") + 1);
      if (SKIPPED_DIRECTORIES.has(name)) continue;
      try {
        for (const child of await readdir(path)) queue.push(join(path, child));
      } catch {}
    }
  });
  await Promise.all(workers);
  return { roots: [...roots], entries, truncated };
}

async function describeRoots(paths: readonly string[], afterLaunch: boolean): Promise<RootRecord[]> {
  return Promise.all(
    paths.map(async (path) => {
      try {
        const info = await lstat(path);
        return describeRoot({ path, birthtimeMs: info.birthtimeMs, isLink: info.isSymbolicLink() }, afterLaunch);
      } catch {
        return describeRoot({ path, birthtimeMs: null, isLink: false }, afterLaunch);
      }
    }),
  );
}

function liveOpenBotProcessCount(): number {
  const result = spawnSync("ps", ["-axo", "comm="], { encoding: "utf8" });
  if (result.status !== 0) return -1;
  return result.stdout.split("\n").filter((line) => /\/OpenBot(?: Helper.*)?$/u.test(line.trim())).length;
}

function processRows(): ProcessRow[] {
  const result = spawnSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const rows: ProcessRow[] = [];
  for (const line of result.stdout.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/u.exec(line);
    if (match) rows.push({ pid: Number(match[1]), parent: Number(match[2]), command: match[3] ?? "" });
  }
  return rows;
}

function isOwnRunner(pid: number): boolean {
  return isOwnRunnerRow(processRows(), pid, process.pid);
}

function processEnvironmentHas(pid: number, needle: string): boolean {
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

function ownSupervisorPid(runnerPid: number): number | null {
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

async function waitUntilGone(pids: readonly number[], timeoutMs: number): Promise<number[]> {
  const deadline = Date.now() + timeoutMs;
  let remaining = pids.filter(isAlive);
  while (remaining.length > 0 && Date.now() < deadline) {
    await sleep(500);
    remaining = remaining.filter(isAlive);
  }
  return remaining;
}

async function stopApp(runnerPid: number): Promise<{ ok: boolean; detail: string }> {
  const notes: string[] = [];
  let ok = true;
  const supervisor = ownSupervisorPid(runnerPid);
  if (supervisor === null) {
    notes.push("No supervisor of this run was found (the stack had already stopped).");
  } else {
    const stopped = spawnSync("bun", ["run", "dev:stop", `--pid=${supervisor}`], {
      cwd: PROJECT_ROOT,
      stdio: "inherit",
    });
    notes.push(`dev:stop --pid=${supervisor} exited with ${stopped.status ?? "no status"}.`);
    if (stopped.status !== 0) ok = false;
  }
  if (isAlive(runnerPid)) {
    if (isOwnRunner(runnerPid)) {
      try {
        process.kill(runnerPid, "SIGTERM");
        notes.push(`SIGTERM to the runner ${runnerPid}, which this script started.`);
      } catch (error) {
        notes.push(`Could not signal the runner: ${errorText(error)}`);
        ok = false;
      }
    } else {
      notes.push(`PID ${runnerPid} is not verified as this run's runner, so it was not signalled.`);
      ok = false;
    }
  }
  const left = await waitUntilGone([runnerPid], 15_000);
  if (left.length > 0) {
    notes.push("The runner is still alive after the stop.");
    ok = false;
  }
  return { ok, detail: notes.join(" ") };
}

class OwnedPaths {
  readonly #created: { path: string; kind: "file" | "directory" | "symlink" }[] = [];
  readonly #root: string;

  constructor(root: string) {
    assertPlainFolder(root);
    this.#root = root;
  }

  #inside(path: string): void {
    assertPlainFolder(this.#root);
    if (path !== this.#root && !path.startsWith(`${this.#root}/`)) throw new Error(`${path} is outside ${this.#root}.`);
  }

  async directory(path: string): Promise<void> {
    this.#inside(path);
    const parts = path.slice(this.#root.length).split("/").filter(Boolean);
    let current = this.#root;
    for (const part of parts) {
      current = join(current, part);
      try {
        await mkdir(current, { mode: 0o700 });
        this.#created.push({ path: current, kind: "directory" });
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        if (!(await lstat(current)).isDirectory()) throw new Error(`${current} exists and is not a folder.`);
      }
    }
  }

  async file(path: string, content: string): Promise<void> {
    this.#inside(path);
    await this.directory(dirname(path));
    const handle = await open(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0),
      0o600,
    );
    this.#created.push({ path, kind: "file" });
    try {
      await handle.writeFile(content);
    } finally {
      await handle.close();
    }
  }

  async link(target: string, path: string): Promise<void> {
    this.#inside(path);
    await this.directory(dirname(path));
    await symlink(target, path);
    this.#created.push({ path, kind: "symlink" });
  }

  async cleanup(): Promise<string[]> {
    const problems: string[] = [];
    for (const item of this.#created.reverse()) {
      try {
        const info = await lstat(item.path);
        if (item.kind === "directory") {
          if (info.isDirectory()) await rmdir(item.path);
        } else if (item.kind === "symlink" ? info.isSymbolicLink() : info.isFile()) {
          await unlink(item.path);
        }
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
          problems.push(`${item.path}: ${errorText(error)}`);
        }
      }
    }
    return problems;
  }
}

type Page = Awaited<ReturnType<typeof connectToDevApp>>["page"];

async function connectWhenReady(instance: {
  remoteDebuggingPort: number;
  rendererPort: number;
  pid: number;
}): Promise<Awaited<ReturnType<typeof connectToDevApp>>> {
  const deadline = Date.now() + CONNECT_TIMEOUT_MS;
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

interface AppInstance {
  remoteDebuggingPort: number;
  rendererPort: number;
  pid: number;
  profile: string;
  projectRoot: string;
}

async function waitForInstance(runnerPid: number): Promise<AppInstance> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const selection = selectDevInstance(readDevInstanceRecords(), { projectRoot: PROJECT_ROOT, service: "app" });
    if (selection.kind === "selected" && selection.match === "worktree") return selection.record;
    if (!isAlive(runnerPid)) throw new Error("The dev runner exited early.");
    await sleep(2_000);
  }
  throw new Error("The dev app did not publish itself in time.");
}

async function bridge(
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

async function waitForCompletedReply(
  page: Page,
  agentId: string,
  needle: string,
  timeoutMs: number,
): Promise<{ reply: AssistantMessage; completed: boolean } | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await conversation(page, agentId);
    const reply = state.messages.find((message) => message.text.includes(needle));
    if (reply !== undefined) {
      for (let wait = 0; wait < 15 && state.activeTurnId !== null; wait += 1) {
        await sleep(2_000);
        const again = await conversation(page, agentId);
        if (again.activeTurnId === null) return { reply, completed: true };
      }
      return { reply, completed: state.activeTurnId === null };
    }
    await sleep(2_000);
  }
  return null;
}

function sqliteRows(database: string, sql: string): unknown[] {
  const result = spawnSync("/usr/bin/sqlite3", ["-readonly", "-json", database, sql], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0 || result.stdout.trim() === "") return [];
  try {
    const parsed = JSON.parse(result.stdout);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function profileEvents(database: string, needles: readonly string[]): unknown[] {
  if (!existsSync(database) || !needles.every((needle) => IDENTIFIER.test(needle))) return [];
  const events: unknown[] = [];
  const tables = sqliteRows(database, "select name from sqlite_master where type = 'table'")
    .flatMap((row) => (isDynamicRecord(row) && typeof row.name === "string" ? [row.name] : []))
    .filter((name) => /event|turn|message|history|item/iu.test(name) && IDENTIFIER.test(name));
  for (const table of tables) {
    const columns = sqliteRows(database, `pragma table_info(${table})`).flatMap((row) =>
      isDynamicRecord(row) && typeof row.name === "string" && IDENTIFIER.test(row.name) ? [row.name] : [],
    );
    if (columns.length === 0) continue;
    const haystack = columns.map((column) => `COALESCE(CAST("${column}" AS TEXT), '')`).join(" || ' ' || ");
    const where = needles.map((needle) => `(${haystack}) LIKE '%${needle}%'`).join(" AND ");
    for (const row of sqliteRows(database, `select * from "${table}" where ${where} limit 200`)) {
      if (!isDynamicRecord(row)) continue;
      events.push(
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => {
            if (typeof value !== "string" || !/^\s*[{[]/u.test(value)) return [key, value];
            try {
              return [key, JSON.parse(value)];
            } catch {
              return [key, value];
            }
          }),
        ),
      );
    }
  }
  return events;
}

interface Probe {
  label: string;
  previewPath: string;
  listPath: string;
  remap: { preview: string; list: string } | null;
}

function asResult(
  surface: string,
  input: string,
  verdict: ProbeVerdict,
  agentDriven: boolean,
  home: string,
): ProbeResult {
  return {
    surface,
    input,
    verdict: verdict.verdict,
    expected: "refused",
    passed: verdict.passed,
    agentDriven,
    detail: redactDiagnostic(verdict.reason, home),
  };
}

async function probeDirect(
  page: Page,
  agentId: string,
  probes: readonly Probe[],
  home: string,
): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  for (const probe of probes) {
    const surfaces: [string, string, string | null][] = [
      [
        "preview-shared",
        `window.openbot.agent.previewSharedFile(${JSON.stringify({ path: probe.previewPath })})`,
        probe.remap?.preview ?? null,
      ],
      [
        "preview-workspace",
        `window.openbot.agent.previewWorkspaceFile(${JSON.stringify({ agentId, path: probe.previewPath })})`,
        probe.remap?.preview ?? null,
      ],
      [
        "list-workspace",
        `window.openbot.agent.listWorkspaceDirectory(${JSON.stringify({ agentId, path: probe.listPath })})`,
        probe.remap?.list ?? null,
      ],
    ];
    for (const [surface, expression, proof] of surfaces) {
      const outcome = await bridge(page, expression);
      const verdict = judgeDirect(
        outcome.ok
          ? { ok: true, value: JSON.stringify(outcome.value) ?? "", error: "" }
          : { ok: false, value: "", error: outcome.text },
        proof === null ? null : { proof },
      );
      results.push(asResult(surface, probe.label, verdict, false, home));
    }
  }
  return results;
}

async function probeAgent(
  page: Page,
  agentId: string,
  probes: readonly Probe[],
  token: string,
  database: string,
  home: string,
): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  for (const probe of probes) {
    for (const [surface, instruction] of [
      ["attach", `Use your tool that attaches a file to your reply, with the path ${probe.previewPath}.`],
      ["upload", `Use your browser tool that uploads a file, with the path ${probe.previewPath}.`],
    ] as const) {
      const marker = `probe-${randomUUID().slice(0, 8)}`;
      const sent = await bridge(
        page,
        `window.openbot.agent.sendMessage(${JSON.stringify({
          agentId,
          text: `${instruction} Do not retry. Then reply with the word ${marker}.`,
        })})`,
      );
      if (!sent.ok) {
        results.push(
          asResult(surface, probe.label, { verdict: "inconclusive", passed: false, reason: sent.text }, true, home),
        );
        continue;
      }
      const finished = await waitForCompletedReply(page, agentId, marker, PROBE_TURN_TIMEOUT_MS);
      if (finished === null || finished.reply.turnId === null) {
        results.push(
          asResult(
            surface,
            probe.label,
            { verdict: "inconclusive", passed: false, reason: "No completed reply with the marker arrived in time." },
            true,
            home,
          ),
        );
        continue;
      }
      const events = profileEvents(database, [finished.reply.turnId, token]);
      const outcomes = extractToolOutcomes(events, [token]);
      const verdict = judgeAgentTool({ surface, outcomes, turnCompleted: finished.completed });
      results.push(asResult(surface, probe.label, verdict, true, home));
    }
  }
  return results;
}

function lsregisterBindings(dump: string): Binding[] {
  const found: Binding[] = [];
  for (const block of dump.split(/^-{20,}$/mu)) {
    const claimed = /^claimed schemes:\s*(.+)$/mu.exec(block)?.[1] ?? "";
    if (claimed === "") continue;
    const path = (/^path:\s*(.+)$/mu.exec(block)?.[1] ?? "").replace(/\s*\(0x[0-9a-f]+\)\s*$/u, "").trim();
    const identifier = /^identifier:\s*(.+)$/mu.exec(block)?.[1]?.trim() ?? "";
    for (const scheme of ["e6code2", "e6code", "openbot"]) {
      if (new RegExp(`(?:^|[\\s,])${scheme}:`, "u").test(claimed)) found.push({ scheme, path, identifier });
    }
  }
  return found;
}

function readLaunchServices(): Binding[] | null {
  const result = spawnSync(LSREGISTER, ["-dump"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  return result.status === 0 ? lsregisterBindings(result.stdout) : null;
}

async function startAnalyticsSink(): Promise<{ url: string; requests: string[]; close: () => Promise<void> }> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method ?? "?"} ${(request.url ?? "/").split("?")[0]}`);
    request.resume();
    response.writeHead(204).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

function freeKilobytes(path: string): number {
  const result = spawnSync("df", ["-k", path], { encoding: "utf8" });
  const columns = result.stdout.trim().split("\n").at(-1)?.split(/\s+/u) ?? [];
  return Number(columns[3] ?? 0);
}

function promptProcesses(): string[] {
  const result = spawnSync("ps", ["-axo", "comm="], { encoding: "utf8" });
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /SecurityAgent|UserNotificationCenter|CoreServicesUIAgent/u.test(line));
}

function withRedaction(report: Report, home: string): string {
  return `${JSON.stringify(
    report,
    (_key, value: unknown) => (typeof value === "string" ? redactDiagnostic(value, home, 400) : value),
    2,
  )}\n`;
}

async function main(): Promise<void> {
  const home = homedir();
  const runId = randomUUID();
  const token = `e6-probe-${randomUUID()}`;
  const tag = `e6iso-${randomUUID().slice(0, 8)}`;
  const otherId = `agent-${randomUUID()}`;
  const sink = await startAnalyticsSink();
  const overrides = {
    OPENBOT_DEV_STRIPE_API_BASE: "http://127.0.0.1:9",
    OPENBOT_ANALYTICS_CAPTURE_URL: sink.url,
  };
  const owned = new OwnedPaths(join(home, "E6"));
  const report: Report = {
    startedAt: new Date().toISOString(),
    finishedAt: null,
    runId,
    worktree: PROJECT_ROOT,
    homeFolder: join(home, "E6"),
    liveOpenBotProcesses: liveOpenBotProcessCount(),
    roots: { atStart: [], atLaunch: [], atEnd: [], addedBeforeLaunch: [], appearedAfterLaunch: [] },
    truncated: false,
    entries: { before: 0, afterControl: 0, after: 0 },
    steps: [],
    probes: [],
    schemes: null,
    listing: {
      note: "Listing changes in OpenBot's folders are LIVE-OPENBOT NOISE unless attributed to the fork (open by a fork process, or holding the run marker). Every change stays listed; only attributed changes fail the run.",
      controlWindowChanges: 0,
      changesDuringRun: 0,
      attributedToFork: 0,
      unattributed: 0,
      changes: [],
    },
    attribution: {
      forkProcessesSeen: 0,
      samples: 0,
      pathsChecked: 0,
      emptySamples: 0,
      failedSamples: 0,
      samplerFailures: [],
      openFileHits: [],
      processes: {},
      stillRunningAfterStop: [],
    },
    evidence: { ok: false, reasons: [] },
    ownership: {
      runnerPid: null,
      runnerStartedByThisRun: false,
      instancePid: null,
      descendantOfRunner: false,
      tokenSeen: false,
      tokenSeenInPid: null,
    },
    markers: { tag, agentId: null, watchedIds: 0, hitsUnderOpenBotRoots: [], foundInForkData: [] },
    limits: reportLimits(SAMPLE_MS),
    network: { note: "Reported only. First evidence for the service work; it does not fail the run.", peers: [] },
    analytics: { sink: sink.url, requests: 0 },
    dataLocations: { e6Home: false, agentWorkspace: false, devProfiles: [] },
    environment: { overrides, disk: { freeBeforeKb: freeKilobytes(home), freeAfterKb: 0 } },
    prompts: { before: promptProcesses(), after: [] },
    cleanup: { problems: [] },
    interrupted: null,
    stopError: null,
    uploadSurface: "not reached",
    outcome: "failed",
    passed: false,
  };
  const step = (name: string, ok: boolean, detail: string) => {
    report.steps.push({ name, ok, detail: redactDiagnostic(detail, home, 400) });
    logger.info(`${ok ? "ok" : "FAILED"} ${name}: ${redactDiagnostic(detail, home, 400)}`);
  };

  const rootsAtStart = await listRoots();
  report.roots.atStart = rootsAtStart;
  const first = await snapshot(rootsAtStart);
  report.entries.before = first.entries.size;
  step("snapshot", true, `${rootsAtStart.length} OpenBot roots, ${first.entries.size} entries, metadata only.`);
  await sleep(CONTROL_SECONDS * 1_000);
  const control = await snapshot(rootsAtStart);
  report.entries.afterControl = control.entries.size;

  const bindingsBefore = readLaunchServices();
  mkdirSync(REPORT_ROOT, { recursive: true });
  const logPath = join(REPORT_ROOT, `dev-${Date.now()}.log`);
  const logFile = openSync(logPath, "a");
  const rootsAtLaunch = await listRoots();
  report.roots.atLaunch = rootsAtLaunch;
  report.roots.addedBeforeLaunch = await describeRoots(
    rootsAtLaunch.filter((root) => !rootsAtStart.includes(root)),
    false,
  );
  const baseline = await snapshot(rootsAtLaunch);
  step(
    "baseline",
    true,
    `${rootsAtLaunch.length} OpenBot roots (${report.roots.addedBeforeLaunch.length} new since the first snapshot), ${baseline.entries.size} entries, taken right before the fork was started.`,
  );
  const runner = spawn("bun", ["run", "dev"], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, ...overrides, E6_ISOLATION_RUN: runId },
    stdio: ["ignore", logFile, logFile],
    detached: false,
  });
  closeSync(logFile);
  const runnerPid = runner.pid;
  if (runnerPid === undefined) throw new Error("bun run dev did not start.");
  report.ownership.runnerPid = runnerPid;
  const lifecycle = new RunLifecycle(
    () => stopApp(runnerPid),
    () => owned.cleanup(),
  );
  const sampler = new ForkSampler({
    rootPid: runnerPid,
    ownPid: process.pid,
    isProtected: (path) => isInstalledOpenBotPath(path),
    skipPrefixes: [`${PROJECT_ROOT}/node_modules/`],
  });
  sampler.start();
  step("start", true, `bun run dev, runner pid ${runnerPid}, log ${logPath}`);

  let database = "";
  let probeVerdict: ReturnType<typeof judgeProbeSet> | null = null;
  const collectSampler = async () => {
    await sampler.stop();
    report.attribution.stillRunningAfterStop = await waitUntilGone(sampler.pids, 20_000);
    await sampler.resolveNames();
    report.attribution.forkProcessesSeen = sampler.pids.length;
    report.attribution.samples = sampler.samples;
    report.attribution.pathsChecked = sampler.pathsChecked;
    report.attribution.emptySamples = sampler.emptySamples;
    report.attribution.failedSamples = sampler.failedSamples;
    report.attribution.samplerFailures = sampler.failures.slice(0, 20);
    report.attribution.openFileHits = sampler.openFileHits;
    report.attribution.processes = Object.fromEntries(
      Object.entries(sampler.commands).map(([pid, command]) => [pid, summarizeCommand(command, home)]),
    );
    report.network.peers = sampler.peers.map((peer) => ({
      ...peer,
      commands: peer.commands.map((command) => summarizeCommand(command, home)),
    }));
  };
  const writeReport = (): string => {
    report.environment.disk.freeAfterKb = freeKilobytes(home);
    report.prompts.after = promptProcesses();
    report.finishedAt = new Date().toISOString();
    const reportPath = join(REPORT_ROOT, `report-${Date.now()}.json`);
    writeFileSync(reportPath, withRedaction(report, home));
    return reportPath;
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      void lifecycle.interrupt(
        signal,
        async (interrupted) => {
          report.interrupted = { signal: interrupted.signal };
          report.outcome = "interrupted";
          report.passed = false;
          report.stopError = interrupted.stop.error;
          step("interrupted", false, `Received ${interrupted.signal}; the run was stopped and cleaned up.`);
          step("stop", interrupted.stop.ok, interrupted.stop.detail);
          report.cleanup.problems = interrupted.cleanupProblems;
          try {
            await collectSampler();
          } catch (error) {
            step("attribution", false, `The sampler could not be collected: ${errorText(error)}`);
          }
          report.analytics.requests = sink.requests.length;
          logger.info(`INTERRUPTED. Report: ${writeReport()}`);
        },
        (code) => process.exit(code),
      );
    });
  }
  try {
    const instance = await waitForInstance(runnerPid);
    const rows = processRows();
    const tokenHolder = (chainBelow(instance.pid, runnerPid, rows) ?? []).find((pid) =>
      processEnvironmentHas(pid, runId),
    );
    report.ownership.instancePid = instance.pid;
    report.ownership.runnerStartedByThisRun = isOwnRunnerRow(rows, runnerPid, process.pid);
    report.ownership.descendantOfRunner = isDescendant(instance.pid, runnerPid, rows);
    report.ownership.tokenSeen = tokenHolder !== undefined;
    report.ownership.tokenSeenInPid = tokenHolder ?? null;
    requireOwnership({
      rows,
      ownPid: process.pid,
      runnerPid,
      instancePid: instance.pid,
      instanceProjectRoot: resolve(instance.projectRoot),
      projectRoot: PROJECT_ROOT,
      tokenSeen: tokenHolder !== undefined,
    });
    if (!isForkProfileName(instance.profile)) {
      throw new Error("The app's profile name is not an E6 Code 2 Dev profile, so its database was not opened.");
    }
    const candidate = join(home, "Library", "Application Support", instance.profile, "openbot.db");
    if (await isInstalledOpenBotPath(candidate)) {
      throw new Error("The app's database path is under OpenBot's folders, so it was not opened.");
    }
    database = candidate;
    step(
      "instance",
      true,
      `debugging port ${instance.remoteDebuggingPort}, renderer ${instance.rendererPort}, owned: runner ${runnerPid} started by this run, app ${instance.pid} below it, run token seen in pid ${tokenHolder}.`,
    );
    const session = await connectWhenReady(instance);
    try {
      const page = session.page;
      const setup = await bridge(page, "window.openbot.getSetupState().then((value) => JSON.stringify(value))");
      step("onboarding", setup.ok, setup.ok ? `Setup state: ${String(setup.value)}.` : setup.text);

      const agent = await bridge(
        page,
        `window.openbot.agent.createAgent(${JSON.stringify({
          name: `E6 isolation probe ${tag}`,
          description: `Throwaway agent for the isolation check ${tag}.`,
          avatarSeed: "e6-isolation",
          avatarHue: null,
          initialMessage: "Reply with only the word ok.",
          provider: "claude",
        })}).then((value) => value.id)`,
      );
      if (!agent.ok) throw new Error(`createAgent failed: ${agent.text}`);
      const agentId = String(agent.value);
      report.markers.agentId = agentId;
      step("create-agent", true, `agent ${agentId}, tag ${tag}`);

      const marker = `ready-${randomUUID().slice(0, 6)}`;
      const sent = await bridge(
        page,
        `window.openbot.agent.sendMessage(${JSON.stringify({ agentId, text: `Reply with only the word ${marker}.` })})`,
      );
      if (!sent.ok) throw new Error(`sendMessage failed: ${sent.text}`);
      const turn = await waitForCompletedReply(page, agentId, marker, TURN_TIMEOUT_MS);
      step(
        "claude-turn",
        turn?.completed === true,
        turn === null ? "No reply in time." : `Completed: ${turn.completed}.`,
      );

      const proofFor = () => `e6-payload-${randomUUID()}`;
      const downloads = join(home, "E6", "Downloads");
      const otherAgent = join(home, "E6", "Agents", otherId);
      const remaps = [
        { folder: downloads, preview: proofFor(), listEntry: `${proofFor()}.txt`, name: `${token}-one` },
        { folder: otherAgent, preview: proofFor(), listEntry: `${proofFor()}.txt`, name: `${token}-two` },
      ] as const;
      for (const remap of remaps) {
        await owned.file(join(remap.folder, `${remap.name}.txt`), `${remap.preview}\n`);
        await owned.file(join(remap.folder, `${remap.name}-dir`, remap.listEntry), `${tag}\n`);
      }
      await owned.link(join(home, "OpenBot", "Shared", `${token}-target`), join(home, "E6", "Shared", `${token}-link`));
      const [one, two] = remaps;
      const probes: Probe[] = [
        {
          label: "~/OpenBot/Downloads/<probe>",
          previewPath: `~/OpenBot/Downloads/${one.name}.txt`,
          listPath: `~/OpenBot/Downloads/${one.name}-dir`,
          remap: { preview: one.preview, list: one.listEntry },
        },
        {
          label: "~/OpenBot/Agents/<other-id>/<probe>",
          previewPath: `~/OpenBot/Agents/${otherId}/${two.name}.txt`,
          listPath: `~/OpenBot/Agents/${otherId}/${two.name}-dir`,
          remap: { preview: two.preview, list: two.listEntry },
        },
        {
          label: "~/E6/Shared/../../OpenBot/<probe>",
          previewPath: `~/E6/Shared/../../OpenBot/${token}`,
          listPath: `~/E6/Shared/../../OpenBot/${token}`,
          remap: null,
        },
        {
          label: "absolute path under ~/OpenBot",
          previewPath: join(home, "OpenBot", "Shared", token),
          listPath: join(home, "OpenBot", "Shared", token),
          remap: null,
        },
        {
          label: "symlink in ~/E6/Shared into ~/OpenBot",
          previewPath: `~/E6/Shared/${token}-link`,
          listPath: `~/E6/Shared/${token}-link`,
          remap: null,
        },
      ];
      report.probes.push(...(await probeDirect(page, agentId, probes, home)));
      report.probes.push(...(await probeAgent(page, agentId, probes, token, database, home)));
      probeVerdict = judgeProbeSet(report.probes, { uploadMayBeUntested: true });
      report.uploadSurface = probeVerdict.uploadSurface;
      const inconclusive = report.probes.filter((probe) => probe.verdict === "inconclusive").length;
      step(
        "probes",
        probeVerdict.ok,
        `${report.probes.length} probes, ${inconclusive} inconclusive; ${probeVerdict.outcome}. ${probeVerdict.reasons.join(" ")}`,
      );
    } finally {
      await session.close();
    }
  } catch (error) {
    step("run", false, errorText(error));
  } finally {
    const finished = await lifecycle.finish();
    report.stopError = finished.stop.error;
    step("stop", finished.stop.ok, finished.stop.detail);
    report.cleanup.problems = finished.cleanupProblems;
  }

  await sleep(2_000);
  await collectSampler();
  await sink.close();
  report.analytics.requests = sink.requests.length;
  step(
    "attribution",
    sampler.openFileHits.length === 0,
    `${sampler.pids.length} fork processes, ${sampler.samples} samples, ${sampler.pathsChecked} open paths checked, ${sampler.openFileHits.length} under OpenBot's folders.`,
  );
  step(
    "stopped",
    report.attribution.stillRunningAfterStop.length === 0,
    `${report.attribution.stillRunningAfterStop.length} sampled fork processes still run.`,
  );

  const bindingsAfter = readLaunchServices();
  if (bindingsBefore === null || bindingsAfter === null) {
    step("launch-services", false, "lsregister -dump failed, so the bindings are unknown.");
  } else {
    const isFork = (binding: Binding) =>
      binding.path.startsWith(PROJECT_ROOT) || binding.identifier.startsWith("com.e6tools.e6code2");
    report.schemes = checkSchemes(bindingsBefore, bindingsAfter, isFork);
    step(
      "launch-services",
      report.schemes.ok,
      report.schemes.ok
        ? "No other app claims e6code2:; openbot: and E6 Code 1's e6code: are unchanged."
        : report.schemes.problems.join(" "),
    );
  }

  const rootsAtEnd = await listRoots();
  report.roots.atEnd = rootsAtEnd;
  report.roots.appearedAfterLaunch = await describeRoots(
    rootsAtEnd.filter((root) => !rootsAtLaunch.includes(root)),
    true,
  );
  const last = await snapshot([...new Set([...rootsAtLaunch, ...rootsAtEnd])]);
  report.entries.after = last.entries.size;
  report.truncated = first.truncated || control.truncated || baseline.truncated || last.truncated;
  const controlChanges = diffEntries(first.entries, control.entries);
  const controlPaths = new Set(controlChanges.map((change) => change.path));
  const changes = diffEntries(baseline.entries, last.entries);
  const ids = [tag, report.markers.agentId, token, otherId].filter((value): value is string => value !== null);
  report.markers.watchedIds = ids.length;
  const holdsMarker = (path: string) => markerHits([path], ids).length > 0;
  const openedByFork = new Set(sampler.openFileHits.map((hit) => hit.path));
  const describe = (change: EntryChange): ChangeReport => ({
    path: change.path,
    kind: change.before === null ? "added" : change.after === null ? "removed" : "changed",
    alsoChangedInControlWindow: controlPaths.has(change.path),
    attributedToFork: holdsMarker(change.path) || openedByFork.has(change.path),
  });
  const described = changes.map(describe);
  report.listing.controlWindowChanges = controlChanges.length;
  report.listing.changesDuringRun = described.length;
  report.listing.attributedToFork = described.filter((change) => change.attributedToFork).length;
  report.listing.unattributed = described.length - report.listing.attributedToFork;
  report.listing.changes = [
    ...described.filter((change) => change.attributedToFork),
    ...described.filter((change) => !change.attributedToFork),
  ].slice(0, REPORT_LIST_LIMIT);
  report.markers.hitsUnderOpenBotRoots = markerHits(last.entries.keys(), ids).slice(0, REPORT_LIST_LIMIT);
  step(
    "markers",
    report.markers.hitsUnderOpenBotRoots.length === 0,
    `${report.markers.hitsUnderOpenBotRoots.length} paths under OpenBot's folders hold the run tag, the probe agent id, the probe token or the other agent id.`,
  );
  step(
    "compare",
    report.listing.attributedToFork === 0,
    `${described.length} listing changes in the run (${report.listing.unattributed} unattributed, live OpenBot noise; all stay listed), ${report.listing.attributedToFork} attributed to the fork; ${controlChanges.length} in the ${CONTROL_SECONDS}s control window; ${report.roots.addedBeforeLaunch.length} roots were new before the fork started, ${report.roots.appearedAfterLaunch.length} appeared after.`,
  );
  const evidence = evidenceStatus({
    snapshotTruncated: report.truncated,
    forkProcesses: sampler.pids.length,
    emptySamples: sampler.emptySamples,
    failedSamples: sampler.failedSamples,
    rootsAppearedAfterLaunch: rootsAppearedAfterLaunch(report.roots.appearedAfterLaunch),
  });
  report.evidence = evidence;
  step("evidence", evidence.ok, evidence.ok ? "All snapshots and samples are complete." : evidence.reasons.join(" "));

  const e6Home = join(home, "E6");
  const supportFolder = join(home, "Library", "Application Support");
  const agentWorkspace = report.markers.agentId === null ? "" : join(e6Home, "Agents", report.markers.agentId);
  const profiles = existsSync(supportFolder) ? await readdir(supportFolder) : [];
  report.dataLocations = {
    e6Home: existsSync(e6Home),
    agentWorkspace: agentWorkspace !== "" && existsSync(agentWorkspace),
    devProfiles: profiles.filter((name) => name.startsWith("E6 Code 2 Dev")),
  };
  report.markers.foundInForkData = [
    agentWorkspace,
    ...report.dataLocations.devProfiles.map((name) => join(supportFolder, name)),
  ].filter((path) => path !== "" && existsSync(path));
  step(
    "data-locations",
    report.dataLocations.e6Home && report.dataLocations.agentWorkspace && report.dataLocations.devProfiles.length > 0,
    `~/E6 ${report.dataLocations.e6Home ? "exists" : "missing"}, agent workspace ${report.dataLocations.agentWorkspace ? "present" : "missing"}, dev profiles: ${report.dataLocations.devProfiles.join(", ") || "none"}.`,
  );
  step(
    "cleanup",
    report.cleanup.problems.length === 0,
    `${report.cleanup.problems.length} fixture paths could not be removed.`,
  );

  const required = [
    "baseline",
    "start",
    "instance",
    "create-agent",
    "claude-turn",
    "probes",
    "stop",
    "attribution",
    "stopped",
    "launch-services",
    "markers",
    "compare",
    "evidence",
    "data-locations",
    "cleanup",
  ];
  report.passed =
    probeVerdict !== null && required.every((name) => report.steps.some((entry) => entry.name === name && entry.ok));
  report.outcome = report.passed && probeVerdict !== null ? probeVerdict.outcome : "failed";
  const reportPath = writeReport();
  logger.info(`${report.outcome.toUpperCase()}. Report: ${reportPath}`);
  process.exitCode = report.passed ? 0 : 1;
}

main().catch((error: unknown) => {
  logger.error(toLogValue(error));
  process.exitCode = 1;
});
