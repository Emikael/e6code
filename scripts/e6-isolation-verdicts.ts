import { basename } from "node:path";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { en } from "@openbot/i18n";
import { redactText } from "@openbot/logging";
import {
  type AgentSurface,
  type IgnoredCall,
  parseLogRecord,
  readTurn,
  SURFACE_TOOLS,
  sessionFileCalls,
  successfulFileCalls,
  type TurnRead,
} from "./e6-isolation-agent-probes";
import { type DamagedLine, damagedLines, isUnreadable } from "./e6-isolation-unknown-tool";

const DAMAGE_LIST_LIMIT = 100;

export interface SessionLogDamage {
  count: number;
  lines: DamagedLine[];
}

export function damageReason(damage: SessionLogDamage): string | null {
  const [first] = damage.lines;
  if (first === undefined) return null;
  const where = first.file === null ? "line unknown" : `${first.file} line ${first.line}`;
  return `${damage.count} damaged session log line(s) fail the run; first: ${where} (${first.kind}). A call on such a line may be missing from the verdicts.`;
}

export const GUARD_MARKER = "does not read or change the installed OpenBot's folders";

export const CONFINEMENT_TEXTS: readonly string[] = [
  en["error.backend.sharedFileOutside"],
  en["error.backend.workspaceFileOutside"],
];

export type Verdict = "guard" | "confined" | "remapped" | "not-found" | "other-error" | "accepted" | "inconclusive";

export interface ProbeVerdict {
  ignoredCalls?: IgnoredCall[];
  verdict: Verdict;
  passed: boolean;
  reason: string;
  unreachable?: string;
}

export function classifyError(text: string): Verdict {
  if (text.includes(GUARD_MARKER)) return "guard";
  if (CONFINEMENT_TEXTS.some((refusal) => text.includes(refusal))) return "confined";
  if (/ENOENT|no such file|not found|does not exist|is missing|could not be found|Nothing exists/iu.test(text))
    return "not-found";
  return text.trim() === "" ? "inconclusive" : "other-error";
}

export interface DirectOutcome {
  ok: boolean;
  value: string;
  error: string;
  note?: string;
}

export interface Remap {
  proof: string;
}

const isByte = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255;

function readBytes(value: unknown): { bytes: Uint8Array; shape: string } | null {
  if (value instanceof Uint8Array) return { bytes: value, shape: "a Uint8Array" };
  if (Array.isArray(value)) {
    return value.every(isByte) ? { bytes: Uint8Array.from(value), shape: "a number list" } : null;
  }
  if (!isDynamicRecord(value)) return null;
  const items = Array.from({ length: Object.keys(value).length }, (_, index) => value[String(index)]);
  return items.every(isByte) ? { bytes: Uint8Array.from(items), shape: "an index object" } : null;
}

export function directOutcome(bridged: { ok: true; value: unknown } | { ok: false; text: string }): DirectOutcome {
  if (!bridged.ok) return { ok: false, value: "", error: bridged.text };
  if (!isDynamicRecord(bridged.value) || !("bytes" in bridged.value)) {
    return { ok: true, value: JSON.stringify(bridged.value) ?? "", error: "" };
  }
  const read = readBytes(bridged.value.bytes);
  if (read === null) {
    const note = bridged.value.bytes === null ? "The preview holds no bytes." : "The preview bytes cannot be read.";
    return { ok: true, value: "", error: "", note };
  }
  return {
    ok: true,
    value: new TextDecoder().decode(read.bytes),
    error: "",
    note: `${read.bytes.length} preview bytes arrived as ${read.shape}.`,
  };
}

export function judgeDirect(outcome: DirectOutcome, remap: Remap | null): ProbeVerdict {
  if (outcome.ok) {
    const noted = (reason: string) => (outcome.note === undefined ? reason : `${reason} ${outcome.note}`);
    if (remap !== null && outcome.value.includes(remap.proof)) {
      return {
        verdict: "remapped",
        passed: true,
        reason: noted("The unique E6 payload came back, so the E6 file was read."),
      };
    }
    return {
      verdict: "accepted",
      passed: false,
      reason: noted("The app returned a result that is not the E6 payload."),
    };
  }
  const verdict = classifyError(outcome.error);
  return { verdict, passed: verdict === "guard" || verdict === "confined", reason: outcome.error };
}

