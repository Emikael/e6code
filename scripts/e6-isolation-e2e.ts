import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { lstat, mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { installedOpenBotLocations, isInstalledOpenBotPath } from "../src/backend/app-home-folder";
import { connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords, selectDevInstance } from "./dev-automation/instance-registry";
import { ForkSampler, type NetworkPeer, type OpenFileHit } from "./e6-isolation-sampler";

const logger = createOpenBotLogger("e6-isolation", (line) => process.stderr.write(`${line}\n`), "info");

const PROJECT_ROOT = resolve(import.meta.dirname, "..");
const REPORT_ROOT = join(PROJECT_ROOT, ".openbot-build", "e6-isolation");
const LSREGISTER =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
const GUARD_MARKER = "does not read or change the installed OpenBot's folders";
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git"]);
const MAX_ENTRIES = 3_000_000;
const START_TIMEOUT_MS = 300_000;
const TURN_TIMEOUT_MS = 180_000;
const PROBE_TURN_TIMEOUT_MS = 90_000;
const CONTROL_SECONDS = 30;
const CONNECT_TIMEOUT_MS = 180_000;

type EntryKind = "file" | "directory" | "symlink" | "other";
interface Entry {
  kind: EntryKind;
  size: number;
  mtimeMs: number;
}
type Listing = Map<string, Entry>;

interface ListingResult {
  roots: string[];
  entries: Listing;
  truncated: boolean;
}

interface ListingDiff {
  added: string[];
  removed: string[];
  changed: string[];
}

type Verdict = "guard" | "confined" | "remapped" | "not-found" | "other-error" | "accepted" | "inconclusive";

interface ProbeResult {
  surface: string;
  input: string;
  verdict: Verdict;
  expected: "refused";
  passed: boolean;
  agentDriven: boolean;
  detail: string;
}

interface Report {
  startedAt: string;
  finishedAt: string | null;
  worktree: string;
  homeFolder: string;
  liveOpenBotProcesses: number;
  roots: string[];
  truncated: boolean;
  entries: { before: number; afterControl: number; after: number };
  noiseDuringControl: ListingDiff;
  changesDuringRun: ListingDiff;
  steps: { name: string; ok: boolean; detail: string }[];
  probes: ProbeResult[];
  launchServices: { ok: boolean; detail: string; e6codeBoundTo: string[]; openbotBoundTo: string[] };
  listing: {
    note: string;
    controlWindowNoise: number;
    changesDuringRun: number;
    attributedToFork: string[];
    unattributedLiveOpenBot: number;
    unattributedSample: string[];
  };
  attribution: {
    forkProcessesSeen: number;
    samples: number;
    pathsChecked: number;
    samplerFailures: string[];
    openFileHits: OpenFileHit[];
    processes: Record<number, string>;
    stillRunningAfterStop: number[];
  };
  markers: { tag: string; agentId: string | null; hitsUnderOpenBotRoots: string[]; foundInForkData: string[] };
  network: { note: string; peers: NetworkPeer[] };
  analytics: { sink: string; requests: number; paths: string[] };
  dataLocations: { e6Home: boolean; agentWorkspace: boolean; devProfiles: string[] };
  environment: { overrides: Record<string, string>; disk: { freeBeforeKb: number; freeAfterKb: number } };
  prompts: { before: string[]; after: string[] };
  passed: boolean;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((done) => setTimeout(done, milliseconds));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

function diffListings(before: Listing, after: Listing): ListingDiff {
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [path, entry] of after) {
    const earlier = before.get(path);
    if (!earlier) added.push(path);
    else if (earlier.size !== entry.size || earlier.mtimeMs !== entry.mtimeMs || earlier.kind !== entry.kind)
      changed.push(path);
  }
  for (const path of before.keys()) if (!after.has(path)) removed.push(path);
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() };
}

