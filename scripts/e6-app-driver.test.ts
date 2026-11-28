import { spawn } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import {
  pidState,
  processGroupMembers,
  processGroupOf,
  sendAfterTurnsEnd,
  type TurnStatus,
  turnStatus,
  waitForCompletedReply,
} from "./e6-app-driver";

describe("the members of a process group, read with ps", () => {
  it("lists a real group's processes, and none once the group is gone", async () => {
    const child = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
    const pid = child.pid ?? 0;
    try {
      expect(processGroupOf(pid)).toBe(pid);
      await vi.waitFor(() => expect(processGroupMembers(pid)).toContain(pid));
    } finally {
      process.kill(-pid, "SIGKILL");
    }
    await vi.waitFor(() => expect(processGroupMembers(pid)).toEqual([]));
  });

  it("is unknown, never empty, when ps cannot be run, exits non-zero or prints nothing", () => {
    expect(processGroupMembers(5, () => ({ status: null, stdout: "", error: new Error("spawn ps ENOENT") }))).toBe(
      "unknown",
    );
    expect(processGroupMembers(5, () => ({ status: 1, stdout: "  5   5 S\n" }))).toBe("unknown");
    expect(processGroupMembers(5, () => ({ status: 0, stdout: "  \n" }))).toBe("unknown");
  });

  it("leaves out a zombie, which has exited and only waits to be collected", () => {
    const table = "  10   5 S\n  11   5 Z\n  12   5 R+\n  13   6 S\n";
    expect(processGroupMembers(5, () => ({ status: 0, stdout: table }))).toEqual([10, 12]);
  });

  it("skips a line it cannot read instead of counting it", () => {
    expect(processGroupMembers(5, () => ({ status: 0, stdout: "garbage\n  10   5 S\n" }))).toEqual([10]);
  });
});

describe("what kill(pid, 0) says about a process", () => {
  it("is alive for this process, gone for a pid that does not exist, and unknown for one that is not ours (EPERM)", () => {
    expect(pidState(process.pid)).toBe("alive");
    expect(pidState(999_999)).toBe("gone");
    expect(pidState(1)).toBe("unknown");
  });
});

const read = (value: unknown) => ({ ok: true as const, value });
const delivery = (status: string) => ({ id: `d-${status}`, status, turnId: null });
const queue = (...statuses: string[]) => read({ agentId: "agent-1", deliveries: statuses.map(delivery) });
const openingReply = { author: "assistant", turnId: "t-open", text: "ok" };
const page = (activeTurnId: string | null, messages: object[] = [openingReply]) =>
  read({ agentId: "agent-1", activeTurnId, messages });
const OPEN_TURN = "no turn is active and the conversation has the agent's turn";

describe("whether the agent's opening turn has ended, from the app's own queue and conversation", () => {
  it("has ended when every message is finished and no turn is active", () => {
    expect(turnStatus(queue("completed"), page(null))).toEqual({
      ended: true,
      detail: `every listed message is finished (completed), ${OPEN_TURN}`,
    });
  });

  it("counts a turn that ended as failed as ended, and says so", () => {
    expect(turnStatus(queue("failed"), page(null))).toMatchObject({ ended: true });
    expect(turnStatus(queue("failed"), page(null)).detail).toContain("(failed)");
  });

  it("has not ended while a turn is active", () => {
    expect(turnStatus(queue("completed"), page("turn-1"))).toEqual({ ended: false, detail: "a turn is still active" });
  });

  it("has not ended while a message waits or runs, although no turn is reported active", () => {
    for (const status of ["queued", "starting", "running"]) {
      expect(turnStatus(queue(status), page(null))).toEqual({ ended: false, detail: `a message is still ${status}` });
    }
    expect(turnStatus(queue("completed", "queued"), page(null)).ended).toBe(false);
  });

  it("needs no listed message, and holds on a status it does not know", () => {
    expect(turnStatus(queue(), page(null))).toEqual({
      ended: true,
      detail: `the opening message is no longer pending, ${OPEN_TURN}`,
    });
    expect(turnStatus(queue("paused"), page(null))).toEqual({ ended: false, detail: "a message is still paused" });
  });

  it("has not ended while the queue reports the opening message as pending, or when that flag cannot be read", () => {
    expect(turnStatus(read({ deliveries: [], welcome: true }), page(null))).toEqual({
      ended: false,
      detail: "the opening message is still pending",
    });
    for (const welcome of [false, "yes", null]) {
      expect(turnStatus(read({ deliveries: [], welcome }), page(null))).toEqual({
        ended: false,
        detail: "the queue's welcome flag cannot be read",
      });
    }
  });

  it("has not ended until the conversation holds a message from the agent with a turn ID", () => {
    for (const messages of [
      [],
      [{ author: "user", turnId: "t-open" }],
      [{ author: "assistant" }],
      [{ author: "assistant", turnId: null }],
    ]) {
      expect(turnStatus(queue(), page(null, messages))).toEqual({
        ended: false,
        detail: "no message from the agent with a turn ID is in the conversation yet",
      });
    }
    expect(turnStatus(queue(), read({ activeTurnId: null }))).toEqual({
      ended: false,
      detail: "the conversation has no message list",
    });
  });

  it("has not ended when a status cannot be read, and says which one", () => {
    const broken = { ok: false as const, text: "the page is gone" };
    for (const [first, second, reason] of [
      [broken, page(null), "the agent's queue could not be read: the page is gone"],
      [queue("completed"), broken, "the conversation could not be read: the page is gone"],
      [read({}), page(null), "the agent's queue has no message list"],
      [read({ deliveries: [{}] }), page(null), "a message is still without a status"],
      [queue("completed"), read({}), "the conversation reports no turn state"],
    ] as const) {
      expect(turnStatus(first, second)).toEqual({ ended: false, detail: reason });
    }
  });
});