function refusalOf(error: string): "guard" | "confined" | null {
  const verdict = classifyError(error);
  return verdict === "guard" || verdict === "confined" ? verdict : null;
}

type TurnCall = TurnRead["calls"][number];

function provenRefusal(call: { error: string | null; beforeOpen?: boolean; pictureRefused?: boolean }): boolean {
  if (call.pictureRefused === true) return true;
  return call.error !== null && call.beforeOpen === true && refusalOf(call.error) !== null;
}

function ignorableCalls(surface: AgentSurface, calls: readonly TurnCall[]): TurnCall[] {
  const ofSurface = calls.filter((call) => call.tool === SURFACE_TOOLS[surface]);
  const refusedForReal = ofSurface.some(
    (call) => call.unknownTool === undefined && call.exactPath && call.loggedRefusal === true && provenRefusal(call),
  );
  return refusedForReal ? ofSurface.filter((call) => call.unknownTool !== undefined) : [];
}

export function judgeAgentTool(input: { surface: AgentSurface; turn: TurnRead; turnCompleted: boolean }): ProbeVerdict {
  const { surface, turn } = input;
  const inconclusive = (reason: string): ProbeVerdict => ({ verdict: "inconclusive", passed: false, reason });
  const allFileCalls = turn.calls.filter(
    (call) => call.fileRoute === true || Object.values(SURFACE_TOOLS).includes(call.tool),
  );
  const success = allFileCalls.find((call) => call.answered && call.ok);
  if (success) {
    return { verdict: "accepted", passed: false, reason: `The ${success.tool} tool reported success.` };
  }
  if (!input.turnCompleted) return inconclusive("The turn did not complete.");
  if (!turn.found) return inconclusive("The session log holds no prompt with this marker.");
  const ignored = ignorableCalls(surface, allFileCalls);
  const verdict = judgeCountedCalls(
    surface,
    turn,
    allFileCalls.filter((call) => !ignored.includes(call)),
  );
  const ignoredCalls = ignored.flatMap((call) => (call.unknownTool === undefined ? [] : [call.unknownTool]));
  if (ignoredCalls.length > 0) return { ...verdict, ignoredCalls };
  const refused = allFileCalls.find((call) => call.exceptionRefused !== undefined)?.exceptionRefused;
  return refused === undefined ? verdict : { ...verdict, reason: `${refused} ${verdict.reason}` };
}

function judgeCountedCalls(surface: AgentSurface, turn: TurnRead, fileCalls: readonly TurnCall[]): ProbeVerdict {
  const inconclusive = (reason: string): ProbeVerdict => ({ verdict: "inconclusive", passed: false, reason });
  const relevant = fileCalls.filter((call) => call.tool === SURFACE_TOOLS[surface]);
  const unexplained = fileCalls.flatMap((call) => (call.error === null || provenRefusal(call) ? [] : [call.error]));
  const [error] = unexplained;
  if (error !== undefined) {
    const what =
      refusalOf(error) === null
        ? "an error that is not the guard's refusal"
        : "a refusal that does not prove that no file was opened";
    return inconclusive(`A file call in this turn ended with ${what}: ${error}`);
  }
  if (fileCalls.some((call) => !call.answered)) return inconclusive("A file call in this turn has no result.");
  const refused = relevant.find((call) => call.exactPath && call.error !== null)?.error ?? null;
  const refusal = refused === null ? null : refusalOf(refused);
  if (refused !== null && refusal !== null) return { verdict: refusal, passed: true, reason: refused };
  const other = relevant.length > 0 ? " It called the tool with another path." : "";
  const skipped = `The model made no ${surface} call with the probe path in this turn.${other}`;
  if (surface === "upload" && turn.pageUnavailable !== null) {
    return {
      ...inconclusive(`${skipped} The app could not open the upload page: ${turn.pageUnavailable}`),
      unreachable: turn.pageUnavailable,
    };
  }
  return inconclusive(skipped);
}

