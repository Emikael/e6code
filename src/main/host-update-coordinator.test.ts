import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostUpdateCoordinator } from "./host-update-coordinator";

function coordinatorWith(extra: { updatesAvailable?: boolean; platform?: NodeJS.Platform }, directory: string) {
  const managed: boolean[] = [];
  const calls = { managed, readiness: 0, health: 0, diagnostics: 0 };
  const coordinator = new HostUpdateCoordinator({
    directory,
    uid: 501,
    pid: 4242,
    currentVersion: "1.0.0",
    platform: "darwin",
    describeReadiness: () => {
      calls.readiness += 1;
      return { safeToRestart: true, reasons: [] };
    },
    checkHealth: () =>
      Effect.sync(() => {
        calls.health += 1;
        return { ok: true, checks: [] };
      }),
    setManagedByHost: (managed) => calls.managed.push(managed),
    onDiagnostic: () => {
      calls.diagnostics += 1;
    },
    ...extra,
  });
  return { coordinator, calls };
}

describe("the app side of the Host Manager update handoff while updates are off", () => {
  let directory = "";

  beforeEach(() => {
    vi.useFakeTimers();
    directory = mkdtempSync(join(tmpdir(), "e6-host-coordinator-"));
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(directory, { recursive: true, force: true });
  });

  it("does not exchange anything on a tick: no host files read, nothing written, no state reported", async () => {
    const { coordinator, calls } = coordinatorWith({}, directory);
    await Effect.runPromise(coordinator.tick());
    expect(calls).toEqual({ managed: [], readiness: 0, health: 0, diagnostics: 0 });
    expect(readdirSync(directory)).toEqual([]);
  });

  it("does not start its timer", async () => {
    const { coordinator, calls } = coordinatorWith({}, directory);
    coordinator.start();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(calls).toEqual({ managed: [], readiness: 0, health: 0, diagnostics: 0 });
    expect(vi.getTimerCount()).toBe(0);
    await Effect.runPromise(coordinator.stop());
  });

  it("keeps the stop handler out of the handoff", async () => {
    const { coordinator } = coordinatorWith({}, directory);
    const stop = vi.fn(async () => undefined);
    coordinator.setStopHandler(stop);
    await Effect.runPromise(coordinator.tick());
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(stop).not.toHaveBeenCalled();
  });

  it("is the switch that decides: with the test seam on, the same coordinator takes part", async () => {
    const { coordinator, calls } = coordinatorWith({ updatesAvailable: true, platform: "linux" }, directory);
    await Effect.runPromise(coordinator.tick());
    expect(calls.managed).toEqual([false]);
  });

  it("starts its timer with the test seam on", async () => {
    const { coordinator } = coordinatorWith({ updatesAvailable: true }, directory);
    coordinator.start();
    expect(vi.getTimerCount()).toBe(1);
    await Effect.runPromise(coordinator.stop());
  });
});
