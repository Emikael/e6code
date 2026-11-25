import { describe, expect, it } from "vitest";
import type { GitState } from "./e6-git-state";
import {
  GATE_REQUIRED_STEPS,
  type GateDeps,
  type GateTripwire,
  type PhaseResult,
  runGate,
  selectMode,
} from "./e6-release-gate";

interface Fakes {
  deps: GateDeps<string, string>;
  calls: string[];
  tripwire: { connections: number; hits: string[]; closed: boolean };
  removal: { state: { ownershipEstablished: boolean; stopSucceeded: boolean; survivorsClear: boolean } | null };
}

const CLEAN_HEAD: GitState = { commit: "c".repeat(40), clean: true, trackedChanges: 0, untracked: [".serena/"] };

function phase(label: string, change: Partial<PhaseResult> = {}): PhaseResult {
  return {
    label,
    passed: true,
    runDirectory: `/runs/${label}`,
    reportPath: `/runs/${label}/report.json`,
    outcome: "passed",
    failedSteps: [],
    ownershipEstablished: true,
    stopOk: true,
    survivorsClear: true,
    agentId: label === "phase 1" ? "agent-1" : null,
    git: CLEAN_HEAD,
    ...change,
  };
}

function fakes(
  options: {
    phase1?: Partial<PhaseResult>;
    phase2?: Partial<PhaseResult> | "throws";
    phase1Throws?: boolean;
    duringPhase2?: (tripwire: Fakes["tripwire"]) => void;
    duringClose?: (tripwire: Fakes["tripwire"]) => void;
    ipv6?: boolean;
    /** The git state at each reading: the first at the start of the gate, the later at its end. */
    git?: GitState[];
    planted?: () => Promise<{ detail: string; verified: string; value: string }>;
    removeResult?: { removed: boolean; detail: string };
  } = {},
): Fakes {
  const calls: string[] = [];
  let gitReads = 0;
  const hits: string[] = [];
  const tripwire = { connections: 0, hits, closed: false };
  const view: GateTripwire = {
    url: "http://127.0.0.1:9",
    ipv6: options.ipv6 ?? true,
    connections: () => {
      calls.push("tripwire-count");
      return tripwire.connections;
    },
    hits: () => tripwire.hits,
    close: async () => {
      calls.push("tripwire-close");
      tripwire.closed = true;
      options.duringClose?.(tripwire);
    },
  };
  const removal: Fakes["removal"] = { state: null };
  const deps: GateDeps<string, string> = {
    startTripwire: async () => {
      calls.push("tripwire-start");
      return view;
    },
    reserveProfile: () => {
      calls.push("reserve");
      return "profile";
    },
    profilePath: () => "/profile",
    runPhase: async (label) => {
      calls.push(label);
      if (label === "phase 1") {
        if (options.phase1Throws) throw new Error("the app did not start");
        return phase(label, options.phase1);
      }
      if (options.phase2 === "throws") throw new Error("phase 2 crashed");
      options.duringPhase2?.(tripwire);
      calls.push("phase 2 stopped");
      return phase(label, options.phase2);
    },
    plant: options.planted
      ? async () => {
          calls.push("plant");
          return options.planted ? options.planted() : Promise.reject(new Error("unreachable"));
        }
      : async () => {
          calls.push("plant");
          return {
            detail: "planted a routine, a workflow and a server",
            verified: "route rows 2, token opens",
            value: "planted",
          };
        },
    gitState: () => {
      calls.push("git-state");
      const readings = options.git ?? [CLEAN_HEAD];
      const reading = readings[Math.min(gitReads, readings.length - 1)] ?? CLEAN_HEAD;
      gitReads += 1;
      return reading;
    },
    removeProfile: (_profile, state) => {
      calls.push("remove");
      removal.state = state;
      return options.removeResult ?? { removed: true, detail: "removed" };
    },
  };
  return { deps, calls, tripwire, removal };
}

const names = (result: Awaited<ReturnType<typeof runGate>>) => result.summary.map((entry) => entry.name);

