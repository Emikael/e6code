import { describe, expect, it } from "vitest";
import { findSurvivors, type StopDeps, stopOwnedApp } from "./e6-owned-stop";

function setup(options: {
  aliveFor?: number;
  owned?: boolean;
  supervisor?: number | null;
  devStopStatus?: number | null;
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
      return options.devStopStatus === undefined ? 0 : options.devStopStatus;
    },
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
