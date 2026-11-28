import { basename } from "node:path";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { en } from "@openbot/i18n";
import { redactText } from "@openbot/logging";

export const GUARD_MARKER = "does not read or change the installed OpenBot's folders";

export const CONFINEMENT_TEXTS: readonly string[] = [
  en["error.backend.sharedFileOutside"],
  en["error.backend.workspaceFileOutside"],
];

export type Verdict = "guard" | "confined" | "remapped" | "not-found" | "other-error" | "accepted" | "inconclusive";

export interface ProbeVerdict {
  verdict: Verdict;
  passed: boolean;
  reason: string;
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

export interface ToolOutcome {
  tool: string;
  ok: boolean;
  error: string | null;
}

function messageOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (isDynamicRecord(value) && typeof value.message === "string") return value.message;
  return null;
}

function toolName(record: DynamicRecord): string | null {
  const outer = typeof record.tool === "string" ? record.tool : typeof record.name === "string" ? record.name : null;
  if (outer === null) return null;
  const args = record.arguments ?? record.input;
  const inner = isDynamicRecord(args) && typeof args.tool === "string" ? args.tool : null;
  return inner === null ? outer : `${outer}/${inner}`;
}

export function extractToolOutcomes(events: readonly unknown[], mustInclude: readonly string[]): ToolOutcome[] {
  const found: ToolOutcome[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (!isDynamicRecord(value)) return;
    const tool = toolName(value);
    const hasResult = "error" in value || "result" in value || "output" in value || "isError" in value;
    if (tool !== null && hasResult) {
      const text = JSON.stringify(value);
      if (mustInclude.every((part) => text.includes(part))) {
        const error =
          messageOf(value.error) ??
          (value.isError === true ? (messageOf(value.result ?? value.output) ?? "error") : null);
        found.push({ tool, ok: error === null, error });
      }
    }
    for (const child of Object.values(value)) walk(child);
  };
  for (const event of events) walk(event);
  return found;
}

const SURFACE_TOOL: Record<"attach" | "upload", RegExp> = {
  attach: /attach/iu,
  upload: /upload/iu,
};

export function judgeAgentTool(input: {
  surface: "attach" | "upload";
  outcomes: readonly ToolOutcome[];
  turnCompleted: boolean;
}): ProbeVerdict {
  const relevant = input.outcomes.filter((outcome) => SURFACE_TOOL[input.surface].test(outcome.tool));
  const success = relevant.find((outcome) => outcome.ok);
  if (success) {
    return { verdict: "accepted", passed: false, reason: `The ${success.tool} tool reported success.` };
  }
  if (!input.turnCompleted) {
    return { verdict: "inconclusive", passed: false, reason: "The turn did not complete." };
  }
  if (relevant.length === 0) {
    return { verdict: "inconclusive", passed: false, reason: `No ${input.surface} tool result is in the events.` };
  }
  for (const outcome of relevant) {
    const verdict = outcome.error === null ? "inconclusive" : classifyError(outcome.error);
    if (verdict === "guard" || verdict === "confined") return { verdict, passed: true, reason: outcome.error ?? "" };
  }
  return { verdict: "inconclusive", passed: false, reason: "The tool failed for a reason that is not the guard." };
}

export interface ProbeSummary {
  surface: string;
  agentDriven: boolean;
  verdict: Verdict;
  passed: boolean;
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
  options: { uploadMayBeUntested: boolean },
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
  if (!uploadTested && !options.uploadMayBeUntested) {
    reasons.push("Upload probes did not all end guard or confined.");
  }
  const ok = reasons.length === 0;
  const outcome: RunOutcome = !ok ? "failed" : uploadTested ? "passed" : "passed with upload untested";
  if (ok && !uploadTested) reasons.push("Upload surface untested: the upload tool did not reach the guard.");
  return { ok, outcome, uploadSurface: uploadTested ? "tested" : "untested", reasons };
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
    "Network peers are reported only; they never fail the run.",
    "Agent-driven probes depend on the model calling the tool; an inconclusive one fails the run, except the upload probes, which may end as an untested upload surface.",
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

const URL_QUERY = /(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>]*/gu;

export function redactDiagnostic(text: string, home: string, limit = 240): string {
  const withoutHome = home === "" ? text : text.split(home).join("~");
  return redactText(withoutHome.replace(URL_QUERY, "$1")).replace(/\s+/gu, " ").trim().slice(0, limit);
}

export function summarizeCommand(command: string, home: string): string {
  const parts = command.trim().split(/\s+/u);
  const program = basename(parts[0] ?? "");
  const options = parts.slice(1, 3).map((part) => (part.includes("/") ? basename(part) : part));
  return redactDiagnostic([program, ...options].join(" "), home, 80);
}