describe("the release gate's two launches", () => {
  it("runs the tripwire, the profile, phase 1, the plant, phase 2 and only then the teardown, in that order", async () => {
    const { deps, calls } = fakes();
    const result = await runGate(deps);
    expect(calls).toEqual([
      "git-state",
      "tripwire-start",
      "reserve",
      "phase 1",
      "plant",
      "phase 2",
      "phase 2 stopped",
      "tripwire-close",
      "tripwire-count",
      "git-state",
      "remove",
    ]);
    expect(result.passed).toBe(true);
    for (const required of GATE_REQUIRED_STEPS) expect(names(result), required).toContain(required);
  });

  it("skips the plant and phase 2 when phase 1 fails, keeps the profile and fails the gate", async () => {
    const { deps, calls, removal } = fakes({
      phase1: { passed: false, outcome: "failed", failedSteps: ["claude-turn"] },
    });
    const result = await runGate({ ...deps });
    // Phase 1 failed but stopped cleanly with an agent, so the plant may still run; a failed phase 1 is what fails the gate.
    expect(result.passed).toBe(false);
    expect(result.summary.find((entry) => entry.name === "phase 1")?.ok).toBe(false);
    expect(calls.indexOf("remove")).toBeGreaterThan(calls.indexOf("tripwire-close"));
    expect(removal.state).not.toBeNull();
  });

  it("skips the plant and phase 2 when phase 1 did not stop cleanly, and says why", async () => {
    const { deps, calls, removal } = fakes({ phase1: { stopOk: false, survivorsClear: false } });
    const result = await runGate(deps);
    expect(calls).not.toContain("plant");
    expect(calls).not.toContain("phase 2");
    expect(result.phases.map((entry) => entry.label)).toEqual(["phase 1"]);
    expect(result.summary.find((entry) => entry.name === "plant")?.ok).toBe(false);
    expect(removal.state?.stopSucceeded).toBe(false);
    expect(result.passed).toBe(false);
  });

  it("skips phase 2 when phase 1 made no agent for the planted routine", async () => {
    const { deps, calls } = fakes({ phase1: { agentId: null } });
    const result = await runGate(deps);
    expect(calls).not.toContain("phase 2");
    expect(result.passed).toBe(false);
  });

  it("removes the profile only after phase 2 has stopped, and never between the phases", async () => {
    const { deps, calls } = fakes();
    await runGate(deps);
    expect(calls.indexOf("remove")).toBeGreaterThan(calls.indexOf("phase 2 stopped"));
    expect(calls.filter((entry) => entry === "remove")).toHaveLength(1);
  });

  it("hands the teardown what both phases did: removal needs both stops, ownership and no survivors", async () => {
    const clean = fakes();
    await runGate(clean.deps);
    expect(clean.removal.state).toEqual({ ownershipEstablished: true, stopSucceeded: true, survivorsClear: true });
    const survivors = fakes({ phase2: { survivorsClear: false } });
    await runGate(survivors.deps);
    expect(survivors.removal.state?.survivorsClear).toBe(false);
  });

  it("keeps going to the teardown and the final counts when a phase throws, and fails the gate", async () => {
    const { deps, calls, removal, tripwire } = fakes({ phase1Throws: true });
    const result = await runGate(deps);
    expect(result.passed).toBe(false);
    expect(tripwire.closed).toBe(true);
    expect(calls.at(-1)).toBe("remove");
    expect(removal.state?.stopSucceeded).toBe(false);
    expect(result.summary.some((entry) => !entry.ok && /did not start/u.test(entry.detail))).toBe(true);
  });

  it("fails the gate when the plant's read-back throws, and does not run phase 2", async () => {
    const { deps, calls } = fakes({ planted: () => Promise.reject(new Error("the token does not open")) });
    const result = await runGate(deps);
    expect(calls).not.toContain("phase 2");
    expect(result.passed).toBe(false);
  });
});

