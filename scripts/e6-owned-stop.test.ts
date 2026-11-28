import { describe, expect, it } from "vitest";
import { findSurvivors, ownedGroups, type StackCapture, type StopDeps, stopOwnedApp } from "./e6-owned-stop";

interface Options {
  aliveFor?: number;
  owned?: boolean;
  supervisor?: number | null;
  devStopStatus?: number | null;
  /** The status of the second and later dev:stop calls. */
  laterDevStopStatus?: number | null;
  devStopOutput?: string;
  dieOnSignal?: boolean;
  /** What the stack was before the first stop. Absent means the deps cannot capture it. */
  capture?: StackCapture | "absent";
  /** What the stack's record is when it is looked at again; null when the supervisor has removed it. */
  recordAfter?: { startedAt: number } | null;
  /** The members of a group at a time of the fake clock, or "unknown" when ps could not be read. */
  members?: (pgid: number, clock: number) => number[] | "unknown";
}

function setup(options: Options) {
  let clock = 0;
  let alive = true;
  const log: string[] = [];
  const stops = () => log.filter((entry) => entry.startsWith("devStop")).length;
  const deps: StopDeps = {
    isAlive: () => alive,
    isOwnRunner: () => options.owned ?? true,
    supervisorPid: () => (options.supervisor === undefined ? 50 : options.supervisor),
    devStop: (supervisor) => {
      log.push(`devStop ${supervisor}`);
      if (stops() > 1 && options.laterDevStopStatus !== undefined) return options.laterDevStopStatus;
      return options.devStopStatus === undefined ? 0 : options.devStopStatus;
    },
    devStopOutput: () => options.devStopOutput ?? "",
    signal: (pid, signal) => {
      log.push(`signal ${pid} ${signal}`);
      if (options.dieOnSignal !== false) alive = false;
    },
    sleep: async (milliseconds) => {
      clock += milliseconds;
      if (options.aliveFor !== undefined && clock >= options.aliveFor) alive = false;
    },
    now: () => clock,
  };
  if (options.capture !== "absent") {
    const captured: StackCapture = options.capture ?? { identity: { startedAt: 7 }, pgids: [] };
    deps.captureStack = (supervisor) => {
      log.push(`capture ${supervisor}`);
      return captured;
    };
    deps.stackRecord = () => (options.recordAfter === undefined ? null : options.recordAfter);
    deps.groupMembers = (pgid) => (options.members ? options.members(pgid, clock) : []);
  }
  return { deps, log };
}

const same = { startedAt: 7 };

describe("stopOwnedApp", () => {
  it("counts a runner that exits after dev:stop as stopped and never signals it", async () => {
    const { deps, log } = setup({ aliveFor: 1_000, capture: "absent" });
    const result = await stopOwnedApp(100, deps);
    expect(result).toMatchObject({ ok: true, signalled: false });
    expect(log).toEqual(["devStop 50"]);
  });

  it("signals only a runner that is verified as this script's own", async () => {
    const { deps, log } = setup({ capture: "absent" });
    const result = await stopOwnedApp(100, deps, 2_000);
    expect(result).toMatchObject({ ok: true, signalled: true });
    expect(log).toEqual(["devStop 50", "signal 100 SIGTERM"]);
  });

  it("does not signal a live process it cannot verify, and fails", async () => {
    const { deps, log } = setup({ owned: false, capture: "absent" });
    const result = await stopOwnedApp(100, deps, 2_000);
    expect(result).toMatchObject({ ok: false, signalled: false });
    expect(result.detail).toContain("not verified");
    expect(log).toEqual(["devStop 50"]);
  });

  it("treats a runner that disappears during the ownership check as stopped", async () => {
    const { deps, log } = setup({ owned: false, aliveFor: 2_600, capture: "absent" });
    const result = await stopOwnedApp(100, deps, 2_000);
    expect(result).toMatchObject({ ok: true, signalled: false });
    expect(log).toEqual(["devStop 50"]);
  });

  it("treats a runner that is still exiting right after dev:stop as stopped, as in run 1795477480097", async () => {
    const { deps, log } = setup({ owned: false, aliveFor: 250, capture: "absent" });
    const result = await stopOwnedApp(100, deps);
    expect(result).toMatchObject({ ok: true, signalled: false });
    expect(result.detail).not.toContain("not verified");
    expect(log).toEqual(["devStop 50"]);
  });

  it("reports a runner that is still alive after SIGTERM as a failure", async () => {
    const { deps } = setup({ dieOnSignal: false, capture: "absent" });
    const result = await stopOwnedApp(100, deps, 1_000);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("still alive after SIGTERM");
  });

  it("with no supervisor found, says so and still waits for the runner", async () => {
    const { deps, log } = setup({ supervisor: null, aliveFor: 500, capture: "absent" });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain("No supervisor");
    expect(log).toEqual([]);
  });
});