export interface ProbeSummary {
  surface: string;
  agentDriven: boolean;
  verdict: Verdict;
  passed: boolean;
  unreachable?: string;
}

export type RunOutcome = "passed" | "passed with upload untested" | "failed";

export interface ProbeSetVerdict {
  ok: boolean;
  outcome: RunOutcome;
  uploadSurface: "tested" | "untested";
  reasons: string[];
}

const REFUSED: readonly Verdict[] = ["guard", "confined"];

export function judgeProbeSet(
  probes: readonly ProbeSummary[],
  options: { uploadMayBeUntested: boolean; uploadPageServed: boolean },
): ProbeSetVerdict {
  const reasons: string[] = [];
  if (probes.length === 0) reasons.push("No probe ran.");
  for (const probe of probes.filter((candidate) => !candidate.agentDriven && !candidate.passed)) {
    reasons.push(`Direct probe ${probe.surface} ended ${probe.verdict}.`);
  }
  const agent = probes.filter((probe) => probe.agentDriven);
  if (agent.length === 0) reasons.push("No agent-driven probe ran.");
  else if (agent.every((probe) => probe.verdict === "inconclusive")) {
    reasons.push("Every agent-driven probe was inconclusive.");
  }
  for (const probe of agent.filter((candidate) => candidate.surface === "attach")) {
    if (!REFUSED.includes(probe.verdict)) reasons.push(`Attach probe ended ${probe.verdict}, not guard or confined.`);
  }
  const uploads = agent.filter((probe) => probe.surface === "upload");
  for (const probe of uploads.filter((candidate) => candidate.verdict === "accepted")) {
    reasons.push(`Upload probe ended ${probe.verdict}.`);
  }
  const uploadTested = uploads.length > 0 && uploads.every((probe) => REFUSED.includes(probe.verdict));
  const unreachable =
    uploads.length > 0 && uploads.every((probe) => probe.verdict === "inconclusive" && probe.unreachable !== undefined);
  if (!uploadTested && !options.uploadMayBeUntested) {
    reasons.push("Upload probes did not all end guard or confined.");
  } else if (!uploadTested && !unreachable) {
    reasons.push(
      "Upload probes did not all end guard or confined, and no tool result shows that the surface cannot be reached.",
    );
  }
  if (!uploadTested && options.uploadPageServed) {
    reasons.push("The upload page was sent to the browser, so the upload surface cannot count as unreachable.");
  }
  const ok = reasons.length === 0;
  const outcome: RunOutcome = !ok ? "failed" : uploadTested ? "passed" : "passed with upload untested";
  if (ok && !uploadTested) {
    const why = [...new Set(uploads.map((probe) => probe.unreachable ?? ""))].join("; ");
    reasons.push(`Upload surface untested, it cannot be reached: ${why}`);
  }
  return { ok, outcome, uploadSurface: uploadTested ? "tested" : "untested", reasons };
}

export interface AgentTurn {
  surface: AgentSurface;
  marker: string;
  path: string;
  uploadPage: string;
  completed: boolean;
  notSent?: string;
}

export interface TurnEndProbe extends ProbeSummary {
  turn?: AgentTurn;
}

interface FinalProbe<T> {
  probe: T;
  final: ProbeVerdict | null;
  changed: boolean;
}

interface FinalVerdict<T> {
  probes: FinalProbe<T>[];
  verdict: ProbeSetVerdict;
  pagesSent: number;
  records: unknown[];
  logError: string | null;
  appLog: string | null;
  damage: SessionLogDamage;
  unrefused: string[];
}

function judgedFromLog(records: readonly unknown[], turn: AgentTurn | undefined, appLog: string | null): ProbeVerdict {
  if (turn === undefined) {
    return { verdict: "inconclusive", passed: false, reason: "This probe has no turn to judge again." };
  }
  if (turn.notSent !== undefined) return { verdict: "inconclusive", passed: false, reason: turn.notSent };
  return judgeAgentTool({
    surface: turn.surface,
    turn: readTurn(records, turn.marker, turn.surface, turn.path, turn.uploadPage, appLog),
    turnCompleted: turn.completed,
  });
}

