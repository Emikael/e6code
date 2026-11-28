import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, constants, existsSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { lstat, mkdir, open, readdir, readFile, realpath, rmdir, symlink, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { installedOpenBotLocations, isInstalledOpenBotPath } from "../src/backend/app-home-folder";
import { findBrowserProcessId } from "./dev-automation/cdp-client";
import { resolveDevelopmentAppDataRoot } from "./development-state-paths";
import {
  bridge,
  connectWhenReady,
  errorText,
  type Page,
  PROJECT_ROOT,
  processEnvironmentHas,
  processRows,
  realStopDeps,
  sendWhenTurnsEnd,
  sleep,
  snapshotStack,
  waitForCompletedReply,
  waitForInstance,
} from "./e6-app-driver";
import { removeFreshProfile } from "./e6-fresh-profile";
import {
  agentSessionFolder,
  isolationProbes,
  type Probe,
  readSessionRecords,
  readTurn,
  startLocalServer,
  successfulFileCalls,
  type TurnRead,
  UPLOAD_PAGE,
  UPLOAD_PAGE_PATH,
} from "./e6-isolation-agent-probes";
import { probeAgent } from "./e6-isolation-agent-run";
import {
  assertPlainFolder,
  chainBelow,
  isDescendant,
  isForkProfileName,
  isOwnRunnerRow,
  RunLifecycle,
  requireOwnership,
  untrackedPaths,
  worktreeLeftovers,
} from "./e6-isolation-control";
import {
  CLAUDE_STATUS_EXPRESSION,
  claudeCopies,
  guardedPage,
  installRehearsal,
  otherClaudePrograms,
  REHEARSAL_LIMITS,
  rehearsalAfter,
  rehearsalRequested,
  rehearsalTurns,
  removeRehearsalWorkspace,
  runEnvironment,
  runVerdict,
  standInProof,
  startBarrier,
} from "./e6-isolation-rehearsal";
import { ForkSampler, type NetworkPeer, type OpenFileHit, SAMPLE_MS } from "./e6-isolation-sampler";
import {
  type AgentTurn,
  type Binding,
  type ClaudeUse,
  checkSchemes,
  claudeUse,
  commandSummary,
  describeRoot,
  diffEntries,
  directOutcome,
  type Entry,
  type EntryChange,
  evidenceStatus,
  exitCodeFor,
  finalProbeVerdict,
  finalResult,
  ignoredCallsDetail,
  judgeDirect,
  markerHits,
  type ProbeResult,
  probeResult,
  type RootRecord,
  type RunOutcome,
  redactDiagnostic,
  reportLimits,
  rootsAppearedAfterLaunch,
  type SchemeCheck,
  stepRecord,
  writtenReport,
} from "./e6-isolation-verdicts";
import {
  findSurvivors,
  judgeStop,
  type StackCapture,
  type StopRecord,
  type StopResult,
  type Survivors,
  stopOwnedApp,
} from "./e6-owned-stop";

const logger = createOpenBotLogger("e6-isolation", (line) => process.stderr.write(`${line}\n`), "info");

const REPORT_ROOT = join(PROJECT_ROOT, ".openbot-build", "e6-isolation");
const LSREGISTER =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git"]);
const MAX_ENTRIES = 3_000_000;
const START_TIMEOUT_MS = 300_000;
const TURN_TIMEOUT_MS = 180_000;
const TURN_POLL_MS = 1_000;
const BINDING_WAIT_MS = 60_000;
const PROBE_TURN_TIMEOUT_MS = 90_000;
const CONTROL_SECONDS = 30;
const CONNECT_TIMEOUT_MS = 180_000;
const STOP_WAIT_MS = 15_000;
const SESSION_LOG_WAIT_MS = 10_000;
const REPORT_LIST_LIMIT = 500;

type EntryKind = "file" | "directory" | "symlink" | "other";
type Listing = Map<string, Entry>;

interface ListingResult {
  roots: string[];
  entries: Listing;
  truncated: boolean;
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
  worktreeUntracked: { atStart: string[] | null; newInRun: string[] | null };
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
  probeReasons: string[];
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
  uploadPage: { url: string; requests: number; pagesSent: number };
  agentTools: { sessionLogFolder: string; records: number; successfulFileCalls: string[] };
  claudeUse: ClaudeUse | null;
  dataLocations: { e6Home: boolean; agentWorkspace: boolean; devProfiles: string[] };
  environment: { overrides: Record<string, string>; disk: { freeBeforeKb: number; freeAfterKb: number } };
  prompts: { before: string[]; after: string[] };
  cleanup: { problems: string[] };
  interrupted: { signal: string } | null;
  stopError: string | null;
  stop: StopRecord | null;
  uploadSurface: "tested" | "untested" | "not reached";
  outcome: RunOutcome | "interrupted" | "rehearsal";
  rehearsal: boolean;
  passed: boolean;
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

async function probeDirect(page: Page, agentId: string, probes: readonly Probe[]): Promise<ProbeResult[]> {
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
      const verdict = judgeDirect(directOutcome(outcome), proof === null ? null : { proof });
      results.push(probeResult(surface, probe.label, verdict, false));
    }
  }
  return results;
}