describe("the stack is captured before the first stop, and its groups are checked on their own", () => {
  it("captures the stack and its process groups before dev:stop runs", async () => {
    const { deps, log } = setup({ capture: { identity: same, pgids: [4700] }, aliveFor: 1_000 });
    await stopOwnedApp(100, deps);
    expect(log[0]).toBe("capture 50");
    expect(log.indexOf("capture 50")).toBeLessThan(log.indexOf("devStop 50"));
  });

  it("passes when dev:stop exits 0 and every captured group is empty", async () => {
    const { deps } = setup({ capture: { identity: same, pgids: [4700, 4701] }, aliveFor: 1_000 });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(true);
    expect(result.detail).toMatch(/process group 4700 has no member left/iu);
  });

  it("fails when dev:stop exits 0 but a captured group still has a member after the grace, and lists it", async () => {
    const { deps } = setup({
      capture: { identity: same, pgids: [4700] },
      members: (pgid) => (pgid === 4700 ? [4800, 4801] : []),
      aliveFor: 1_000,
    });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/process group 4700 still has member\(s\) 4800, 4801/iu);
  });

  it("gives a member that is on its way out a grace period, and then passes", async () => {
    const { deps } = setup({
      capture: { identity: same, pgids: [4700] },
      members: (_pgid, clock) => (clock < 3_000 ? [4800] : []),
      aliveFor: 1_000,
    });
    expect((await stopOwnedApp(100, deps)).ok).toBe(true);
  });

  it("counts a group that ps cannot be read for as unknown, which fails", async () => {
    const { deps } = setup({ capture: { identity: same, pgids: [4700] }, members: () => "unknown", aliveFor: 1_000 });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/process group 4700 could not be inspected/iu);
  });

  it("also checks every group that dev:stop names in its own words, once", async () => {
    const said =
      "ERROR The app process group 4727 outlived its leader. The api process group 4727 too. The api process group 4900 outlived its leader.";
    const seen: number[] = [];
    const { deps } = setup({
      capture: { identity: same, pgids: [4900] },
      devStopStatus: 1,
      devStopOutput: said,
      aliveFor: 1_000,
    });
    deps.groupMembers = (pgid) => {
      seen.push(pgid);
      return [];
    };
    await stopOwnedApp(100, deps);
    expect([...new Set(seen)].sort()).toEqual([4727, 4900]);
  });

  it("fails closed when dev:stop failed and no process group was captured or named, because nothing can be judged", async () => {
    const { deps } = setup({ capture: { identity: same, pgids: [] }, devStopStatus: 1, aliveFor: 1_000 });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/no process group was captured/u);
  });

  it("fails closed when dev:stop failed and the deps cannot capture or inspect at all", async () => {
    const { deps } = setup({ capture: "absent", devStopStatus: 1, aliveFor: 1_000 });
    expect((await stopOwnedApp(100, deps)).ok).toBe(false);
  });
});