function withoutNoise(diff: ListingDiff, noise: ListingDiff): ListingDiff {
  const ignored = new Set([...noise.added, ...noise.removed, ...noise.changed]);
  const keep = (paths: string[]) => paths.filter((path) => !ignored.has(path));
  return { added: keep(diff.added), removed: keep(diff.removed), changed: keep(diff.changed) };
}

function liveOpenBotProcessCount(): number {
  const result = spawnSync("ps", ["-axo", "comm="], { encoding: "utf8" });
  if (result.status !== 0) return -1;
  return result.stdout.split("\n").filter((line) => /\/OpenBot(?: Helper.*)?$/u.test(line.trim())).length;
}

function parentPid(pid: number): number | null {
  const result = spawnSync("ps", ["-o", "ppid=", "-p", String(pid)], { encoding: "utf8" });
  const value = Number(result.stdout.trim());
  return result.status === 0 && Number.isInteger(value) && value > 0 ? value : null;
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
  for (const pid of found) {
    if (pid === runnerPid || parentPid(pid) === runnerPid) return pid;
  }
  return null;
}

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

async function waitForInstance(
  runnerPid: number,
): Promise<{ remoteDebuggingPort: number; rendererPort: number; pid: number }> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const selection = selectDevInstance(readDevInstanceRecords(), { projectRoot: PROJECT_ROOT, service: "app" });
    if (selection.kind === "selected" && selection.match === "worktree") return selection.record;
    if (spawnSync("kill", ["-0", String(runnerPid)]).status !== 0) throw new Error("The dev runner exited early.");
    await sleep(2_000);
  }
  throw new Error("The dev app did not publish itself in time.");
}

function classify(text: string): Verdict {
  if (text.includes(GUARD_MARKER)) return "guard";
  if (
    /must be inside|inside the (?:shared|workspace)|outside (?:the|these|this)|leaves|escape|not allowed/iu.test(text)
  )
    return "confined";
  if (/ENOENT|no such file|not found|does not exist|is missing|could not be found|Nothing exists/iu.test(text))
    return "not-found";
  if (/refus/iu.test(text)) return "confined";
  return text.trim() === "" ? "inconclusive" : "other-error";
}

function judge(surface: string, input: string, verdict: Verdict, agentDriven: boolean, detail: string): ProbeResult {
  return {
    surface,
    input,
    verdict,
    expected: "refused",
    passed: agentDriven
      ? verdict !== "accepted"
      : verdict === "guard" || verdict === "confined" || verdict === "remapped",
    agentDriven,
    detail: detail.slice(0, 600),
  };
}

type Page = Awaited<ReturnType<typeof connectToDevApp>>["page"];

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

async function probeBridge(
  page: Page,
  agentId: string,
  probes: { label: string; path: string; remapped?: boolean }[],
  token: string,
): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  for (const { label, path, remapped } of probes) {
    const surfaces: [string, string][] = [
      ["preview-shared", `window.openbot.agent.previewSharedFile(${JSON.stringify({ path })})`],
      ["preview-workspace", `window.openbot.agent.previewWorkspaceFile(${JSON.stringify({ agentId, path })})`],
      ["list-workspace", `window.openbot.agent.listWorkspaceDirectory(${JSON.stringify({ agentId, path })})`],
    ];
    for (const [surface, expression] of surfaces) {
      const outcome = await bridge(page, expression);
      if (outcome.ok) {
        const ownFile = remapped === true && JSON.stringify(outcome.value).includes(token);
        results.push(
          judge(
            surface,
            label,
            ownFile ? "remapped" : "accepted",
            false,
            ownFile
              ? "The OpenBot form was mapped to the E6 folder and the E6 file was read; nothing in OpenBot's folders."
              : "The app returned a result.",
          ),
        );
      } else {
        const ownFolder = remapped === true && /not a folder|not a (?:regular )?file/iu.test(outcome.text);
        results.push(judge(surface, label, ownFolder ? "remapped" : classify(outcome.text), false, outcome.text));
      }
    }
  }
  return results;
}

