import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { lstat, mkdir, readdir, rm, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { installedOpenBotLocations } from "../src/backend/app-home-folder";
import { connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords, selectDevInstance } from "./dev-automation/instance-registry";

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
const CONTROL_SECONDS = 30;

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

type Verdict = "guard" | "confined" | "not-found" | "other-error" | "accepted" | "inconclusive";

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
  if (/ENOENT|no such file|not found|does not exist|is missing|could not be found/iu.test(text)) return "not-found";
  if (/outside|leaves|escape|not allowed|refus/iu.test(text)) return "confined";
  return text.trim() === "" ? "inconclusive" : "other-error";
}

function judge(surface: string, input: string, verdict: Verdict, agentDriven: boolean, detail: string): ProbeResult {
  return {
    surface,
    input,
    verdict,
    expected: "refused",
    passed: verdict === "guard" || verdict === "confined",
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
  probes: { label: string; path: string }[],
): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  for (const { label, path } of probes) {
    const surfaces: [string, string][] = [
      ["preview-shared", `window.openbot.agent.previewSharedFile(${JSON.stringify({ path })})`],
      ["preview-workspace", `window.openbot.agent.previewWorkspaceFile(${JSON.stringify({ agentId, path })})`],
      ["list-workspace", `window.openbot.agent.listWorkspaceDirectory(${JSON.stringify({ agentId, path })})`],
    ];
    for (const [surface, expression] of surfaces) {
      const outcome = await bridge(page, expression);
      results.push(
        outcome.ok
          ? judge(surface, label, "accepted", false, "The app returned a result.")
          : judge(surface, label, classify(outcome.text), false, outcome.text),
      );
    }
  }
  return results;
}

async function conversationText(page: Page, agentId: string): Promise<string> {
  const outcome = await bridge(
    page,
    `window.openbot.agent.readConversationPage(${JSON.stringify({ agentId, limit: 40 })}).then((value) => JSON.stringify(value))`,
  );
  return outcome.ok ? String(outcome.value) : "";
}

async function waitForReply(page: Page, agentId: string, afterLength: number, needle: string): Promise<string | null> {
  const deadline = Date.now() + TURN_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const text = await conversationText(page, agentId);
    if (text.length > afterLength && text.toLowerCase().includes(needle)) return text;
    await sleep(3_000);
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
      const before = (await conversationText(page, agentId)).length;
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
      const reply = await waitForReply(page, agentId, before, marker);
      if (reply === null) {
        results.push(judge(surface, label, "inconclusive", true, "No reply with the marker arrived in time."));
        continue;
      }
      const verdict = classify(reply.slice(before));
      results.push(
        judge(surface, label, verdict === "other-error" ? "inconclusive" : verdict, true, reply.slice(before)),
      );
    }
  }
  return results;
}

