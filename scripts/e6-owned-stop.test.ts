import { describe, expect, it } from "vitest";
import { findSurvivors, type StopDeps, stopOwnedApp } from "./e6-owned-stop";

function setup(options: {
  aliveFor?: number;
  owned?: boolean;
  supervisor?: number | null;
  devStopStatus?: number | null;
  /** The statuses of the second and later dev:stop calls; the first is devStopStatus. */
  laterDevStopStatus?: number | null;
  devStopOutput?: string;
  /** Members of the named process group that are alive at the given times (ms of the fake clock); empty when absent. */
  groupMembers?: (clock: number) => number[];
  dieOnSignal?: boolean;
}) {
  let clock = 0;
  let alive = true;
  const log: string[] = [];
  const deps: StopDeps = {
    isAlive: () => alive,
    isOwnRunner: () => options.owned ?? true,
    supervisorPid: () => (options.supervisor === undefined ? 50 : options.supervisor),
    devStop: (supervisor) => {
      log.push(`devStop ${supervisor}`);
      const first = log.filter((entry) => entry.startsWith("devStop")).length === 1;
      if (!first && options.laterDevStopStatus !== undefined) return options.laterDevStopStatus;
      return options.devStopStatus === undefined ? 0 : options.devStopStatus;
    },
    devStopOutput: () => options.devStopOutput ?? "",
    groupMembers: () => (options.groupMembers ? options.groupMembers(clock) : []),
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
  return { deps, log };
}

describe("stopOwnedApp", () => {
  it("counts a runner that exits after dev:stop as stopped and never signals it", async () => {
    const { deps, log } = setup({ aliveFor: 1_000 });
    const result = await stopOwnedApp(100, deps);
    expect(result).toMatchObject({ ok: true, signalled: false });
    expect(log).toEqual(["devStop 50"]);
  });

  it("signals only a runner that is verified as this script's own", async () => {
    const { deps, log } = setup({});
    const result = await stopOwnedApp(100, deps, 2_000);
    expect(result).toMatchObject({ ok: true, signalled: true });
    expect(log).toEqual(["devStop 50", "signal 100 SIGTERM"]);
  });

  it("does not signal a live process it cannot verify, and fails", async () => {
    const { deps, log } = setup({ owned: false });
    const result = await stopOwnedApp(100, deps, 2_000);
    expect(result).toMatchObject({ ok: false, signalled: false });
    expect(result.detail).toContain("not verified");
    expect(log).toEqual(["devStop 50"]);
  });

  it("treats a runner that disappears during the ownership check as stopped", async () => {
    const { deps, log } = setup({ owned: false, aliveFor: 2_600 });
    const result = await stopOwnedApp(100, deps, 2_000);
    expect(result).toMatchObject({ ok: true, signalled: false });
    expect(log).toEqual(["devStop 50"]);
  });

  it("fails when dev:stop fails even though the runner is gone", async () => {
    const { deps } = setup({ aliveFor: 500, devStopStatus: 1 });
    expect((await stopOwnedApp(100, deps)).ok).toBe(false);
  });

  it("fails when the runner survives SIGTERM", async () => {
    const { deps } = setup({ dieOnSignal: false });
    const result = await stopOwnedApp(100, deps, 1_000);
    expect(result).toMatchObject({ ok: false, signalled: true });
  });

  it("still waits for and signals the runner when no supervisor was found", async () => {
    const { deps, log } = setup({ supervisor: null });
    const result = await stopOwnedApp(100, deps, 1_000);
    expect(result).toMatchObject({ ok: true, signalled: true });
    expect(log).toEqual(["signal 100 SIGTERM"]);
  });
});

describe("findSurvivors", () => {
  function clock(alive: Map<number, number>) {
    let now = 0;
    return {
      isAlive: (pid: number) => {
        const diesAt = alive.get(pid);
        return diesAt !== undefined && now < diesAt;
      },
      sleep: async (milliseconds: number) => {
        now += milliseconds;
      },
      now: () => now,
    };
  }

  it("reports no survivor when every sampled process is gone, even though only the runner was asked to stop", async () => {
    const deps = clock(
      new Map([
        [10, 0],
        [11, 0],
        [12, 0],
      ]),
    );
    expect(await findSurvivors([10, 11, 12], deps)).toEqual([]);
  });

  it("waits for a process that is about to exit", async () => {
    const deps = clock(
      new Map([
        [10, 0],
        [11, 1_000],
      ]),
    );
    expect(await findSurvivors([10, 11], deps, 5_000)).toEqual([]);
  });

  it("returns the descendants that still run after the timeout, and only those", async () => {
    const deps = clock(
      new Map([
        [10, 0],
        [11, Number.POSITIVE_INFINITY],
        [12, 2_000],
        [13, Number.POSITIVE_INFINITY],
      ]),
    );
    expect(await findSurvivors([10, 11, 12, 13], deps, 3_000)).toEqual([11, 13]);
  });

  it("returns an empty list for an empty sample", async () => {
    expect(await findSurvivors([], clock(new Map()))).toEqual([]);
  });
});

describe("a dev:stop that exits non-zero while the processes are still going away", () => {
  it("is judged by the final state: a second dev:stop after the runner has gone that exits 0 makes the stop clean", async () => {
    const { deps, log } = setup({ devStopStatus: 1, laterDevStopStatus: 0, aliveFor: 1_000 });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(true);
    expect(log).toEqual(["devStop 50", "devStop 50"]);
    expect(result.detail).toMatch(/exited with 1/u);
    expect(result.detail).toMatch(/again.*0/u);
  });

  it("stays failed when the second dev:stop also exits non-zero", async () => {
    const { deps } = setup({ devStopStatus: 1, laterDevStopStatus: 1, aliveFor: 1_000 });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(false);
  });

  it("does not run it again when the first one exited 0", async () => {
    const { deps, log } = setup({ aliveFor: 1_000 });
    await stopOwnedApp(100, deps);
    expect(log).toEqual(["devStop 50"]);
  });

  it("does not run it again while the runner is still alive, and stays failed", async () => {
    const { deps, log } = setup({ devStopStatus: 1, laterDevStopStatus: 0, dieOnSignal: false });
    const result = await stopOwnedApp(100, deps, 1_000);
    expect(result.ok).toBe(false);
    expect(log.filter((entry) => entry.startsWith("devStop"))).toEqual(["devStop 50"]);
  });

  it("runs it again after a runner that had to be signalled has gone", async () => {
    const { deps, log } = setup({ devStopStatus: 1, laterDevStopStatus: 0 });
    const result = await stopOwnedApp(100, deps, 1_000);
    expect(result).toMatchObject({ ok: true, signalled: true });
    expect(log).toEqual(["devStop 50", "signal 100 SIGTERM", "devStop 50"]);
  });

  it("puts what dev:stop said into the detail when it exits non-zero, and nothing when it exits 0", async () => {
    const said = "The app process group 4727 outlived its leader and cannot be attributed to this stack.";
    const bad = setup({ devStopStatus: 1, laterDevStopStatus: 1, devStopOutput: said, aliveFor: 1_000 });
    expect((await stopOwnedApp(100, bad.deps)).detail).toContain("outlived its leader");
    const good = setup({ devStopOutput: "Stopping pid=50", aliveFor: 1_000 });
    expect((await stopOwnedApp(100, good.deps)).detail).not.toContain("Stopping pid");
  });
});

describe("a dev:stop that names a process group, judged by the final state", () => {
  const said = "The app process group 4727 outlived its leader and cannot be attributed to this stack.";

  it("fails when a member of the named group is still alive after the grace, and lists it", async () => {
    const { deps, log } = setup({
      devStopStatus: 1,
      laterDevStopStatus: 0,
      devStopOutput: said,
      groupMembers: () => [4800, 4801],
      aliveFor: 1_000,
    });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/process group 4727/u);
    expect(result.detail).toMatch(/4800, 4801/u);
    expect(log.filter((entry) => entry.startsWith("devStop")).length).toBe(1);
  });

  it("passes when the group's last member exits within the grace, and the second dev:stop gives 0", async () => {
    const { deps } = setup({
      devStopStatus: 1,
      laterDevStopStatus: 0,
      devStopOutput: said,
      groupMembers: (clock) => (clock < 3_000 ? [4800] : []),
      aliveFor: 1_000,
    });
    const result = await stopOwnedApp(100, deps);
    expect(result.ok).toBe(true);
    expect(result.detail).toMatch(/group 4727.*gone|no member/iu);
  });

  it("fails when the group is empty but the second dev:stop still exits non-zero", async () => {
    const { deps } = setup({
      devStopStatus: 1,
      laterDevStopStatus: 1,
      devStopOutput: said,
      groupMembers: () => [],
      aliveFor: 1_000,
    });
    expect((await stopOwnedApp(100, deps)).ok).toBe(false);
  });

  it("names the group from dev:stop's own words and checks every group it names", async () => {
    const two = `${said} The api process group 4900 outlived its leader and cannot be attributed to this stack.`;
    const seen: number[] = [];
    const { deps } = setup({ devStopStatus: 1, laterDevStopStatus: 0, devStopOutput: two, aliveFor: 1_000 });
    deps.groupMembers = (pgid) => {
      seen.push(pgid);
      return [];
    };
    await stopOwnedApp(100, deps);
    expect([...new Set(seen)].sort()).toEqual([4727, 4900]);
  });

  it("does not look at any group when dev:stop exited 0", async () => {
    const { deps } = setup({ groupMembers: () => [1], aliveFor: 1_000 });
    expect((await stopOwnedApp(100, deps)).ok).toBe(true);
  });
});