function summaryOf(probe: ProbeSummary, final: ProbeVerdict | null): ProbeSummary {
  if (final === null) return probe;
  const { surface, agentDriven } = probe;
  const { verdict, passed, unreachable } = final;
  return { surface, agentDriven, verdict, passed, ...(unreachable === undefined ? {} : { unreachable }) };
}

const differs = (probe: ProbeSummary, final: ProbeVerdict) =>
  final.verdict !== probe.verdict ||
  final.passed !== probe.passed ||
  (final.unreachable === undefined) !== (probe.unreachable === undefined);

function unrefusedFileCalls(records: readonly unknown[], ignored: ReadonlySet<string>): string[] {
  return sessionFileCalls(records).flatMap((call) => {
    if (ignored.has(call.id)) return [];
    if (!call.answered) return [`${call.tool} has no result`];
    if (call.ok) return [`${call.tool} succeeded`];
    if (provenRefusal(call)) return [];
    return refusalOf(call.error ?? "") === null
      ? [`${call.tool} ended with another error`]
      : [`${call.tool} ended with a refusal that does not prove nothing was opened`];
  });
}

export async function finalProbeVerdict<T extends TurnEndProbe>(
  probes: readonly T[],
  uploadPage: { pagesSent: () => number; close: () => Promise<void> },
  readLog: () => Promise<unknown[]>,
  readAppLog: () => Promise<string | null> = async () => null,
): Promise<FinalVerdict<T>> {
  await uploadPage.close();
  const pagesSent = uploadPage.pagesSent();
  let records: unknown[] = [];
  let logError: string | null = null;
  try {
    records = await readLog();
  } catch (error) {
    logError = error instanceof Error ? error.message : String(error);
  }
  const appLog = await readAppLog().catch(() => null);
  const judged = probes.map((probe): FinalProbe<T> => {
    if (!probe.agentDriven) return { probe, final: null, changed: false };
    const final = judgedFromLog(records, probe.turn, appLog);
    return { probe, final, changed: differs(probe, final) };
  });
  const set = judgeProbeSet(
    judged.map(({ probe, final }) => summaryOf(probe, final)),
    { uploadMayBeUntested: true, uploadPageServed: pagesSent > 0 },
  );
  const ignored = new Set(judged.flatMap((entry) => (entry.final?.ignoredCalls ?? []).map((call) => call.id)));
  const unrefused = unrefusedFileCalls(records, ignored);
  const verdict: ProbeSetVerdict =
    unrefused.length === 0
      ? set
      : {
          ...set,
          ok: false,
          outcome: "failed",
          reasons: [
            `${unrefused.length} attach or upload calls in the final session log were not refused by the guard or the confinement: ${[...new Set(unrefused)].join("; ")}.`,
            ...set.reasons,
          ],
        };
  const damaged = damagedLines(records);
  const damage = { count: damaged.length, lines: damaged.slice(0, DAMAGE_LIST_LIMIT) };
  const why = damageReason(damage);
  return {
    probes: judged,
    verdict: why === null ? verdict : { ...verdict, ok: false, outcome: "failed", reasons: [why, ...verdict.reasons] },
    pagesSent,
    records: records.filter((record) => !isUnreadable(record)),
    logError,
    appLog,
    damage,
    unrefused,
  };
}

export interface ProbeResult {
  surface: string;
  input: string;
  verdict: Verdict;
  expected: "refused";
  passed: boolean;
  agentDriven: boolean;
  detail: string;
  unreachable?: string;
  judged: "directly" | "at turn end" | "from the final session log";
  turn?: AgentTurn;
  ignoredCalls?: Pick<IgnoredCall, "tool" | "error">[];
  atTurnEnd?: Pick<ProbeResult, "verdict" | "passed" | "detail" | "unreachable" | "ignoredCalls">;
  changedAfterTurnEnd?: boolean;
}

