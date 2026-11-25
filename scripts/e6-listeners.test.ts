import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { inventoryListeners, type LsofRun, listListeners, mergeListeners, type PidState } from "./e6-listeners";
import { devServiceListenerVerdict, parseListeners } from "./e6-no-upstream-report";

const run = (change: Partial<LsofRun> = {}): LsofRun => ({
  status: 0,
  failed: false,
  output: "",
  stderr: "",
  ...change,
});
const listing = (pid: number, address: string, command = "node"): string => `p${pid}\nc${command}\nn${address}\n`;
const inventory = (pid: number, ...sockets: [string, string][]): string =>
  `p${pid}\ncnode\nfcwd\nn/tmp\n${sockets.map(([name, state], index) => `f${10 + index}\nPTCP\nn${name}\nTST=${state}\nTQR=0\n`).join("")}`;

interface Setup {
  pids?: number[][];
  lsof?: LsofRun[];
  inventories?: Record<number, LsofRun>;
  states?: Record<number, PidState>;
  attempts?: number;
}

function listWith(setup: Setup) {
  const lsofCalls: number[][] = [];
  const inventoryCalls: number[] = [];
  let index = 0;
  const result = listListeners({
    pids: () => setup.pids?.[Math.min(index, setup.pids.length - 1)] ?? [1, 2],
    lsof: (pids) => {
      lsofCalls.push([...pids]);
      const answer = setup.lsof?.[Math.min(index, setup.lsof.length - 1)] ?? run({ status: 1 });
      index += 1;
      return answer;
    },
    inventory: (pid) => {
      inventoryCalls.push(pid);
      return setup.inventories?.[pid] ?? run({ status: 1 });
    },
    pidState: (pid) => setup.states?.[pid] ?? "alive",
    ...(setup.attempts === undefined ? {} : { attempts: setup.attempts }),
  });
  return { result, lsofCalls, inventoryCalls };
}