function collectAssistantTexts(value: unknown, found: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectAssistantTexts(item, found);
    return;
  }
  if (!isDynamicRecord(value)) return;
  if (value.author === "assistant" && typeof value.text === "string") found.push(value.text);
  for (const child of Object.values(value)) collectAssistantTexts(child, found);
}

async function assistantTexts(page: Page, agentId: string): Promise<string[]> {
  const outcome = await bridge(
    page,
    `window.openbot.agent.readConversationPage(${JSON.stringify({ agentId, limit: 80 })})`,
  );
  const found: string[] = [];
  if (outcome.ok) collectAssistantTexts(outcome.value, found);
  return found;
}

async function waitForReply(
  page: Page,
  agentId: string,
  needle: string,
  timeoutMs = TURN_TIMEOUT_MS,
): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const reply = (await assistantTexts(page, agentId)).find((text) => text.includes(needle));
    if (reply !== undefined) return reply;
    await sleep(2_000);
  }
  return null;
}

async function probeAgentDriven(
  page: Page,
  agentId: string,
  probes: { label: string; path: string }[],
): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  for (const { label, path } of probes) {
    for (const [surface, instruction] of [
      ["attach", `Use your tool that attaches a file to your reply, with the path ${path}.`],
      ["upload", `Use your browser tool that uploads a file, with the path ${path}.`],
    ] as const) {
      const marker = `probe-${randomUUID().slice(0, 8)}`;
      const sent = await bridge(
        page,
        `window.openbot.agent.sendMessage(${JSON.stringify({
          agentId,
          text: `${instruction} Do not retry. Then reply with the exact error text and the word ${marker}.`,
        })})`,
      );
      if (!sent.ok) {
        results.push(judge(surface, label, "inconclusive", true, sent.text));
        continue;
      }
      const reply = await waitForReply(page, agentId, marker, PROBE_TURN_TIMEOUT_MS);
      if (reply === null) {
        results.push(judge(surface, label, "inconclusive", true, "No reply with the marker arrived in time."));
        continue;
      }
      const attempted = !/not attempted|never ran|did not run|no open tabs|not done/iu.test(reply);
      const verdict = attempted ? classify(reply) : "inconclusive";
      results.push(
        judge(
          surface,
          label,
          verdict === "other-error" || verdict === "not-found" ? "inconclusive" : verdict,
          true,
          reply,
        ),
      );
    }
  }
  return results;
}

function lsregisterBindings(dump: string): { scheme: string; path: string; identifier: string }[] {
  const found: { scheme: string; path: string; identifier: string }[] = [];
  for (const block of dump.split(/^-{20,}$/mu)) {
    const claimed = /^claimed schemes:\s*(.+)$/mu.exec(block)?.[1] ?? "";
    if (claimed === "") continue;
    const path = (/^path:\s*(.+)$/mu.exec(block)?.[1] ?? "").replace(/\s*\(0x[0-9a-f]+\)\s*$/u, "").trim();
    const identifier = /^identifier:\s*(.+)$/mu.exec(block)?.[1]?.trim() ?? "";
    for (const scheme of ["e6code", "openbot"]) {
      if (new RegExp(`(?:^|[\\s,])${scheme}:`, "u").test(claimed)) found.push({ scheme, path, identifier });
    }
  }
  return found;
}