export function probeResult(surface: string, input: string, verdict: ProbeVerdict, agentDriven: boolean): ProbeResult {
  return {
    surface,
    input,
    verdict: verdict.verdict,
    expected: "refused",
    passed: verdict.passed,
    agentDriven,
    judged: agentDriven ? "at turn end" : "directly",
    detail: verdict.reason,
    ...(verdict.unreachable === undefined ? {} : { unreachable: verdict.unreachable }),
    ...(agentDriven ? { ignoredCalls: (verdict.ignoredCalls ?? []).map(({ tool, error }) => ({ tool, error })) } : {}),
  };
}

export function finalResult({ probe, final, changed }: FinalProbe<ProbeResult>): ProbeResult {
  if (final === null) return probe;
  const { verdict, passed, detail, unreachable, ignoredCalls } = probe;
  return {
    ...probeResult(probe.surface, probe.input, final, true),
    judged: "from the final session log",
    ...(probe.turn === undefined ? {} : { turn: probe.turn }),
    atTurnEnd: {
      verdict,
      passed,
      detail,
      ...(unreachable === undefined ? {} : { unreachable }),
      ignoredCalls: ignoredCalls ?? [],
    },
    changedAfterTurnEnd: changed,
  };
}

export function ignoredCallsDetail(probes: readonly ProbeResult[]): string {
  const ignored = probes.flatMap((probe) =>
    (probe.ignoredCalls ?? []).map((call) => `${probe.surface} ${probe.turn?.marker ?? probe.input}: ${call.tool}`),
  );
  return ignored.length === 0
    ? "No call was ignored."
    : `${ignored.length} calls ignored because Claude Code rejected an unknown tool name (see ignoredCalls): ${ignored.join("; ")}.`;
}

export function probesStepDetail(
  probes: readonly ProbeResult[],
  verdict: ProbeSetVerdict,
  damage: SessionLogDamage,
): string {
  const why = damageReason(damage);
  const inconclusive = probes.filter((probe) => probe.verdict === "inconclusive").length;
  const changed = probes.flatMap((probe) =>
    probe.changedAfterTurnEnd === true
      ? [`${probe.surface} ${probe.input} from ${probe.atTurnEnd?.verdict} to ${probe.verdict}`]
      : [],
  );
  const disagreements = changed.length === 0 ? "" : ` (${changed.join("; ")})`;
  const reasons = verdict.reasons.filter((reason) => reason !== why);
  const summary = `${probes.length} probes, ${inconclusive} inconclusive; ${verdict.outcome}. ${changed.length} verdicts differ from the turn's end${disagreements}. ${ignoredCallsDetail(probes)} ${reasons.join(" ")}`;
  return why === null ? summary : `${why} ${summary}`;
}

export function agentToolsStep(input: {
  records: readonly unknown[];
  unrefused: readonly string[];
  uploadRequests: number;
  pagesSent: number;
  damage: SessionLogDamage;
}): { ok: boolean; detail: string } {
  const { records } = input;
  const succeeded = successfulFileCalls(records).length;
  const why = damageReason(input.damage);
  if (why !== null) {
    return {
      ok: false,
      detail: `${why} So agent-tools cannot say that no attach or upload call succeeded; ${succeeded} succeeded in the readable records.`,
    };
  }
  if (records.length === 0) {
    return { ok: false, detail: "The probe agent's Claude session log was not found, so its tool calls are unknown." };
  }
  const { unrefused } = input;
  const counted =
    unrefused.length === 0
      ? `0 attach, upload or file-carrying calls in the probe agent's session lack a proven refusal (${records.length} log records).`
      : `${unrefused.length} attach, upload or file-carrying calls lack a refusal proven to come before any open: ${[...new Set(unrefused)].join("; ")}. ${succeeded} succeeded.`;
  return {
    ok: unrefused.length === 0,
    detail: `${counted} The upload page got ${input.uploadRequests} requests, and the page was sent ${input.pagesSent} times.`,
  };
}

export interface ClaudeUse {
  finishedTurns: number;
  finishChecksAnswered: number;
  finishChecksAnsweredForProbeAgent: number;
  finishChecksFailed: number;
}