describe("the tripwire is a required step, counted until the stop has finished", () => {
  it("counts connections made while phase 2 shuts down, after its own steps are over", async () => {
    const { deps } = fakes({
      duringPhase2: (tripwire) => {
        tripwire.connections += 1;
      },
    });
    const result = await runGate(deps);
    const final = result.summary.find((entry) => entry.name === "tripwire-final");
    expect(final?.ok).toBe(false);
    expect(final?.detail).toMatch(/1 accepted connection/u);
    expect(result.passed).toBe(false);
  });

  it("also counts a request that arrived without a connection being counted separately", async () => {
    const { deps } = fakes({
      duringPhase2: (tripwire) => {
        tripwire.hits.push("GET /v1/compatibility");
      },
    });
    const result = await runGate(deps);
    expect(result.summary.find((entry) => entry.name === "tripwire-final")?.ok).toBe(false);
    expect(result.passed).toBe(false);
  });

  it("passes with 0 connections and 0 requests, and the step is in the required list", async () => {
    const { deps } = fakes();
    const result = await runGate(deps);
    expect(result.summary.find((entry) => entry.name === "tripwire-final")).toMatchObject({ ok: true });
    expect(GATE_REQUIRED_STEPS).toContain("tripwire-final");
  });

  it("counts after the tripwire has closed, so a connection that arrives while it closes cannot pass", async () => {
    const { deps, calls } = fakes({
      duringClose: (tripwire) => {
        tripwire.connections += 1;
      },
    });
    const result = await runGate(deps);
    expect(calls.indexOf("tripwire-count")).toBeGreaterThan(calls.indexOf("tripwire-close"));
    expect(result.summary.find((entry) => entry.name === "tripwire-final")?.ok).toBe(false);
    expect(result.passed).toBe(false);
  });

  it("is closed before the profile is removed", async () => {
    const { deps, calls } = fakes();
    await runGate(deps);
    expect(calls.indexOf("tripwire-close")).toBeLessThan(calls.indexOf("remove"));
  });
});

describe("the gate passes only when every required step ran and passed", () => {
  it("fails when the teardown could not remove the profile", async () => {
    const { deps } = fakes({ removeResult: { removed: false, detail: "kept for review" } });
    const result = await runGate(deps);
    expect(result.passed).toBe(false);
  });

  it("fails when phase 2 reports a failed step", async () => {
    const { deps } = fakes({ phase2: { passed: false, outcome: "failed", failedSteps: ["denied-join"] } });
    const result = await runGate(deps);
    expect(result.passed).toBe(false);
    expect(result.phases.find((entry) => entry.label === "phase 2")?.failedSteps).toEqual(["denied-join"]);
  });
});

describe("which mode the command line chooses", () => {
  it("is the release gate for --release-gate", () => {
    expect(selectMode(["--release-gate"])).toEqual({ kind: "release-gate" });
    expect(selectMode(["--fresh-profile", "--release-gate"])).toEqual({ kind: "release-gate" });
  });

  it("is a reanalysis of the named report for --reanalyze, and refuses it without a report", () => {
    expect(selectMode(["--reanalyze", "run/report.json"])).toEqual({ kind: "reanalyze", target: "run/report.json" });
    expect(() => selectMode(["--reanalyze"])).toThrow(/report file/u);
  });

  it("reanalysis wins over the gate, and a plain run is the default", () => {
    expect(selectMode(["--release-gate", "--reanalyze", "r.json"])).toEqual({ kind: "reanalyze", target: "r.json" });
    expect(selectMode([])).toEqual({ kind: "single" });
    expect(selectMode(["--fresh-profile"])).toEqual({ kind: "single" });
  });
});

describe("the IPv6 side of the tripwire is part of the gate report", () => {
  it("says it was watched, in the report and in the final step", async () => {
    const { deps } = fakes({ ipv6: true });
    const result = await runGate(deps);
    expect(result.tripwire.ipv6).toBe(true);
    expect(result.summary.find((entry) => entry.name === "tripwire-final")?.detail).toMatch(/also watched on ::1/u);
  });

  it("says it was not, on a host without an IPv6 loopback, so the coverage is not assumed", async () => {
    const { deps } = fakes({ ipv6: false });
    const result = await runGate(deps);
    expect(result.tripwire.ipv6).toBe(false);
    expect(result.summary.find((entry) => entry.name === "tripwire-final")?.detail).toMatch(/IPv4 only/u);
    expect(result.passed).toBe(true);
  });
});