describe("a dev:stop that exits non-zero is judged by the final state, and a retry is tied to the same stack", () => {
  it("passes without a retry when the stack's record is gone and every group is empty: that record is removed by the supervisor itself", async () => {
    const { deps, log } = setup({
      capture: { identity: same, pgids: [4700] },
      devStopStatus: 1,
      recordAfter: null,
      aliveFor: 1_000,
    });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(true);
    expect(log.filter((entry) => entry.startsWith("devStop"))).toHaveLength(1);
    expect(result.detail).toMatch(/record is gone/u);
  });

  it("fails when the record is gone but a group still has a member", async () => {
    const { deps } = setup({
      capture: { identity: same, pgids: [4700] },
      devStopStatus: 1,
      recordAfter: null,
      members: () => [4800],
      aliveFor: 1_000,
    });
    expect((await stopOwnedApp(100, deps)).ok).toBe(false);
  });

  it("runs dev:stop once more when the same stack is still registered, and needs it to exit 0", async () => {
    const good = setup({
      capture: { identity: same, pgids: [4700] },
      devStopStatus: 1,
      laterDevStopStatus: 0,
      recordAfter: same,
      aliveFor: 1_000,
    });
    const result = await stopOwnedApp(100, good.deps);
    expect(result.ok).toBe(true);
    expect(good.log.filter((entry) => entry.startsWith("devStop"))).toHaveLength(2);
    const bad = setup({
      capture: { identity: same, pgids: [4700] },
      devStopStatus: 1,
      laterDevStopStatus: 1,
      recordAfter: same,
      aliveFor: 1_000,
    });
    expect((await stopOwnedApp(100, bad.deps)).ok).toBe(false);
  });

  it("does not run it again for a record of another stack, whatever its pid: nothing is signalled that is not this stack", async () => {
    const { deps, log } = setup({
      capture: { identity: same, pgids: [4700] },
      devStopStatus: 1,
      recordAfter: { startedAt: 99 },
      aliveFor: 1_000,
    });
    const result = await stopOwnedApp(100, deps);
    expect(log.filter((entry) => entry.startsWith("devStop"))).toHaveLength(1);
    expect(result.detail).toMatch(/another stack/u);
  });

  it("does not run it again when the stack could not be identified before the first stop", async () => {
    const { deps, log } = setup({
      capture: { identity: null, pgids: [4700] },
      devStopStatus: 1,
      recordAfter: same,
      aliveFor: 1_000,
    });
    await stopOwnedApp(100, deps);
    expect(log.filter((entry) => entry.startsWith("devStop"))).toHaveLength(1);
  });

  it("does not run it again while the runner is still alive, and stays failed", async () => {
    const { deps, log } = setup({
      capture: { identity: same, pgids: [4700] },
      devStopStatus: 1,
      recordAfter: same,
      dieOnSignal: false,
    });
    const result = await stopOwnedApp(100, deps, 1_000);
    expect(result.ok).toBe(false);
    expect(log.filter((entry) => entry.startsWith("devStop"))).toHaveLength(1);
  });

  it("does not run it at all when the first one exited 0", async () => {
    const { deps, log } = setup({ capture: { identity: same, pgids: [4700] }, recordAfter: same, aliveFor: 1_000 });
    await stopOwnedApp(100, deps);
    expect(log.filter((entry) => entry.startsWith("devStop"))).toHaveLength(1);
  });
});

describe("what dev:stop said is kept", () => {
  const lines = Array.from(
    { length: 6 },
    (_, index) => `2026-11-25T01:46:5${index}.000Z ERROR [dev-stack] The group ${4700 + index} outlived its leader.`,
  );

  it("keeps every error line, not only the last few, and none of the lines that are not errors", async () => {
    const output = ["Stopping pid=3861 services=api", ...lines, "stopped: []"].join("\n");
    const { deps } = setup({
      capture: { identity: same, pgids: [4700] },
      devStopStatus: 1,
      devStopOutput: output,
      aliveFor: 1_000,
    });
    const result = await stopOwnedApp(100, deps);
    for (const line of lines) expect(result.detail).toContain(line.slice(25));
    expect(result.detail).not.toContain("Stopping pid=3861");
  });

  it("hands the full output of every dev:stop run on, so a file can hold what the step cannot", async () => {
    const { deps } = setup({
      capture: { identity: same, pgids: [4700] },
      devStopStatus: 1,
      laterDevStopStatus: 0,
      devStopOutput: "ERROR once",
      recordAfter: same,
      aliveFor: 1_000,
    });
    const result = await stopOwnedApp(100, deps);
    expect(result.log).toHaveLength(2);
    expect(result.log[0]).toContain("ERROR once");
  });
});

describe("which groups are the stack's own", () => {
  it("leaves out this script's own group, the system groups, duplicates and what is not a group", () => {
    expect(ownedGroups([4700, 4700, 1, 0, 4800, Number.NaN, -3], 4800)).toEqual([4700]);
  });
});

describe("findSurvivors", () => {
  it("returns the sampled processes that are still alive after the wait", async () => {
    let clock = 0;
    const survivors = await findSurvivors(
      [1, 2, 3],
      {
        isAlive: (pid) => pid === 2,
        sleep: async (ms) => {
          clock += ms;
        },
        now: () => clock,
      },
      1_000,
    );
    expect(survivors).toEqual([2]);
  });
});