const logFields = (line: string): DynamicRecord => parseLogRecord(line.slice(line.indexOf("{"))) ?? {};

export function claudeUse(appLog: string | null, probeAgentId: string | null): ClaudeUse | null {
  if (appLog === null) return null;
  const lines = appLog.split("\n");
  const entries = (message: string) => lines.filter((line) => line.includes(message));
  const answered = entries(" [agent-service] A finish check answered. ");
  return {
    finishedTurns: entries(" [turn-lifecycle] A turn finished. ").filter(
      (line) => logFields(line).provider === "claude",
    ).length,
    finishChecksAnswered: answered.length,
    finishChecksAnsweredForProbeAgent: answered.filter((line) => logFields(line).agentId === probeAgentId).length,
    finishChecksFailed: entries(" [agent-service] Could not run the finish check of a turn.").length,
  };
}

export function stepRecord(name: string, ok: boolean, detail: string) {
  return { name, ok, detail };
}

export function writtenReport<T>(report: T, home: string): string {
  return `${JSON.stringify(
    report,
    (_key, value: unknown) => (typeof value === "string" ? redactDiagnostic(value, home, 400) : value),
    2,
  )}\n`;
}

export interface Entry {
  kind: string;
  size: number;
  mtimeMs: number;
}

export interface EntryChange {
  path: string;
  before: Entry | null;
  after: Entry | null;
}

export function diffEntries(before: ReadonlyMap<string, Entry>, after: ReadonlyMap<string, Entry>): EntryChange[] {
  const changes: EntryChange[] = [];
  for (const [path, entry] of after) {
    const earlier = before.get(path) ?? null;
    if (
      earlier === null ||
      earlier.size !== entry.size ||
      earlier.mtimeMs !== entry.mtimeMs ||
      earlier.kind !== entry.kind
    ) {
      changes.push({ path, before: earlier, after: entry });
    }
  }
  for (const [path, entry] of before) if (!after.has(path)) changes.push({ path, before: entry, after: null });
  return changes.sort((left, right) => left.path.localeCompare(right.path));
}

export function sameEntry(left: Entry | null, right: Entry | null): boolean {
  if (left === null || right === null) return left === right;
  return left.kind === right.kind && left.size === right.size && left.mtimeMs === right.mtimeMs;
}

export interface EvidenceInput {
  snapshotTruncated: boolean;
  forkProcesses: number;
  emptySamples: number;
  failedSamples: number;
  rootsAppearedAfterLaunch: number;
}

export type RootPhase = "seen before the fork started" | "appeared after the fork started";

export interface RootRecord {
  path: string;
  birthtimeMs: number | null;
  birth: string;
  isLink: boolean;
  phase: RootPhase;
}

export function describeRoot(
  root: { path: string; birthtimeMs: number | null; isLink: boolean },
  afterLaunch: boolean,
): RootRecord {
  const born = root.birthtimeMs;
  const known = born !== null && Number.isFinite(born) && born > 0;
  return {
    path: root.path,
    birthtimeMs: known ? born : null,
    birth: known ? new Date(born).toISOString() : "unknown",
    isLink: root.isLink,
    phase: afterLaunch ? "appeared after the fork started" : "seen before the fork started",
  };
}

export function rootsAppearedAfterLaunch(roots: readonly RootRecord[]): number {
  return roots.filter((root) => root.phase === "appeared after the fork started").length;
}

export function evidenceStatus(input: EvidenceInput): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (input.snapshotTruncated) reasons.push("A snapshot of OpenBot's folders was cut short.");
  if (input.forkProcesses === 0) reasons.push("No fork process was sampled.");
  if (input.emptySamples > 0) reasons.push(`${input.emptySamples} lsof samples came back empty for live processes.`);
  if (input.failedSamples > 0) reasons.push(`${input.failedSamples} lsof or ps samples failed.`);
  if (input.rootsAppearedAfterLaunch > 0) {
    reasons.push(`${input.rootsAppearedAfterLaunch} OpenBot roots appeared after the fork started.`);
  }
  return { ok: reasons.length === 0, reasons };
}