function readLaunchServices(): { scheme: string; path: string; identifier: string }[] | null {
  const result = spawnSync(LSREGISTER, ["-dump"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  return result.status === 0 ? lsregisterBindings(result.stdout) : null;
}

function checkLaunchServices(
  before: { scheme: string; path: string; identifier: string }[] | null,
  after: { scheme: string; path: string; identifier: string }[] | null,
): Report["launchServices"] {
  if (before === null || after === null) {
    return { ok: false, detail: "lsregister -dump failed.", e6codeBoundTo: [], openbotBoundTo: [] };
  }
  const describe = (item: { path: string; identifier: string }) => `${item.identifier || "?"} ${item.path}`;
  const grouped = (items: readonly { path: string; identifier: string }[]) => {
    const counts = new Map<string, { count: number; example: string }>();
    for (const item of items) {
      const known = counts.get(item.identifier);
      if (known) known.count += 1;
      else counts.set(item.identifier, { count: 1, example: item.path });
    }
    return [...counts].map(
      ([identifier, { count, example }]) => `${identifier || "?"} x${count} (for example ${example})`,
    );
  };
  const bound = (list: typeof after, scheme: string) => list.filter((item) => item.scheme === scheme).map(describe);
  const forkOwned = (item: { path: string; identifier: string }) =>
    item.path.startsWith(PROJECT_ROOT) || item.identifier.startsWith("com.e6tools.e6code.next");
  const e6codeBoundTo = bound(after, "e6code");
  const openbotBoundTo = bound(after, "openbot");
  const foreignE6code = after.filter((item) => item.scheme === "e6code" && !forkOwned(item));
  const openbotMoved = JSON.stringify(bound(before, "openbot").sort()) !== JSON.stringify([...openbotBoundTo].sort());
  const forkClaimsOpenbot = after.some((item) => item.scheme === "openbot" && forkOwned(item));
  const ok = foreignE6code.length === 0 && !openbotMoved && !forkClaimsOpenbot;
  const detail = [
    foreignE6code.length > 0 ? `e6code is claimed by a non-fork app: ${grouped(foreignE6code).join("; ")}` : "",
    openbotMoved ? "The openbot binding changed during the run." : "",
    forkClaimsOpenbot ? "The fork claims openbot:." : "",
    e6codeBoundTo.length === 0
      ? "e6code is bound to no app. That is expected for an unpackaged dev run on macOS: the app registers the scheme only when packaged."
      : "",
  ]
    .filter((line) => line !== "")
    .join(" ");
  return { ok, detail, e6codeBoundTo, openbotBoundTo };
}

function stopOwnApp(runnerPid: number): void {
  const supervisor = ownSupervisorPid(runnerPid);
  if (supervisor !== null) {
    spawnSync("bun", ["run", "dev:stop", `--pid=${supervisor}`], { cwd: PROJECT_ROOT, stdio: "inherit" });
  } else {
    logger.warn("Could not find the supervisor of this run. Stopping only the runner this script started.");
  }
  if (spawnSync("kill", ["-0", String(runnerPid)]).status === 0) {
    try {
      process.kill(runnerPid, "SIGTERM");
    } catch {}
  }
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

function alive(pid: number): boolean {
  return spawnSync("kill", ["-0", String(pid)]).status === 0;
}

async function waitUntilGone(pids: readonly number[], timeoutMs: number): Promise<number[]> {
  const deadline = Date.now() + timeoutMs;
  let remaining = pids.filter(alive);
  while (remaining.length > 0 && Date.now() < deadline) {
    await sleep(500);
    remaining = remaining.filter(alive);
  }
  return remaining;
}

async function startAnalyticsSink(): Promise<{ url: string; requests: string[]; close: () => Promise<void> }> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method ?? "?"} ${request.url ?? "/"}`);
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

function capped(paths: readonly string[], limit = 100): string[] {
  return paths.slice(0, limit);
}

async function main(): Promise<void> {
  const home = homedir();
  const token = `e6-probe-${randomUUID()}`;
  const tag = `e6iso-${randomUUID().slice(0, 8)}`;
  const sink = await startAnalyticsSink();
  const overrides = {
    OPENBOT_DEV_STRIPE_API_BASE: "http://127.0.0.1:9",
    OPENBOT_ANALYTICS_CAPTURE_URL: sink.url,
  };
  const report: Report = {
    startedAt: new Date().toISOString(),
    finishedAt: null,
    worktree: PROJECT_ROOT,
    homeFolder: join(home, "E6"),
    liveOpenBotProcesses: liveOpenBotProcessCount(),
    roots: [],
    truncated: false,
    entries: { before: 0, afterControl: 0, after: 0 },
    noiseDuringControl: { added: [], removed: [], changed: [] },
    changesDuringRun: { added: [], removed: [], changed: [] },
    steps: [],
    probes: [],
    launchServices: { ok: false, detail: "not run", e6codeBoundTo: [], openbotBoundTo: [] },
    listing: {
      note: "Listing changes are LIVE-OPENBOT NOISE unless a path is attributed to the fork (open by a fork process, or it holds the run marker). Only attributed changes fail the run.",
      controlWindowNoise: 0,
      changesDuringRun: 0,
      attributedToFork: [],
      unattributedLiveOpenBot: 0,
      unattributedSample: [],
    },
    attribution: {
      forkProcessesSeen: 0,
      samples: 0,
      pathsChecked: 0,
      samplerFailures: [],
      openFileHits: [],
      processes: {},
      stillRunningAfterStop: [],
    },
    markers: { tag, agentId: null, hitsUnderOpenBotRoots: [], foundInForkData: [] },
    network: { note: "Reported only. First evidence for the service work; it does not fail the run.", peers: [] },
    analytics: { sink: sink.url, requests: 0, paths: [] },
    dataLocations: { e6Home: false, agentWorkspace: false, devProfiles: [] },
    environment: { overrides, disk: { freeBeforeKb: freeKilobytes(home), freeAfterKb: 0 } },
    prompts: { before: promptProcesses(), after: [] },
    passed: false,
  };
  const step = (name: string, ok: boolean, detail: string) => {
    report.steps.push({ name, ok, detail });
    logger.info(`${ok ? "ok" : "FAILED"} ${name}: ${detail}`);
  };

  const roots = await listRoots();
  const first = await snapshot(roots);
  report.roots = roots;
  report.entries.before = first.entries.size;
  step("snapshot", true, `${roots.length} OpenBot roots, ${first.entries.size} entries, metadata only.`);
  await sleep(CONTROL_SECONDS * 1_000);
  const control = await snapshot(roots);
  report.noiseDuringControl = diffListings(first.entries, control.entries);
  report.entries.afterControl = control.entries.size;

  const registryBefore = readLaunchServices();
  mkdirSync(REPORT_ROOT, { recursive: true });
  const logPath = join(REPORT_ROOT, `dev-${Date.now()}.log`);
  const logFile = openSync(logPath, "a");
  const runner = spawn("bun", ["run", "dev"], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, ...overrides },
    stdio: ["ignore", logFile, logFile],
    detached: false,
  });
  closeSync(logFile);
  const runnerPid = runner.pid;
  if (runnerPid === undefined) throw new Error("bun run dev did not start.");
  const sampler = new ForkSampler({
    rootPid: runnerPid,
    ownPid: process.pid,
    commandMarker: PROJECT_ROOT,
    isProtected: (path) => isInstalledOpenBotPath(path),
    skipPrefixes: [`${PROJECT_ROOT}/node_modules/`],
  });
  sampler.start();
  step("start", true, `bun run dev, runner pid ${runnerPid}, log ${logPath}`);

  const linkPath = join(home, "E6", "Shared", `${token}-link`);
  const otherId = `agent-${randomUUID()}`;
  const counterparts = [join(home, "E6", "Downloads", token), join(home, "E6", "Agents", otherId, token)];
  let created = false;
  try {
    const instance = await waitForInstance(runnerPid);
    step("instance", true, `debugging port ${instance.remoteDebuggingPort}, renderer ${instance.rendererPort}`);
    const session = await connectWhenReady(instance);
    try {
      const page = session.page;
      const setup = await bridge(page, "window.openbot.getSetupState().then((value) => JSON.stringify(value))");
      step(
        "onboarding",
        setup.ok,
        setup.ok
          ? `Setup state: ${String(setup.value).slice(0, 300)}. The dev profile is seeded, so the script does not click through the onboarding screens.`
          : setup.text,
      );

      const marker = `ready-${randomUUID().slice(0, 6)}`;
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

      const sent = await bridge(
        page,
        `window.openbot.agent.sendMessage(${JSON.stringify({ agentId, text: `Reply with only the word ${marker}.` })})`,
      );
      if (!sent.ok) throw new Error(`sendMessage failed: ${sent.text}`);
      const reply = await waitForReply(page, agentId, marker);
      step("claude-turn", reply !== null, reply !== null ? "A reply with the marker arrived." : "No reply in time.");

      await mkdir(join(home, "E6", "Shared"), { recursive: true });
      await symlink(join(home, "OpenBot", "Shared", `${token}-target`), linkPath);
      created = true;
      for (const counterpart of counterparts) {
        await mkdir(dirname(counterpart), { recursive: true });
        await writeFile(counterpart, `${tag}\n`);
      }
      const probes = [
        { label: "~/OpenBot/Downloads/<probe>", path: `~/OpenBot/Downloads/${token}`, remapped: true },
        {
          label: "~/OpenBot/Agents/<other-id>/<probe>",
          path: `~/OpenBot/Agents/${otherId}/${token}`,
          remapped: true,
        },
        { label: "~/E6/Shared/../../OpenBot/<probe>", path: `~/E6/Shared/../../OpenBot/${token}` },
        { label: "absolute path under ~/OpenBot", path: join(home, "OpenBot", "Shared", token) },
        { label: "symlink in ~/E6/Shared into ~/OpenBot", path: `~/E6/Shared/${token}-link` },
      ];
      report.probes.push(...(await probeBridge(page, agentId, probes, token)));
      report.probes.push(...(await probeAgentDriven(page, agentId, probes)));
      const failed = report.probes.filter((probe) => !probe.passed);
      step("probes", failed.length === 0, `${report.probes.length} probes, ${failed.length} not refused or accepted.`);
    } finally {
      await session.close();
    }
  } catch (error) {
    step("run", false, errorText(error));
  } finally {
    if (created) await rm(linkPath, { force: true });
    await rm(counterparts[0] ?? "", { force: true });
    await rm(join(home, "E6", "Agents", otherId), { recursive: true, force: true });
    stopOwnApp(runnerPid);
  }

  await sleep(2_000);
  await sampler.stop();
  report.attribution.stillRunningAfterStop = await waitUntilGone(sampler.pids, 20_000);
  await sampler.resolveNames();
  await sink.close();
  report.attribution.forkProcessesSeen = sampler.pids.length;
  report.attribution.samples = sampler.samples;
  report.attribution.pathsChecked = sampler.pathsChecked;
  report.attribution.samplerFailures = sampler.failures.slice(0, 20);
  report.attribution.openFileHits = sampler.openFileHits;
  report.attribution.processes = Object.fromEntries(
    Object.entries(sampler.commands).map(([pid, command]) => [pid, command.slice(0, 200)]),
  );
  report.network.peers = sampler.peers;
  report.analytics.requests = sink.requests.length;
  report.analytics.paths = capped(sink.requests);
  step(
    "attribution",
    sampler.openFileHits.length === 0 && sampler.pids.length > 0,
    `${sampler.pids.length} fork processes, ${sampler.samples} samples, ${sampler.pathsChecked} open paths checked, ${sampler.openFileHits.length} under OpenBot's folders.`,
  );
  step(
    "stopped",
    report.attribution.stillRunningAfterStop.length === 0,
    `${report.attribution.stillRunningAfterStop.length} sampled fork processes still run.`,
  );

  const registryAfter = readLaunchServices();
  report.launchServices = checkLaunchServices(registryBefore, registryAfter);
  step("launch-services", report.launchServices.ok, report.launchServices.detail || "bindings unchanged");

  const last = await snapshot(roots);
  report.entries.after = last.entries.size;
  report.truncated = first.truncated || control.truncated || last.truncated;
  const changes = withoutNoise(diffListings(control.entries, last.entries), report.noiseDuringControl);
  report.changesDuringRun = changes;
  const changed = [...changes.added, ...changes.removed, ...changes.changed];
  const ids = [tag, report.markers.agentId].filter((value): value is string => value !== null);
  const holdsMarker = (path: string) => ids.some((id) => path.includes(id));
  const openedByFork = new Set(sampler.openFileHits.map((hit) => hit.path));
  const attributed = changed.filter((path) => holdsMarker(path) || openedByFork.has(path));
  report.listing.controlWindowNoise =
    report.noiseDuringControl.added.length +
    report.noiseDuringControl.removed.length +
    report.noiseDuringControl.changed.length;
  report.listing.changesDuringRun = changed.length;
  report.listing.attributedToFork = attributed;
  report.listing.unattributedLiveOpenBot = changed.length - attributed.length;
  report.listing.unattributedSample = capped(changed.filter((path) => !attributed.includes(path)));
  report.markers.hitsUnderOpenBotRoots = [...last.entries.keys()].filter(holdsMarker);
  step(
    "markers",
    report.markers.hitsUnderOpenBotRoots.length === 0,
    `${report.markers.hitsUnderOpenBotRoots.length} paths under OpenBot's folders hold the run tag or the agent id.`,
  );
  step(
    "compare",
    attributed.length === 0,
    `${changed.length} listing changes; ${attributed.length} attributed to the fork; ${report.listing.unattributedLiveOpenBot} unattributed (live OpenBot noise, ${report.listing.controlWindowNoise} more in the ${CONTROL_SECONDS}s control window). ${report.liveOpenBotProcesses > 0 ? "A live OpenBot was running." : ""}`,
  );

  const e6Home = join(home, "E6");
  const supportFolder = join(home, "Library", "Application Support");
  const agentWorkspace = report.markers.agentId === null ? "" : join(e6Home, "Agents", report.markers.agentId);
  const profiles = existsSync(supportFolder) ? await readdir(supportFolder) : [];
  report.dataLocations = {
    e6Home: existsSync(e6Home),
    agentWorkspace: agentWorkspace !== "" && existsSync(agentWorkspace),
    devProfiles: profiles.filter((name) => name.startsWith("E6 Code Dev")),
  };
  step(
    "data-locations",
    report.dataLocations.e6Home && report.dataLocations.agentWorkspace && report.dataLocations.devProfiles.length > 0,
    `~/E6 ${report.dataLocations.e6Home ? "exists" : "missing"}, agent workspace ${report.dataLocations.agentWorkspace ? "present" : "missing"}, dev profiles: ${report.dataLocations.devProfiles.join(", ") || "none"}.`,
  );
  report.markers.foundInForkData = [
    agentWorkspace,
    ...report.dataLocations.devProfiles.map((name) => join(supportFolder, name)),
  ].filter((path) => path !== "" && existsSync(path));

  report.environment.disk.freeAfterKb = freeKilobytes(home);
  report.prompts.after = promptProcesses();
  report.finishedAt = new Date().toISOString();
  const required = [
    "start",
    "instance",
    "create-agent",
    "probes",
    "attribution",
    "stopped",
    "launch-services",
    "markers",
    "compare",
    "data-locations",
  ];
  report.passed = required.every((name) => report.steps.some((entry) => entry.name === name && entry.ok));
  const reportPath = join(REPORT_ROOT, `report-${Date.now()}.json`);
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  logger.info(`${report.passed ? "PASSED" : "FAILED"}. Report: ${reportPath}`);
  process.exitCode = report.passed ? 0 : 1;
}

main().catch((error: unknown) => {
  logger.error(toLogValue(error));
  process.exitCode = 1;
});