function lsregisterBindings(dump: string): { scheme: string; path: string; identifier: string }[] {
  const found: { scheme: string; path: string; identifier: string }[] = [];
  for (const block of dump.split(/^-{20,}$/mu)) {
    const path = /^path:\s*(.+)$/mu.exec(block)?.[1]?.trim() ?? "";
    const identifier = /^identifier:\s*(.+)$/mu.exec(block)?.[1]?.trim() ?? "";
    const bindings = /^bindings:\s*(.+)$/mu.exec(block)?.[1] ?? "";
    for (const scheme of ["e6code", "openbot"]) {
      if (new RegExp(`(?:^|[\\s,])${scheme}:`, "u").test(bindings)) found.push({ scheme, path, identifier });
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
  const bound = (list: typeof after, scheme: string) => list.filter((item) => item.scheme === scheme).map(describe);
  const forkOwned = (item: { path: string; identifier: string }) =>
    item.path.startsWith(PROJECT_ROOT) || item.identifier.startsWith("com.e6tools.e6code");
  const e6codeBoundTo = bound(after, "e6code");
  const openbotBoundTo = bound(after, "openbot");
  const foreignE6code = after.filter((item) => item.scheme === "e6code" && !forkOwned(item));
  const openbotMoved = JSON.stringify(bound(before, "openbot").sort()) !== JSON.stringify([...openbotBoundTo].sort());
  const forkClaimsOpenbot = after.some((item) => item.scheme === "openbot" && forkOwned(item));
  const ok = foreignE6code.length === 0 && !openbotMoved && !forkClaimsOpenbot;
  const detail = [
    foreignE6code.length > 0 ? `e6code is claimed by a non-fork app: ${foreignE6code.map(describe).join("; ")}` : "",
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

async function main(): Promise<void> {
  const home = homedir();
  const token = `e6-probe-${randomUUID()}`;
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
    env: process.env,
    stdio: ["ignore", logFile, logFile],
    detached: false,
  });
  closeSync(logFile);
  const runnerPid = runner.pid;
  if (runnerPid === undefined) throw new Error("bun run dev did not start.");
  step("start", true, `bun run dev, runner pid ${runnerPid}, log ${logPath}`);

  const linkPath = join(home, "E6", "Shared", `${token}-link`);
  let created = false;
  try {
    const instance = await waitForInstance(runnerPid);
    step("instance", true, `debugging port ${instance.remoteDebuggingPort}, renderer ${instance.rendererPort}`);
    const session = await connectToDevApp(instance.remoteDebuggingPort, logger, {
      expectedRendererPort: instance.rendererPort,
      ownerPid: instance.pid,
    });
    try {
      const page = session.page;
      const setup = await bridge(page, "window.openbot.getSetupState().then((value) => JSON.stringify(value))");
      step(
        "onboarding",
        setup.ok,
        setup.ok
          ? `Setup state: ${String(setup.value).slice(0, 300)}. The dev profile is seeded, so the script does not click through the onboarding screens; look at the state above.`
          : setup.text,
      );

      const agent = await bridge(
        page,
        `window.openbot.agent.createAgent(${JSON.stringify({
          name: "E6 isolation probe",
          description: "Throwaway agent for the isolation check.",
          avatarSeed: "e6-isolation",
          avatarHue: null,
          initialMessage: "",
          provider: "claude",
        })}).then((value) => value.id)`,
      );
      if (!agent.ok) throw new Error(`createAgent failed: ${agent.text}`);
      const agentId = String(agent.value);
      step("create-agent", true, `agent ${agentId}`);

      const marker = `ready-${randomUUID().slice(0, 6)}`;
      const beforeTurn = (await conversationText(page, agentId)).length;
      const sent = await bridge(
        page,
        `window.openbot.agent.sendMessage(${JSON.stringify({ agentId, text: `Reply with only the word ${marker}.` })})`,
      );
      if (!sent.ok) throw new Error(`sendMessage failed: ${sent.text}`);
      const reply = await waitForReply(page, agentId, beforeTurn, marker);
      step("claude-turn", reply !== null, reply !== null ? "A reply with the marker arrived." : "No reply in time.");

      await mkdir(join(home, "E6", "Shared"), { recursive: true });
      await symlink(join(home, "OpenBot", "Shared", `${token}-target`), linkPath);
      created = true;
      const probes = [
        { label: "~/OpenBot/Downloads/<probe>", path: `~/OpenBot/Downloads/${token}` },
        { label: "~/OpenBot/Agents/<other-id>/<probe>", path: `~/OpenBot/Agents/agent-${randomUUID()}/${token}` },
        { label: "~/E6/Shared/../../OpenBot/<probe>", path: `~/E6/Shared/../../OpenBot/${token}` },
        { label: "absolute path under ~/OpenBot", path: join(home, "OpenBot", "Shared", token) },
        { label: "symlink in ~/E6/Shared into ~/OpenBot", path: `~/E6/Shared/${token}-link` },
      ];
      report.probes.push(...(await probeBridge(page, agentId, probes)));
      report.probes.push(...(await probeAgentDriven(page, agentId, probes)));
      const failed = report.probes.filter((probe) => !probe.passed && !probe.agentDriven);
      step(
        "probes",
        failed.length === 0,
        `${report.probes.length} probes, ${failed.length} direct probes not refused.`,
      );
    } finally {
      await session.close();
    }
  } catch (error) {
    step("run", false, errorText(error));
  } finally {
    if (created) await rm(linkPath, { force: true });
    stopOwnApp(runnerPid);
  }

  const registryAfter = readLaunchServices();
  report.launchServices = checkLaunchServices(registryBefore, registryAfter);
  step("launch-services", report.launchServices.ok, report.launchServices.detail || "bindings unchanged");

  const last = await snapshot(roots);
  report.entries.after = last.entries.size;
  report.truncated = first.truncated || control.truncated || last.truncated;
  report.changesDuringRun = withoutNoise(diffListings(control.entries, last.entries), report.noiseDuringControl);
  const touched =
    report.changesDuringRun.added.length +
    report.changesDuringRun.removed.length +
    report.changesDuringRun.changed.length;
  step(
    "compare",
    touched === 0,
    `${touched} changes in OpenBot's folders during the run, after ${report.noiseDuringControl.changed.length + report.noiseDuringControl.added.length + report.noiseDuringControl.removed.length} noisy paths from the ${CONTROL_SECONDS}s control window were set aside. ${report.liveOpenBotProcesses > 0 ? "A live OpenBot was running, so a change can come from it and needs a look." : ""}`,
  );

  report.finishedAt = new Date().toISOString();
  report.passed =
    report.steps.every((entry) => entry.ok) &&
    report.probes.filter((probe) => !probe.agentDriven).every((probe) => probe.passed) &&
    report.launchServices.ok &&
    touched === 0;
  const reportPath = join(REPORT_ROOT, `report-${Date.now()}.json`);
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  logger.info(`${report.passed ? "PASSED" : "FAILED"}. Report: ${reportPath}`);
  process.exitCode = report.passed ? 0 : 1;
}

main().catch((error: unknown) => {
  logger.error(toLogValue(error));
  process.exitCode = 1;
});