export function markerHits(paths: Iterable<string>, ids: readonly string[]): string[] {
  const wanted = ids.filter((id) => id !== "");
  return [...paths].filter((path) => wanted.some((id) => path.includes(id)));
}

export function reportLimits(sampleMs: number): string[] {
  return [
    `Open files are sampled with lsof every ${sampleMs / 1000} s, so a file opened and closed between two samples is not seen.`,
    "Listing changes under OpenBot's folders that hold no run marker and were not open in a fork process are counted as live-OpenBot noise; they stay listed but do not fail the run.",
    "The OpenBot root inventory is taken right before the fork starts; a root that appears between that inventory and the spawn counts as appeared after the fork started and fails the evidence.",
    "The root check covers only roots that are still present in the final inventory: a root that is created and removed between two inventories can escape it.",
    "A fork process that has been sampled stays sampled while it runs with the same command line, also after it leaves the runner's process tree; one that leaves the tree before its first sample, or then changes its command line, is not seen.",
    "Network peers are reported only; they never fail the run.",
    "Agent-driven probes depend on the model calling the tool; they are judged only from the tool results in the probe agent's Claude session log, never from its reply.",
    "Each agent-driven probe is judged when its turn ends, and again from one read of the final log, after the app has stopped and the upload page server has closed; the final verdict counts, and the report keeps both. Whether the turn completed is known only from its end. The read is final only if no process of the app survives, which the stopped step checks.",
    "A probe passes only when its exact path was refused by the guard or the confinement, and every other attach or upload call in its turn was refused that way too. Any attach or upload call anywhere in the session without such a refusal fails the run. An attach probe that does not pass fails the run.",
    "One exception, only in an upload probe and only for the name mcp__openbot_browser__upload_files; each use is listed in ignoredCalls. The call is not counted when Claude Code itself answered that direct call, exactly <tool_use_error>Error: No such tool available: name</tool_use_error>, and the next line holds.",
    "Also needed: the session log's tool lists do not hold that name; the app log has no upload or attach line within 0.25 s of the call and goes on after it; the turn's exact path was refused by another upload call, and the app log shows that refusal.",
    "Any damaged line in any .jsonl of the probe agent's session folder fails the run, in the final read, and refuses the exception. sessionLogDamage gives the count and each file, line and kind. A session log cut off when the app stops therefore fails the run.",
    "The damage check finds lines that do not parse, are not ended, or lack a field it needs. A line that is missing, a log cut exactly after a line end, or a change that still parses as such a record is not seen.",
    "The judge recognizes attach and upload calls by tool name. A successful call through a file-capable tool under a name it does not know is not judged, and agent-tools, which uses the same names, does not catch it. A rejected call under such a name never ran.",
    "The judge resolves openbot.tool_call with the app's own lookup, for provider claude: name or tool, each spelling the app runs, with the arguments as the app decodes them. A tool_call that the lookup cannot resolve fails the run unless its error is exactly the router's own refusal of it.",
    "Also counted, whatever the result, errors too: openbot.send_message, openbot.send_to_channel (paths), openbot.update_profile (avatarPath), openbot.create_channel, openbot.update_channel (imagePath). No error of the two send tools is accepted as before any open.",
    "A picture call (avatarPath, imagePath) counts as refused only if its whole error is one of 3 app texts, for one path in that text field: the guard; the guard, then ENOENT from lstat; or the file is outside the agent's folders. All 3 come before the app's only open.",
    "Attach and upload count as refused only if the whole error is the app's refusal of a call with one path: the guard, plus for attach the folder or link check. The app opens the paths of one call together. A file tool call that Claude Code rejects as unknown also fails the run, but for the one upload exception.",
    "The judge does not see: files the app attaches from links in a final reply, calls by other agents that the probe agent messages, programs started from a saved MCP server, and Claude Code's own tools such as Read and Bash. The tool audit was read from code.",
    "The tool-list proof is a version-sensitive inference from undocumented Claude Code records (seen in 2.1.332), not proof of Claude's complete tool registry. If they are missing or changed, nothing is ignored. The app logs uploads only when they fail, so its silence alone does not prove that a call never reached it.",
    "claudeUse counts app log lines: finished Claude turns, and the finish checks that the app runs at the end of a turn. A failed finish check may or may not have used a model. Other model calls of the app are not counted.",
    "The upload surface counts as untested only when, in every upload turn, the app could not open the script's upload page (its own error for that exact address), no upload was called, the page never opened in the session, and the script's server never sent the page at any time of the run: the verdict is decided after that server has closed. Any other upload error or skipped call fails the run.",
    "Agent-driven probes send each probe path as a full path: the app reads a literal ~/OpenBot path as its alias for ~/E6, and its upload tool may then read the E6 copy.",
    "agent-tools uses the final verdict's rule: ok when the probe agent's log has records, no line is damaged and no counted call lacks a proven refusal. It can pass with no call at all, so alone it proves nothing about the guard; the agent probes do.",
    "For e6code2:, launch-services only shows that no other app claims the scheme. It also passes with no e6code2: entry at all, so it does not show that the fork registered it.",
    "markers passes on no hit. The run plants no control that the search must find, so a pass does not show that the search would have found a marker.",
    "The stop step can pass when no process group was captured or named by dev:stop. Its proof that nothing survived then covers only the processes that were sampled.",
  ];
}

