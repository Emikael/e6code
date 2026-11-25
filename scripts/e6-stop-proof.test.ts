import { spawn } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DevStackRecord } from "./dev-automation/stack-registry";
import { processGroupMembers, processGroupOf, stackCaptureFromRecord } from "./e6-app-driver";
import { type StopDeps, stopOwnedApp } from "./e6-owned-stop";

// A real detached process group, as the dev supervisor makes for each service: the leader is the group's id. The
// leader is killed while a child stays alive in the group, which is how a service's helper outlives it.
interface RealGroup {
  leader: number;
  child: number;
}

const groups: number[] = [];
afterEach(() => {
  for (const pgid of groups.splice(0)) {
    try {
      process.kill(-pgid, "SIGKILL");
    } catch {}
  }
});

async function startGroup(): Promise<RealGroup> {
  const leader = spawn("sh", ["-c", "sleep 120 & echo $!; wait"], {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
  const pid = leader.pid ?? 0;
  groups.push(pid);
  const child = await new Promise<number>((resolve) => {
    leader.stdout?.once("data", (chunk: Buffer) => resolve(Number(chunk.toString().trim())));
  });
  return { leader: pid, child };
}

function record(servicePid: number): DevStackRecord {
  return {
    services: ["app"],
    projectRoot: "/worktree",
    supervisorPid: 50,
    startedAt: 7,
    ports: [],
    processes: [{ name: "app", pid: servicePid, startedAt: 1 }],
  };
}

function fakeClockDeps(overrides: Partial<StopDeps> = {}): { deps: StopDeps; devStops: number[] } {
  let clock = 0;
  const devStops: number[] = [];
  const deps: StopDeps = {
    // The runner is gone already, as it is when the supervisor has finished its own shutdown.
    isAlive: () => false,
    isOwnRunner: () => true,
    supervisorPid: () => 50,
    // dev:stop finds no matching stack, because the supervisor removed its own record: it exits 0.
    devStop: (supervisor) => {
      devStops.push(supervisor);
      return 0;
    },
    devStopOutput: () => "No dev stack is running.",
    groupMembers: (pgid) => processGroupMembers(pgid),
    signal: () => undefined,
    sleep: async (milliseconds) => {
      clock += milliseconds;
    },
    now: () => clock,
    ...overrides,
  };
  return { deps, devStops };
}

describe("the stop proof with a real process group whose leader is gone and whose child is alive", () => {
  it("keeps the recorded service pid as a group to check, although ps can no longer find the leader", async () => {
    const group = await startGroup();
    process.kill(group.leader, "SIGKILL");
    await vi.waitFor(() => expect(processGroupOf(group.leader)).toBeNull());
    const captured = stackCaptureFromRecord(record(group.leader), 1, processGroupOf);
    expect(captured.pgids).toEqual([group.leader]);
    expect(captured.identity).toEqual({ startedAt: 7 });
  });

  it("fails the stop while the child is alive, although dev:stop exited 0 and the registry is gone, and passes once the child is gone", async () => {
    const group = await startGroup();
    process.kill(group.leader, "SIGKILL");
    await vi.waitFor(() => expect(processGroupOf(group.leader)).toBeNull());
    await vi.waitFor(() => expect(processGroupMembers(group.leader)).toEqual([group.child]));
    const captured = stackCaptureFromRecord(record(group.leader), 1, processGroupOf);
    const stopped = fakeClockDeps({ captureStack: () => captured, stackRecord: () => null });
    const failing = await stopOwnedApp(100, stopped.deps);
    expect(failing.ok).toBe(false);
    expect(failing.detail).toContain(`Process group ${group.leader} still has member(s) ${group.child}`);
    process.kill(group.child, "SIGKILL");
    await vi.waitFor(() => expect(processGroupMembers(group.leader)).toEqual([]));
    const passing = await stopOwnedApp(
      100,
      fakeClockDeps({ captureStack: () => captured, stackRecord: () => null }).deps,
    );
    expect(passing.ok).toBe(true);
    expect(passing.detail).toContain(`Process group ${group.leader} has no member left`);
  });
});

describe("the stack snapshot taken while the stack is alive", () => {
  it("keeps its groups for a stop that finds the registry already gone, even when the supervisor cannot be found any more", async () => {
    const group = await startGroup();
    const earlier = stackCaptureFromRecord(record(group.leader), 1, processGroupOf);
    process.kill(group.leader, "SIGKILL");
    await vi.waitFor(() => expect(processGroupMembers(group.leader)).toEqual([group.child]));
    const { deps } = fakeClockDeps({
      supervisorPid: () => null,
      captureStack: () => ({ identity: null, pgids: [] }),
      stackRecord: () => null,
    });
    const result = await stopOwnedApp(100, deps, 1_000, earlier);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain(`Process group ${group.leader} still has member(s) ${group.child}`);
  });

  it("unions it with what the stop captures, and prefers the identity from before any shutdown", async () => {
    const seen: number[] = [];
    const { deps } = fakeClockDeps({
      captureStack: () => ({ identity: { startedAt: 99 }, pgids: [4800] }),
      stackRecord: () => ({ startedAt: 7 }),
      devStop: () => 0,
      groupMembers: (pgid) => {
        seen.push(pgid);
        return [];
      },
    });
    const result = await stopOwnedApp(100, deps, 1_000, { identity: { startedAt: 7 }, pgids: [4700] });
    expect([...new Set(seen)].sort()).toEqual([4700, 4800]);
    expect(result.ok).toBe(true);
  });

  it("ties a retry to the identity from before the shutdown, not to the one read afterwards", async () => {
    const { deps, devStops } = fakeClockDeps({
      captureStack: () => ({ identity: { startedAt: 99 }, pgids: [] }),
      stackRecord: () => ({ startedAt: 99 }),
      devStop: (supervisor) => {
        devStops.push(supervisor);
        return 1;
      },
      groupMembers: () => [],
    });
    const result = await stopOwnedApp(100, deps, 1_000, { identity: { startedAt: 7 }, pgids: [4700] });
    expect(devStops).toEqual([50]);
    expect(result.detail).toMatch(/another stack/u);
  });
});

describe("which groups a record yields", () => {
  const dead = () => null;

  it("keeps every recorded service pid, because a detached service's pid is its group, whether or not its leader lookup works", () => {
    const two: DevStackRecord = {
      ...record(4700),
      processes: [
        { name: "api", pid: 4700, startedAt: 1 },
        { name: "app", pid: 4701, startedAt: 2 },
      ],
    };
    expect(stackCaptureFromRecord(two, 1, dead).pgids).toEqual([4700, 4701]);
  });

  it("also keeps the group that the lookup finds, when it differs from the pid, and drops this script's own group", () => {
    const lookup = (pid: number) => (pid === 4700 ? 4750 : 99);
    expect(stackCaptureFromRecord(record(4700), 99, lookup).pgids).toEqual([4700, 4750]);
  });
});