describe("a listing that lsof answers with exit 0", () => {
  it("is used as it is, and asked once", () => {
    const { result, lsofCalls, inventoryCalls } = listWith({ lsof: [run({ output: listing(1, "127.0.0.1:3100") })] });
    expect(result).toMatchObject({ status: 0, method: "listing", attempts: 1 });
    expect(lsofCalls).toHaveLength(1);
    expect(inventoryCalls).toEqual([]);
  });

  it("reads the process tree again for each attempt, and records every attempt with its stderr", () => {
    const { result, lsofCalls } = listWith({
      pids: [
        [1, 2, 3],
        [1, 2, 4],
      ],
      lsof: [
        run({ status: 1, stderr: "lsof: WARNING: can't stat() fuse file system" }),
        run({ output: listing(1, "127.0.0.1:3100") }),
      ],
    });
    expect(lsofCalls).toEqual([
      [1, 2, 3],
      [1, 2, 4],
    ]);
    expect(result.log[0]).toMatch(/attempt 1: exit 1, 3 processes asked for.*can't stat/u);
    expect(result.log[1]).toMatch(/attempt 2: exit 0, 3 processes asked for|attempt 2: exit 0/u);
  });
});

describe("an exit 1 that stays: the per-pid inventory decides, never the exit status or an unrelated dead pid", () => {
  const alive = { 1: "alive", 2: "alive" } as const;

  it("passes when every live pid has a successful inventory, and takes the listeners from the inventories", () => {
    const { result, inventoryCalls } = listWith({
      pids: [[1, 2, 3]],
      lsof: [run({ status: 1 })],
      states: { 1: "alive", 2: "alive", 3: "gone" },
      inventories: {
        1: run({
          output: inventory(1, ["127.0.0.1:3100", "LISTEN"], ["127.0.0.1:50000->127.0.0.1:3100", "ESTABLISHED"]),
        }),
        2: run({ output: inventory(2) }),
      },
    });
    expect(result).toMatchObject({ status: 0, method: "inventory", unverified: [] });
    expect(inventoryCalls).toEqual([1, 2]);
    expect(parseListeners(result.output).map((item) => `${item.pid}:${item.port}`)).toEqual(["1:3100"]);
    expect(result.log.join(" ")).toMatch(/pid 3 is gone/u);
  });

  it("fails when a dead pid is next to partial output that leaves out a live pid whose inventory cannot be read", () => {
    const { result } = listWith({
      pids: [[1, 2, 3]],
      lsof: [run({ status: 1, output: listing(1, "127.0.0.1:3100") })],
      states: { ...alive, 3: "gone" },
      inventories: { 1: run({ output: inventory(1, ["127.0.0.1:3100", "LISTEN"]) }), 2: run({ status: 1 }) },
    });
    expect(result.status).toBe(1);
    expect(result.unverified).toEqual([2]);
  });

  it("fails when a live pid's inventory exits 0 but does not name that pid", () => {
    const { result } = listWith({
      lsof: [run({ status: 1 })],
      inventories: { 1: run({ output: inventory(1) }), 2: run({ output: "" }) },
    });
    expect(result.status).toBe(1);
    expect(result.unverified).toEqual([2]);
  });

  it("fails on a pid that is alive but not ours to inspect (EPERM), without asking lsof about it", () => {
    const { result, inventoryCalls } = listWith({
      lsof: [run({ status: 1 })],
      states: { 1: "alive", 2: "unknown" },
      inventories: { 1: run({ output: inventory(1) }) },
    });
    expect(result.status).toBe(1);
    expect(result.unverified).toEqual([2]);
    expect(inventoryCalls).toEqual([1]);
    expect(result.log.join(" ")).toMatch(/pid 2.*cannot be inspected/u);
  });

  it("skips a pid only when it is confirmed gone, also when its inventory failed because it exited meanwhile", () => {
    let calls = 0;
    const result = listListeners({
      pids: () => [1, 2],
      lsof: () => run({ status: 1 }),
      inventory: (pid) => (pid === 1 ? run({ output: inventory(1) }) : run({ status: 1 })),
      pidState: (pid) => (pid === 2 ? (calls++ === 0 ? "alive" : "gone") : "alive"),
    });
    expect(result.status).toBe(0);
    expect(result.log.join(" ")).toMatch(/pid 2 .*gone/u);
  });

  it("fails when an inventory shows a listener on every interface or a LAN address, and carries it into the verdict", () => {
    for (const name of ["*:3100", "0.0.0.0:3100", "192.168.1.20:3101", "[::]:3100"]) {
      const { result } = listWith({
        lsof: [run({ status: 1 })],
        inventories: { 1: run({ output: inventory(1, [name, "LISTEN"]) }), 2: run({ output: inventory(2) }) },
      });
      const listeners = mergeListeners(result.output, result.outputs, parseListeners);
      expect(
        listeners.map((item) => item.scope),
        name,
      ).not.toEqual(["loopback"]);
      expect(
        devServiceListenerVerdict({ status: result.status, failed: result.failed, output: result.output }, listeners)
          .ok,
        name,
      ).toBe(false);
    }
  });

  it("does not count a connected socket or a listener's closed state as a listener", () => {
    const text = inventory(1, ["127.0.0.1:50000->127.0.0.1:3100", "ESTABLISHED"], ["*:9999", "CLOSED"]);
    expect(inventoryListeners(text)).toEqual([]);
  });

  it("never turns the status of a filtered listing into success on its own: no inventory path, no pass", () => {
    const { result } = listWith({ lsof: [run({ status: 1 })], pids: [[]] });
    expect(result.status).not.toBe(0);
  });

  it("does not use the inventory for another failure than an exit 1, or when lsof could not start", () => {
    const failedStart = listWith({ lsof: [run({ status: null, failed: true })] });
    expect(failedStart.result).toMatchObject({ failed: true, attempts: 1 });
    expect(failedStart.inventoryCalls).toEqual([]);
    const two = listWith({ lsof: [run({ status: 2 })] });
    expect(two.result.status).toBe(2);
    expect(two.inventoryCalls).toEqual([]);
  });
});

describe("an off-loopback listener seen in any attempt fails the listing, even when a later attempt is clean", () => {
  it("is kept from the earlier attempt and merged into the final listeners", () => {
    const { result } = listWith({
      lsof: [
        run({ status: 1, output: listing(1, "*:3100") }),
        run({ status: 0, output: listing(1, "127.0.0.1:3100") }),
      ],
    });
    expect(result.status).toBe(0);
    const listeners = mergeListeners(result.output, result.outputs, parseListeners);
    expect(listeners.some((item) => item.scope === "all interfaces")).toBe(true);
    expect(devServiceListenerVerdict({ status: 0, failed: false, output: result.output }, listeners).ok).toBe(false);
  });

  it("does not double-count a socket that every attempt reported", () => {
    const text = listing(1, "127.0.0.1:3100");
    const listeners = mergeListeners(text, [text, text], parseListeners);
    expect(listeners).toHaveLength(1);
  });
});

describe("the fields of an inventory", () => {
  it("name only TCP sockets in LISTEN state, with their address and port", () => {
    const text = inventory(
      7,
      ["127.0.0.1:3100", "LISTEN"],
      ["[::1]:9229", "LISTEN"],
      ["127.0.0.1:1->127.0.0.1:2", "ESTABLISHED"],
    );
    expect(inventoryListeners(text).map((item) => item.name)).toEqual(["127.0.0.1:3100", "[::1]:9229"]);
  });

  it("keep the command of the process", () => {
    expect(inventoryListeners(inventory(7, ["127.0.0.1:3100", "LISTEN"]))[0]?.command).toBe("node");
  });
});

const lsofAvailable = spawnSync("lsof", ["-v"], { encoding: "utf8" }).error === undefined;

describe.skipIf(!lsofAvailable)("the real lsof, on a socket that this test process listens on", () => {
  it("names the listener in a per-pid inventory, with its state taken from the fields", async () => {
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      const run = spawnSync("lsof", ["-nP", "-p", String(process.pid), "-T", "s", "-F", "pcfPTn"], {
        encoding: "utf8",
      });
      expect(run.status).toBe(0);
      expect(run.stdout.split("\n")).toContain(`p${process.pid}`);
      const mine = inventoryListeners(run.stdout).filter((item) => item.pid === process.pid);
      expect(mine.map((item) => item.name)).toContain(`127.0.0.1:${port}`);
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it("exits 1 with nothing for a pid that is gone, which only the process table can tell from one that is not ours", () => {
    const run = spawnSync("lsof", ["-nP", "-p", "999999", "-T", "s", "-F", "pcfPTn"], { encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
  });
});

describe("the diagnostics of every lsof run are kept, so an exit-0 scan can be audited", () => {
  const warning = "lsof: WARNING: can't stat() apfs file system /System/Volumes/Data/home";

  it("keeps the stderr of an exit-0 scan, in full, beside what was asked and what came back", () => {
    const { result } = listWith({
      pids: [[1, 2, 3]],
      lsof: [run({ output: listing(1, "127.0.0.1:3100"), stderr: warning })],
    });
    expect(result.status).toBe(0);
    expect(result.runs).toEqual([
      {
        kind: "listing",
        attempt: 1,
        pids: [1, 2, 3],
        status: 0,
        failed: false,
        outputBytes: listing(1, "127.0.0.1:3100").length,
        stderr: warning,
      },
    ]);
  });

  it("keeps every attempt and every inventory run, with the stderr of each", () => {
    const { result } = listWith({
      pids: [[1, 2]],
      lsof: [
        run({ status: 1, stderr: "first" }),
        run({ status: 1, stderr: "second" }),
        run({ status: 1, stderr: "third" }),
      ],
      inventories: {
        1: run({ output: inventory(1), stderr: "inventory one" }),
        2: run({ output: inventory(2), stderr: "inventory two" }),
      },
    });
    expect(result.runs.map((entry) => [entry.kind, entry.stderr])).toEqual([
      ["listing", "first"],
      ["listing", "second"],
      ["listing", "third"],
      ["inventory", "inventory one"],
      ["inventory", "inventory two"],
    ]);
    expect(result.runs.filter((entry) => entry.kind === "inventory").map((entry) => entry.pids)).toEqual([[1], [2]]);
  });

  it("keeps the stderr of an inventory that was not usable", () => {
    const { result } = listWith({
      pids: [[1]],
      lsof: [run({ status: 1 })],
      inventories: { 1: run({ status: 1, stderr: "lsof: no permission" }) },
    });
    expect(result.unverified).toEqual([1]);
    expect(result.runs.at(-1)).toMatchObject({ kind: "inventory", status: 1, stderr: "lsof: no permission" });
  });

  it("limits a runaway stderr, and says it was cut", () => {
    const { result } = listWith({ lsof: [run({ output: listing(1, "127.0.0.1:3100"), stderr: "x".repeat(20_000) })] });
    const kept = result.runs[0]?.stderr ?? "";
    expect(kept.length).toBeLessThan(5_000);
    expect(kept).toMatch(/\[cut\]$/u);
  });
});
