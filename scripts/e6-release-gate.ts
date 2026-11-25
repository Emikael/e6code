import { GIT_COMMIT, type GitState, sameCommitAndClean } from "./e6-git-state";

export type RunMode = { kind: "reanalyze"; target: string } | { kind: "release-gate" } | { kind: "single" };

export function selectMode(argv: readonly string[]): RunMode {
  const reanalyze = argv.indexOf("--reanalyze");
  if (reanalyze >= 0) {
    const target = argv[reanalyze + 1];
    if (target === undefined) throw new Error("--reanalyze needs a report file.");
    return { kind: "reanalyze", target };
  }
  return argv.includes("--release-gate") ? { kind: "release-gate" } : { kind: "single" };
}

export interface GateTripwire {
  url: string;
  /** Whether the tripwire also watched ::1 on the same port. It does not on a host that has no IPv6 loopback. */
  ipv6: boolean;
  /** TCP connections accepted so far, whether or not they sent a request. */
  connections: () => number;
  /** The requests received so far, as method and fixed route label. */
  hits: () => readonly string[];
  close: () => Promise<void>;
}

export interface PhaseResult {
  label: string;
  passed: boolean;
  runDirectory: string;
  reportPath: string;
  outcome: string;
  failedSteps: string[];
  ownershipEstablished: boolean;
  stopOk: boolean;
  survivorsClear: boolean;
  /** The agent that the phase made, which the planted routine belongs to. */
  agentId: string | null;
  /** The commit and tracked-file state that the phase's own launch saw when it started. */
  git: GitState;
}

export interface TeardownState {
  ownershipEstablished: boolean;
  stopSucceeded: boolean;
  survivorsClear: boolean;
}

export interface GateDeps<Profile, Planted> {
  startTripwire: () => Promise<GateTripwire>;
  /** The commit the worktree is at and whether its tracked files match it; read at the start and at the end. */
  gitState: () => GitState;
  reserveProfile: () => Profile;
  profilePath: (profile: Profile) => string;
  runPhase: (
    label: "phase 1" | "phase 2",
    input: { profile: Profile; tripwire: GateTripwire; agentId: string | null; planted: Planted | null },
  ) => Promise<PhaseResult>;
  plant: (
    profile: Profile,
    agentId: string,
    tripwire: GateTripwire,
  ) => Promise<{ detail: string; verified: string; value: Planted }>;
  removeProfile: (profile: Profile, state: TeardownState) => { removed: boolean; detail: string };
}

export interface GateEntry {
  name: string;
  ok: boolean;
  detail: string;
}

export interface GateResult {
  passed: boolean;
  profile: string;
  tripwire: { connections: number; hits: string[]; ipv6: boolean };
  /** The git state at the start and at the end of the gate. */
  git: { start: GitState; end: GitState };
  phases: PhaseResult[];
  summary: GateEntry[];
}

/** Every one of these must be in the summary and ok; a missing step fails the gate as a failed one does. */
export const GATE_REQUIRED_STEPS = [
  "git-state",
  "fresh-profile",
  "plant",
  "plant-verified",
  "phase 1",
  "phase 2",
  "tripwire-final",
  "fresh-profile-cleanup",
] as const;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A phase counts only when it started clean, on the commit that the gate started on. */
function phaseGitNote(phase: PhaseResult, gate: GitState): { ok: boolean; text: string } {
  const ok = GIT_COMMIT.test(phase.git.commit) && phase.git.commit === gate.commit && phase.git.clean;
  const where = phase.git.commit === gate.commit ? "the gate's commit" : `commit ${phase.git.commit}`;
  return {
    ok,
    text: `${phase.label} started on ${where} with ${phase.git.trackedChanges} tracked file${phase.git.trackedChanges === 1 ? "" : "s"} changed`,
  };
}

/**
 * One profile, two launches. Phase 1 is a first run. Between the phases, with the app stopped, the planter writes what
 * an older build left, and reads it back. Phase 2 must leave all of it asleep. After both stops have finished the
 * tripwire's final count is taken and the tripwire is closed; only then is the profile removed, and only when both
 * stops were clean. A phase that throws does not skip the final count or the teardown.
 */