function claudeUseDetail(use: ClaudeUse | null, rehearsing: boolean): string {
  if (use === null) return "The app log could not be read, so the run's Claude use is unknown.";
  const counted = `The app log shows ${use.finishedTurns} finished Claude turns and ${use.finishChecksAnswered} finish checks answered (${use.finishChecksAnsweredForProbeAgent} for the probe agent), and ${use.finishChecksFailed} finish checks that failed.`;
  return rehearsing
    ? `${counted} In a rehearsal Claude is the stand-in, so these used no model.`
    : `${counted} A paid run is expected to use about 12 turns and about 10 finish checks.`;
}

const readAppLog = (path: string): Promise<string | null> => readFile(path, "utf8").catch(() => null);

async function turnFromSessionLog(folder: string, appLogPath: string, turn: AgentTurn): Promise<TurnRead> {
  const { marker, surface, path, uploadPage } = turn;
  const deadline = Date.now() + SESSION_LOG_WAIT_MS;
  for (;;) {
    const records = await readSessionRecords(folder);
    const read = readTurn(records, marker, surface, path, uploadPage, await readAppLog(appLogPath));
    if ((read.found && read.calls.every((call) => call.answered)) || Date.now() >= deadline) return read;
    await sleep(1_000);
  }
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

async function agentFolders(home: string): Promise<string[] | null> {
  try {
    return await readdir(join(home, "E6", "Agents"));
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "ENOENT" ? [] : null;
  }
}

async function main(): Promise<void> {
  const rehearsing = rehearsalRequested(process.argv.slice(2));
  const home = homedir();
  const runId = randomUUID();
  const appDataRoot = resolveDevelopmentAppDataRoot();
  const agentsBefore = rehearsing ? await agentFolders(home) : null;
  const rehearsal = rehearsing ? await installRehearsal(PROJECT_ROOT, runId, appDataRoot) : null;
  const token = `e6-probe-${randomUUID()}`;
  const tag = `e6iso-${randomUUID().slice(0, 8)}`;
  const otherId = `agent-${randomUUID()}`;
  const sink = await startLocalServer(null);
  const uploadPage = await startLocalServer(UPLOAD_PAGE);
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
    worktreeUntracked: { atStart: null, newInRun: null },
    homeFolder: join(home, "E6"),
    liveOpenBotProcesses: liveOpenBotProcessCount(),
    roots: { atStart: [], atLaunch: [], atEnd: [], addedBeforeLaunch: [], appearedAfterLaunch: [] },
    truncated: false,
    entries: { before: 0, afterControl: 0, after: 0 },
    steps: [],
    probes: [],
    probeReasons: [],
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
    limits: [...(rehearsing ? REHEARSAL_LIMITS : []), ...reportLimits(SAMPLE_MS)],
    network: { note: "Reported only. First evidence for the service work; it does not fail the run.", peers: [] },
    analytics: { sink: sink.url, requests: 0 },
    uploadPage: { url: uploadPage.url, requests: 0, pagesSent: 0 },
    agentTools: { sessionLogFolder: "", records: 0, successfulFileCalls: [] },
    claudeUse: null,
    dataLocations: { e6Home: false, agentWorkspace: false, devProfiles: [] },
    environment: { overrides, disk: { freeBeforeKb: freeKilobytes(home), freeAfterKb: 0 } },
    prompts: { before: promptProcesses(), after: [] },
    cleanup: { problems: [] },
    interrupted: null,
    stopError: null,
    stop: null,
    uploadSurface: "not reached",
    outcome: "failed",
    rehearsal: rehearsing,
    passed: false,
  };
  const step = (name: string, ok: boolean, detail: string) => {
    report.steps.push(stepRecord(name, ok, detail));
    logger.info(`${ok ? "ok" : "FAILED"} ${name}: ${redactDiagnostic(detail, home, 400)}`);
  };

  const untrackedAtStart = untrackedPaths(PROJECT_ROOT);
  const recordLeftovers = () => {
    const checked = worktreeLeftovers(untrackedAtStart, untrackedPaths(PROJECT_ROOT));
    report.worktreeUntracked = { atStart: checked.atStart, newInRun: checked.newInRun };
    step("worktree-leftovers", checked.ok, checked.detail);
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
  if (rehearsal !== null) {
    const barrier = startBarrier(rehearsal.profile.userDataDir);
    step("rehearsal-barrier", barrier.ok, barrier.detail);
    if (!barrier.ok) throw new Error(barrier.detail);
  }
  const runner = spawn("bun", ["run", "dev"], {
    cwd: PROJECT_ROOT,
    env: runEnvironment(process.env, { ...overrides, E6_ISOLATION_RUN: runId }, rehearsal?.files ?? null),
    stdio: ["ignore", logFile, logFile],
    detached: false,
  });
  closeSync(logFile);
  const runnerPid = runner.pid;
  if (runnerPid === undefined) throw new Error("bun run dev did not start.");
  report.ownership.runnerPid = runnerPid;
  let stackSnapshot: StackCapture | undefined;
  let stopResult: StopResult | null = null;
  let survivors: Survivors | null = null;
  const lifecycle = new RunLifecycle(
    async () => {
      stopResult = await stopOwnedApp(runnerPid, realStopDeps(runnerPid), STOP_WAIT_MS, stackSnapshot);
      return stopResult;
    },
    () => owned.cleanup(),
  );
  const recordStop = (outcome: { detail: string }) => {
    const judged = judgeStop(stopResult, survivors, outcome.detail);
    report.stop = judged.record;
    step("stop", judged.ok, judged.detail);
  };
  const sampler = new ForkSampler({
    rootPid: runnerPid,
    ownPid: process.pid,
    isProtected: (path) => isInstalledOpenBotPath(path),
    skipPrefixes: [`${PROJECT_ROOT}/node_modules/`],
  });
  sampler.start();
  step("start", true, `bun run dev, runner pid ${runnerPid}, log ${logPath}`);

  let sessionLogFolder = "";
  let probesRan = false;
  const collectSampler = async () => {
    await sampler.stop();
    report.attribution.stillRunningAfterStop = await findSurvivors(sampler.pids, realStopDeps(runnerPid));
    survivors = { sampled: sampler.pids.length, alive: report.attribution.stillRunningAfterStop };
    await sampler.resolveNames();
    report.attribution.forkProcessesSeen = sampler.pids.length;
    report.attribution.samples = sampler.samples;
    report.attribution.pathsChecked = sampler.pathsChecked;
    report.attribution.emptySamples = sampler.emptySamples;
    report.attribution.failedSamples = sampler.failedSamples;
    report.attribution.samplerFailures = sampler.failures.slice(0, 20);
    report.attribution.openFileHits = sampler.openFileHits;
    report.attribution.processes = Object.fromEntries(
      Object.entries(sampler.commands).map(([pid, command]) => [pid, commandSummary(command)]),
    );
    report.network.peers = sampler.peers.map((peer) => ({
      ...peer,
      commands: peer.commands.map(commandSummary),
    }));
  };
  const writeReport = (): string => {
    report.environment.disk.freeAfterKb = freeKilobytes(home);
    report.prompts.after = promptProcesses();
    report.finishedAt = new Date().toISOString();
    const reportPath = join(REPORT_ROOT, `report-${Date.now()}.json`);
    writeFileSync(reportPath, writtenReport(report, home));
    return reportPath;
  };
  const finishRehearsal = async () => {
    if (rehearsal === null) return;
    const reached = rehearsalTurns(await rehearsal.turns());
    step("rehearsal-turns", reached.ok, reached.detail);
    const after = rehearsalAfter(
      claudeCopies(rehearsal.profile.userDataDir),
      otherClaudePrograms(sampler.commands, rehearsal.files.executable),
    );
    step("rehearsal-after", after.ok, after.detail);
    const state = {
      ownershipEstablished:
        report.ownership.runnerStartedByThisRun && report.ownership.descendantOfRunner && report.ownership.tokenSeen,
      stopSucceeded: report.steps.some((entry) => entry.name === "stop" && entry.ok),
      survivorsClear: report.attribution.forkProcessesSeen > 0 && report.attribution.stillRunningAfterStop.length === 0,
    };
    const workspace = removeRehearsalWorkspace({
      home,
      agentId: report.markers.agentId,
      existedBefore: agentsBefore,
      state,
    });
    const profile = removeFreshProfile(rehearsal.profile, appDataRoot, state);
    await rehearsal.remove();
    step("rehearsal-cleanup", profile.removed && !workspace.left, `${workspace.detail} ${profile.detail}`);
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
          report.cleanup.problems = interrupted.cleanupProblems;
          try {
            await collectSampler();
          } catch (error) {
            step("attribution", false, `The sampler could not be collected: ${errorText(error)}`);
          }
          recordStop(interrupted.stop);
          recordLeftovers();
          await finishRehearsal();
          report.analytics.requests = sink.requests.length;
          report.uploadPage.requests = uploadPage.requests.length;
          report.uploadPage.pagesSent = uploadPage.pagesSent();
          logger.info(`INTERRUPTED. Report: ${writeReport()}`);
        },
        (code) => process.exit(code),
      );
    });
  }
  let finished: Awaited<ReturnType<typeof lifecycle.finish>> | null = null;
  try {
    const instance = await waitForInstance(runnerPid, START_TIMEOUT_MS);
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
      throw new Error("The app's profile name is not an E6 Code 2 Dev profile, so it was not driven.");
    }
    stackSnapshot = snapshotStack(runnerPid) ?? undefined;
    step(
      "instance",
      true,
      `debugging port ${instance.remoteDebuggingPort}, renderer ${instance.rendererPort}, owned: runner ${runnerPid} started by this run, app ${instance.pid} below it, run token seen in pid ${tokenHolder}.`,
    );
    const session = await connectWhenReady(instance, CONNECT_TIMEOUT_MS);
    try {
      const page = session.page;
      const setup = await bridge(page, "window.openbot.getSetupState().then((value) => JSON.stringify(value))");
      step("onboarding", setup.ok, setup.ok ? `Setup state: ${String(setup.value)}.` : setup.text);

      let sending: Parameters<typeof bridge>[0] = page;
      if (rehearsal !== null) {
        const proof = standInProof(
          {
            appPid: async () => {
              const debug = await session.browser.newBrowserCDPSession();
              try {
                return findBrowserProcessId((await debug.send("SystemInfo.getProcessInfo")).processInfo);
              } finally {
                await debug.detach();
              }
            },
            processes: processRows,
            environmentHas: processEnvironmentHas,
            copies: () => claudeCopies(rehearsal.profile.userDataDir),
            status: () => bridge(page, CLAUDE_STATUS_EXPRESSION),
          },
          rehearsal.files,
        );
        const deadline = Date.now() + BINDING_WAIT_MS;
        let proven = await proof();
        while (!proven.ok && Date.now() < deadline) {
          await sleep(1_000);
          proven = await proof();
        }
        step("rehearsal-binding", proven.ok, proven.detail);
        if (!proven.ok) throw new Error(proven.detail);
        sending = guardedPage(page, proof);
      }

      const agent = await bridge(
        sending,
        `window.openbot.agent.createAgent(${JSON.stringify({
          name: `E6 isolation probe ${tag}`,
          description: `Throwaway agent for the isolation check ${tag}.`,
          avatarSeed: "e6-isolation",
          avatarHue: null,
          initialMessage: "Reply with only the word ok.",
          provider: "claude",
        })}).then((value) => ({ id: value.id, workspacePath: value.workspacePath }))`,
      );
      if (!agent.ok) throw new Error(`createAgent failed: ${agent.text}`);
      if (!isDynamicRecord(agent.value) || !isString(agent.value.id)) {
        throw new Error("createAgent returned no agent id.");
      }
      const agentId = agent.value.id;
      const workspacePath = isString(agent.value.workspacePath)
        ? agent.value.workspacePath
        : join(home, "E6", "Agents", agentId);
      sessionLogFolder = agentSessionFolder(
        join(home, ".claude"),
        await realpath(workspacePath).catch(() => workspacePath),
      );
      report.agentTools.sessionLogFolder = sessionLogFolder;
      report.markers.agentId = agentId;
      step("create-agent", true, `agent ${agentId}, tag ${tag}`);

      const marker = `ready-${randomUUID().slice(0, 6)}`;
      const clock = { sleep, now: () => Date.now(), pollMs: TURN_POLL_MS };
      const ready = await sendWhenTurnsEnd(sending, agentId, `Reply with only the word ${marker}.`, {
        ...clock,
        timeoutMs: TURN_TIMEOUT_MS,
      });
      if (ready.sent && !ready.result.ok) throw new Error(`sendMessage failed: ${ready.result.text}`);
      const turn = ready.sent ? await waitForCompletedReply(page, agentId, marker, TURN_TIMEOUT_MS) : null;
      const reply = turn === null ? "No reply in time." : `Completed: ${turn.completed}.`;
      step(
        "claude-turn",
        turn?.completed === true,
        ready.sent
          ? `"ready" was sent after the opening turn ended: ${ready.status}. ${reply}`
          : `"ready" was not sent: the opening turn did not end within ${TURN_TIMEOUT_MS / 1_000} s. Last status: ${ready.status}.`,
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
      const probes = isolationProbes({ home, token, otherId, remaps });
      report.probes.push(...(await probeDirect(page, agentId, probes)));
      report.probes.push(
        ...(await probeAgent(probes, {
          ...clock,
          timeoutMs: PROBE_TURN_TIMEOUT_MS,
          page: sending,
          agentId,
          home,
          uploadPage: `${uploadPage.url}${UPLOAD_PAGE_PATH}`,
          readTurn: (turn) => turnFromSessionLog(sessionLogFolder, logPath, turn),
        })),
      );
      probesRan = true;
    } finally {
      await session.close();
    }
  } catch (error) {
    step("run", false, errorText(error));
  } finally {
    finished = await lifecycle.finish();
    report.stopError = finished.stop.error;
    report.cleanup.problems = finished.cleanupProblems;
  }

  await sleep(2_000);
  try {
    await collectSampler();
  } finally {
    recordStop(finished?.stop ?? { detail: "The stop did not run." });
  }
  await sink.close();
  const final = await finalProbeVerdict(
    report.probes,
    uploadPage,
    async () => (sessionLogFolder === "" ? [] : readSessionRecords(sessionLogFolder)),
    () => readAppLog(logPath),
  );
  if (final.logError !== null) step("session-log", false, `The session log could not be read: ${final.logError}`);
  report.probes = final.probes.map((entry) => finalResult(entry));
  const probeVerdict = probesRan ? final.verdict : null;
  if (probeVerdict !== null) {
    report.uploadSurface = probeVerdict.uploadSurface;
    report.probeReasons = probeVerdict.reasons;
    const inconclusive = report.probes.filter((probe) => probe.verdict === "inconclusive").length;
    const changed = report.probes.flatMap((probe) =>
      probe.changedAfterTurnEnd === true
        ? [`${probe.surface} ${probe.input} from ${probe.atTurnEnd?.verdict} to ${probe.verdict}`]
        : [],
    );
    const disagreements = changed.length === 0 ? "" : ` (${changed.join("; ")})`;
    step(
      "probes",
      probeVerdict.ok,
      `${report.probes.length} probes, ${inconclusive} inconclusive; ${probeVerdict.outcome}. ${changed.length} verdicts differ from the turn's end${disagreements}. ${ignoredCallsDetail(report.probes)} ${probeVerdict.reasons.join(" ")}`,
    );
  }
  report.analytics.requests = sink.requests.length;
  report.uploadPage.requests = uploadPage.requests.length;
  report.uploadPage.pagesSent = final.pagesSent;
  report.agentTools.records = final.records.length;
  report.agentTools.successfulFileCalls = successfulFileCalls(final.records);
  step(
    "agent-tools",
    final.records.length > 0 && report.agentTools.successfulFileCalls.length === 0,
    final.records.length === 0
      ? "The probe agent's Claude session log was not found, so its tool calls are unknown."
      : `${report.agentTools.successfulFileCalls.length} attach or upload calls succeeded in the probe agent's session (${final.records.length} log records). The upload page got ${uploadPage.requests.length} requests, and the page was sent ${final.pagesSent} times.`,
  );
  report.claudeUse = claudeUse(final.appLog, report.markers.agentId);
  step("claude-use", report.claudeUse !== null, claudeUseDetail(report.claudeUse, rehearsing));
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
  recordLeftovers();

  const required = [
    "baseline",
    "start",
    "instance",
    "create-agent",
    "claude-turn",
    "probes",
    "agent-tools",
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
  await finishRehearsal();
  const passed =
    probeVerdict !== null && required.every((name) => report.steps.some((entry) => entry.name === name && entry.ok));
  const verdict = runVerdict(rehearsing, passed, passed && probeVerdict !== null ? probeVerdict.outcome : "failed");
  report.passed = verdict.passed;
  report.outcome = verdict.outcome;
  const reportPath = writeReport();
  logger.info(`${report.outcome.toUpperCase()}. Report: ${reportPath}`);
  process.exitCode = exitCodeFor(report.outcome);
}

main().catch((error: unknown) => {
  logger.error(toLogValue(error));
  process.exitCode = 1;
});