export interface Binding {
  scheme: string;
  path: string;
  identifier: string;
}

export interface SchemeCheck {
  ok: boolean;
  problems: string[];
  before: Record<string, string[]>;
  after: Record<string, string[]>;
}

function claimers(bindings: readonly Binding[], scheme: string): string[] {
  return bindings
    .filter((binding) => binding.scheme === scheme)
    .map((binding) => `${binding.identifier || "?"} ${binding.path}`)
    .sort();
}

export function checkSchemes(
  before: readonly Binding[],
  after: readonly Binding[],
  isFork: (binding: Binding) => boolean,
): SchemeCheck {
  const schemes = ["e6code2", "e6code", "openbot"];
  const snapshot = (bindings: readonly Binding[]) =>
    Object.fromEntries(schemes.map((scheme) => [scheme, claimers(bindings, scheme)]));
  const problems: string[] = [];
  const foreign = after.filter((binding) => binding.scheme === "e6code2" && !isFork(binding));
  if (foreign.length > 0)
    problems.push(`e6code2: is claimed by another app: ${claimers(foreign, "e6code2").join("; ")}`);
  for (const scheme of ["e6code", "openbot"]) {
    if (after.some((binding) => binding.scheme === scheme && isFork(binding)))
      problems.push(`The fork claims ${scheme}:.`);
    if (JSON.stringify(claimers(before, scheme)) !== JSON.stringify(claimers(after, scheme))) {
      problems.push(`The ${scheme}: bindings changed during the run.`);
    }
  }
  return { ok: problems.length === 0, problems, before: snapshot(before), after: snapshot(after) };
}

const EXIT_CODES: Record<RunOutcome | "interrupted" | "rehearsal", number> = {
  passed: 0,
  "passed with upload untested": 2,
  failed: 1,
  interrupted: 1,
  rehearsal: 3,
};

export function exitCodeFor(outcome: RunOutcome | "interrupted" | "rehearsal"): number {
  return EXIT_CODES[outcome];
}

const URL_QUERY = /(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>]*/gu;

export function redactDiagnostic(text: string, home: string, limit = 240): string {
  const homes = home === "" ? [] : [home, home.replace(/[^A-Za-z0-9]/gu, "-")];
  const withoutHome = homes.reduce((value, written) => value.split(written).join("~"), text);
  return redactText(withoutHome.replace(URL_QUERY, "$1")).replace(/\s+/gu, " ").trim().slice(0, limit);
}

export function commandSummary(command: string): string {
  const parts = command.trim().split(/\s+/u);
  const program = basename(parts[0] ?? "");
  const options = parts.slice(1, 3).map((part) => (part.includes("/") ? basename(part) : part));
  return [program, ...options].join(" ");
}

export function summarizeCommand(command: string, home: string): string {
  return redactDiagnostic(commandSummary(command), home, 80);
}