export async function runGate<Profile, Planted>(deps: GateDeps<Profile, Planted>): Promise<GateResult> {
  const gitStart = deps.gitState();
  const tripwire = await deps.startTripwire();
  let profile: Profile;
  try {
    profile = deps.reserveProfile();
  } catch (error) {
    await tripwire.close();
    throw error;
  }
  const summary: GateEntry[] = [
    {
      name: "fresh-profile",
      ok: true,
      detail: `Reserved ${deps.profilePath(profile)}; removed only at the end, after both stops.`,
    },
  ];
  const phases: PhaseResult[] = [];
  let crashed = false;
  try {
    const first = await deps.runPhase("phase 1", { profile, tripwire, agentId: null, planted: null });
    phases.push(first);
    const clean = first.ownershipEstablished && first.stopOk && first.survivorsClear;
    if (!clean || first.agentId === null) {
      summary.push({
        name: "plant",
        ok: false,
        detail: `Phase 2 was skipped: ${clean ? "phase 1 made no agent for the planted routine" : "phase 1 did not stop cleanly"}. The profile folder was kept.`,
      });
    } else {
      const planted = await deps.plant(profile, first.agentId, tripwire);
      summary.push({ name: "plant", ok: true, detail: planted.detail });
      summary.push({ name: "plant-verified", ok: true, detail: planted.verified });
      phases.push(
        await deps.runPhase("phase 2", { profile, tripwire, agentId: first.agentId, planted: planted.value }),
      );
    }
  } catch (error) {
    crashed = true;
    summary.push({ name: "gate-error", ok: false, detail: errorText(error) });
  }
  // Both stops are over. The tripwire is closed first, which ends its open connections, and counted after that, so a
  // connection that arrives while it closes is still in the count.
  await tripwire.close();
  const connections = tripwire.connections();
  const hits = [...tripwire.hits()];
  summary.push({
    name: "tripwire-final",
    ok: connections === 0 && hits.length === 0,
    detail:
      connections === 0 && hits.length === 0
        ? `0 accepted connections and 0 requests reached the planted server's address ${tripwire.url} until both owned stops had finished (${tripwire.ipv6 ? "also watched on ::1" : "IPv4 only: this host has no IPv6 loopback"}).`
        : `${connections} accepted connection${connections === 1 ? "" : "s"} and ${hits.length} request${hits.length === 1 ? "" : "s"} reached the planted server's address ${tripwire.url}${hits.length > 0 ? `: ${hits.join(", ")}` : ""}.`,
  });
  const gitEnd = deps.gitState();
  const phaseNotes = phases.map((phase) => phaseGitNote(phase, gitStart));
  const sameHead = sameCommitAndClean(gitStart, gitEnd) && phaseNotes.every((note) => note.ok);
  summary.push({
    name: "git-state",
    ok: sameHead,
    detail: `Commit ${gitStart.commit}${gitEnd.commit === gitStart.commit ? "" : ` at the start and ${gitEnd.commit} at the end`}; tracked files changed: ${gitStart.trackedChanges} at the start, ${gitEnd.trackedChanges} at the end; ${phaseNotes.map((note) => note.text).join("; ")}; untracked: ${gitEnd.untracked.length === 0 ? "none" : gitEnd.untracked.join(", ")}.${sameHead ? "" : " The run is not proof of one clean commit."}`,
  });
  const both = phases.length === 2 && !crashed;
  const cleanup = deps.removeProfile(profile, {
    ownershipEstablished: phases.length > 0 && !crashed && phases.every((phase) => phase.ownershipEstablished),
    stopSucceeded: both && phases.every((phase) => phase.stopOk),
    survivorsClear: both && phases.every((phase) => phase.survivorsClear),
  });
  summary.push({ name: "fresh-profile-cleanup", ok: cleanup.removed, detail: cleanup.detail });
  for (const phase of phases) {
    summary.push({ name: phase.label, ok: phase.passed, detail: `${phase.outcome}; report ${phase.reportPath}` });
  }
  const passed =
    summary.every((entry) => entry.ok) &&
    GATE_REQUIRED_STEPS.every((name) => summary.some((entry) => entry.name === name && entry.ok));
  return {
    passed,
    profile: deps.profilePath(profile),
    tripwire: { connections, hits, ipv6: tripwire.ipv6 },
    git: { start: gitStart, end: gitEnd },
    phases,
    summary,
  };
}