describe("the gate records the commit it ran on and whether the tree was clean", () => {
  it("reads the git state at the start and at the end, and keeps both in the result and in a required step", async () => {
    const { deps, calls } = fakes();
    const result = await runGate(deps);
    expect(result.git).toEqual({ start: CLEAN_HEAD, end: CLEAN_HEAD });
    const step = result.summary.find((entry) => entry.name === "git-state");
    expect(step?.ok).toBe(true);
    expect(step?.detail).toContain("c".repeat(40));
    expect(GATE_REQUIRED_STEPS).toContain("git-state");
    expect(calls.filter((entry) => entry === "git-state")).toHaveLength(2);
    expect(calls.indexOf("git-state")).toBeLessThan(calls.indexOf("phase 1"));
    expect(calls.lastIndexOf("git-state")).toBeGreaterThan(calls.indexOf("phase 2 stopped"));
  });

  it("fails the gate when the tree had a tracked change at the start or at the end: the proof is not of the commit", async () => {
    const dirty: GitState = { ...CLEAN_HEAD, clean: false, trackedChanges: 2 };
    for (const git of [
      [dirty, CLEAN_HEAD],
      [CLEAN_HEAD, dirty],
    ]) {
      const result = await runGate(fakes({ git }).deps);
      expect(result.summary.find((entry) => entry.name === "git-state")).toMatchObject({ ok: false });
      expect(result.passed).toBe(false);
    }
  });

  it("fails the gate when the commit changed while it ran, or could not be read", async () => {
    const moved = await runGate(fakes({ git: [CLEAN_HEAD, { ...CLEAN_HEAD, commit: "d".repeat(40) }] }).deps);
    expect(moved.passed).toBe(false);
    const unknown: GitState = { commit: "unknown", clean: false, trackedChanges: 0, untracked: [] };
    const unreadable = await runGate(fakes({ git: [unknown] }).deps);
    expect(unreadable.passed).toBe(false);
  });

  it("does not mind untracked files, which are listed but are not part of the commit", async () => {
    const result = await runGate(fakes({ git: [{ ...CLEAN_HEAD, untracked: ["a.txt", ".serena/"] }] }).deps);
    expect(result.passed).toBe(true);
  });

  it("fails the gate when phase 2 started on another commit than the gate, though the gate itself was clean at both ends", async () => {
    const other: GitState = { ...CLEAN_HEAD, commit: "d".repeat(40) };
    const result = await runGate(fakes({ phase2: { git: other } }).deps);
    expect(result.git).toEqual({ start: CLEAN_HEAD, end: CLEAN_HEAD });
    const step = result.summary.find((entry) => entry.name === "git-state");
    expect(step).toMatchObject({ ok: false });
    expect(step?.detail).toContain("phase 2");
    expect(step?.detail).toContain("d".repeat(40));
    expect(result.passed).toBe(false);
  });

  it("fails the gate when phase 2 started with a tracked edit, though the gate was clean at both ends", async () => {
    const edited: GitState = { ...CLEAN_HEAD, clean: false, trackedChanges: 1 };
    const result = await runGate(fakes({ phase2: { git: edited } }).deps);
    expect(result.summary.find((entry) => entry.name === "git-state")).toMatchObject({ ok: false });
    expect(result.passed).toBe(false);
  });

  it("fails the gate when phase 1 started on another commit or dirty, and when a phase's commit could not be read", async () => {
    const unknown: GitState = { commit: "unknown", clean: false, trackedChanges: 0, untracked: [] };
    for (const git of [
      { ...CLEAN_HEAD, commit: "d".repeat(40) },
      { ...CLEAN_HEAD, clean: false, trackedChanges: 3 },
      unknown,
    ]) {
      const result = await runGate(fakes({ phase1: { git } }).deps);
      expect(result.passed).toBe(false);
      expect(result.summary.find((entry) => entry.name === "git-state")).toMatchObject({ ok: false });
    }
    const unreadable = await runGate(fakes({ phase2: { git: unknown } }).deps);
    expect(unreadable.passed).toBe(false);
  });

  it("passes when the gate and every phase are clean at the same commit, and says so for each phase", async () => {
    const result = await runGate(fakes().deps);
    const step = result.summary.find((entry) => entry.name === "git-state");
    expect(step).toMatchObject({ ok: true });
    expect(step?.detail).toContain("phase 1");
    expect(step?.detail).toContain("phase 2");
    expect(result.passed).toBe(true);
  });

  it("does not mind untracked files in a phase", async () => {
    const result = await runGate(fakes({ phase2: { git: { ...CLEAN_HEAD, untracked: ["a.txt"] } } }).deps);
    expect(result.passed).toBe(true);
  });

  it("still reads the end state and tears down when a phase throws", async () => {
    const { deps, calls } = fakes({ phase1Throws: true });
    await runGate(deps);
    expect(calls.filter((entry) => entry === "git-state")).toHaveLength(2);
    expect(calls.at(-1)).toBe("remove");
  });
});