describe("the ready message waits for the opening turn", () => {
  function gate(statuses: TurnStatus[]) {
    let clock = 0;
    let reads = 0;
    const events: string[] = [];
    return {
      events,
      run: (timeoutMs = 10_000) =>
        sendAfterTurnsEnd({
          read: async () => {
            const status = statuses[Math.min(reads, statuses.length - 1)] ?? { ended: false, detail: "none" };
            reads += 1;
            events.push(status.detail);
            return status;
          },
          send: async () => {
            events.push("sent");
            return "receipt";
          },
          sleep: async (milliseconds) => {
            clock += milliseconds;
          },
          now: () => clock,
          timeoutMs,
          pollMs: 1_000,
        }),
    };
  }
  const active = { ended: false, detail: "a turn is still active" };
  const over = { ended: true, detail: "ended" };

  it("is held while a turn is active, and sent once it has ended", async () => {
    const waiting = gate([active, active, over]);
    expect(await waiting.run()).toEqual({ sent: true, result: "receipt", status: "ended" });
    expect(waiting.events).toEqual(["a turn is still active", "a turn is still active", "ended", "sent"]);
  });

  it("is never sent when the turn does not end within the time limit, and gives the last reason", async () => {
    const stuck = gate([active]);
    expect(await stuck.run(3_000)).toEqual({ sent: false, status: "a turn is still active" });
    expect(stuck.events).not.toContain("sent");
    expect(stuck.events).toHaveLength(4);
  });

  it("is never sent while the status cannot be read", async () => {
    const unread = gate([{ ended: false, detail: "the agent's queue could not be read: x" }]);
    expect(await unread.run(2_000)).toMatchObject({ sent: false });
    expect(unread.events).not.toContain("sent");
  });
});

describe("the wait for a reply never takes an unreadable conversation for an idle one", () => {
  const messages = [{ author: "assistant", text: "marker-1", turnId: "t-1" }];
  const withReply = (activeTurnId: string | null) => ({ agentId: "agent-1", activeTurnId, messages });
  const lost = new Error("the page is gone");
  function wait(reads: readonly (object | null | Error)[]) {
    let clock = 0;
    let count = 0;
    return {
      reads: () => count,
      waitedMs: () => clock,
      run: () =>
        waitForCompletedReply(
          {
            evaluate: async () => {
              const next = reads[Math.min(count, reads.length - 1)] ?? null;
              count += 1;
              if (next instanceof Error) throw next;
              return next;
            },
          },
          "agent-1",
          "marker-1",
          10_000,
          {
            sleep: async (milliseconds) => {
              clock += milliseconds;
            },
            now: () => clock,
          },
        ),
    };
  }

  it("keeps waiting after a failed read during an active turn, until a read shows no active turn", async () => {
    const waiting = wait([withReply("t-1"), lost, lost, withReply(null)]);
    expect(await waiting.run()).toEqual({ completed: true });
    expect(waiting.reads()).toBe(4);
  });

  it("is not completed when every later read fails, after the same 15 polls", async () => {
    const waiting = wait([withReply("t-1"), lost]);
    expect(await waiting.run()).toEqual({ completed: false });
    expect(waiting.reads()).toBe(16);
    expect(waiting.waitedMs()).toBe(30_000);
  });

  it("never completes on a page whose turn state or message list cannot be read", async () => {
    for (const broken of [
      { messages },
      { activeTurnId: 7, messages },
      { activeTurnId: null },
      { activeTurnId: null, messages: "none" },
      null,
    ]) {
      expect(await wait([withReply("t-1"), broken]).run()).toEqual({ completed: false });
    }
  });

  it("does not take the reply from a first page without a turn state", async () => {
    const waiting = wait([{ messages }]);
    expect(await waiting.run()).toBeNull();
    expect(waiting.waitedMs()).toBe(10_000);
  });

  it("still finds the reply when reads fail before it, and gives up when none succeeds", async () => {
    expect(await wait([lost, lost, withReply(null)]).run()).toEqual({ completed: true });
    expect(await wait([lost]).run()).toBeNull();
  });
});
