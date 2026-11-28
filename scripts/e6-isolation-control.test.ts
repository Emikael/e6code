import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertPlainFolder,
  chainBelow,
  type InterruptReport,
  isDescendant,
  isForkProfileName,
  OwnershipError,
  ownershipGate,
  type ProcessRow,
  RunLifecycle,
  requireOwnership,
  runnerEnvironment,
} from "./e6-isolation-control";

const ROOT = "/work/e6code-wt/eng-342";
const rows: ProcessRow[] = [
  { pid: 100, parent: 1, command: "node run-script" },
  { pid: 200, parent: 100, command: "bun run dev" },
  { pid: 300, parent: 200, command: "bun scripts/dev-stack.ts" },
  { pid: 400, parent: 300, command: "Electron main" },
  { pid: 900, parent: 1, command: "Electron foreign" },
  { pid: 950, parent: 1, command: "bun run dev" },
];

const base = {
  rows,
  ownPid: 100,
  runnerPid: 200,
  instancePid: 400,
  instanceProjectRoot: ROOT,
  projectRoot: ROOT,
  tokenSeen: true,
};

describe("ownershipGate", () => {
  it("allows the runner this script started, its descendant app and the run token", () => {
    expect(ownershipGate(base)).toEqual({ allowed: true, reasons: [] });
  });

  it("refuses a foreign app that is not a descendant of the runner", () => {
    const gate = ownershipGate({ ...base, instancePid: 900 });
    expect(gate.allowed).toBe(false);
    expect(gate.reasons.join(" ")).toContain("not a descendant");
  });

  it("refuses a runner that this script did not start", () => {
    const gate = ownershipGate({ ...base, runnerPid: 950, instancePid: 950 });
    expect(gate.allowed).toBe(false);
    expect(gate.reasons.join(" ")).toContain('not a "bun run dev" runner that this script started');
  });

  it("refuses a PID that is not in the process list", () => {
    expect(ownershipGate({ ...base, runnerPid: 777 }).allowed).toBe(false);
  });

  it("refuses when the run token is missing", () => {
    const gate = ownershipGate({ ...base, tokenSeen: false });
    expect(gate.allowed).toBe(false);
    expect(gate.reasons.join(" ")).toContain("token");
  });

  it("refuses an app of another project folder", () => {
    expect(ownershipGate({ ...base, instanceProjectRoot: "/elsewhere" }).allowed).toBe(false);
  });

  it("throws before any driving when a check fails, and returns the gate when it passes", () => {
    expect(requireOwnership(base).allowed).toBe(true);
    expect(() => requireOwnership({ ...base, tokenSeen: false })).toThrow(OwnershipError);
  });
});

describe("process tree helpers", () => {
  it("finds descendants and the chain below the runner", () => {
    expect(isDescendant(400, 200, rows)).toBe(true);
    expect(isDescendant(900, 200, rows)).toBe(false);
    expect(chainBelow(400, 200, rows)).toEqual([400, 300]);
    expect(chainBelow(900, 200, rows)).toBeNull();
  });
});

describe("RunLifecycle", () => {
  function setup(options: { stopThrows?: boolean; stopOk?: boolean; cleanupThrows?: boolean } = {}) {
    const calls: string[] = [];
    const lifecycle = new RunLifecycle(
      async () => {
        calls.push("stop");
        if (options.stopThrows) throw new Error("kill failed");
        return { ok: options.stopOk ?? true, detail: "stopped" };
      },
      async () => {
        calls.push("cleanup");
        if (options.cleanupThrows) throw new Error("rm failed");
        return [];
      },
    );
    return { calls, lifecycle };
  }

  it("runs cleanup even when stopping throws, and records the stop error", async () => {
    const { calls, lifecycle } = setup({ stopThrows: true });
    const result = await lifecycle.finish();
    expect(calls).toEqual(["stop", "cleanup"]);
    expect(result.stop.ok).toBe(false);
    expect(result.stop.error).toBe("kill failed");
  });

  it("runs cleanup when stopping reports failure", async () => {
    const { calls, lifecycle } = setup({ stopOk: false });
    const result = await lifecycle.finish();
    expect(calls).toEqual(["stop", "cleanup"]);
    expect(result.stop.ok).toBe(false);
  });

  it("turns a cleanup crash into a problem instead of throwing", async () => {
    const { lifecycle } = setup({ cleanupThrows: true });
    const result = await lifecycle.finish();
    expect(result.cleanupProblems).toEqual(["The cleanup threw: rm failed"]);
  });

  it("stops and cleans once even when called twice at the same time", async () => {
    const { calls, lifecycle } = setup();
    await Promise.all([lifecycle.finish(), lifecycle.finish()]);
    expect(calls).toEqual(["stop", "cleanup"]);
  });

  it("on interrupt stops, cleans, writes the report, then exits 1, in that order", async () => {
    const { calls, lifecycle } = setup();
    let written: InterruptReport | null = null;
    await lifecycle.interrupt(
      "SIGINT",
      (report) => {
        calls.push("report");
        written = report;
      },
      (code) => calls.push(`exit ${code}`),
    );
    expect(calls).toEqual(["stop", "cleanup", "report", "exit 1"]);
    expect(written).toMatchObject({ signal: "SIGINT", stop: { ok: true }, cleanupProblems: [] });
  });

  it("on interrupt still cleans, reports and exits 1 when the stop throws", async () => {
    const { calls, lifecycle } = setup({ stopThrows: true });
    await lifecycle.interrupt(
      "SIGTERM",
      () => {
        calls.push("report");
      },
      (code) => calls.push(`exit ${code}`),
    );
    expect(calls).toEqual(["stop", "cleanup", "report", "exit 1"]);
  });

  it("on interrupt exits 1 even when writing the report throws", async () => {
    const { calls, lifecycle } = setup();
    await lifecycle.interrupt(
      "SIGINT",
      () => {
        throw new Error("disk full");
      },
      (code) => calls.push(`exit ${code}`),
    );
    expect(calls).toEqual(["stop", "cleanup", "exit 1"]);
  });
});

describe("profile name", () => {
  it("accepts only a plain E6 Code 2 Dev profile folder name", () => {
    expect(isForkProfileName("E6 Code 2 Dev wt-abc123")).toBe(true);
    expect(isForkProfileName("E6 Code 2 Dev")).toBe(true);
    expect(isForkProfileName("OpenBot")).toBe(false);
    expect(isForkProfileName("E6 Code 2 Dev/../OpenBot")).toBe(false);
    expect(isForkProfileName("E6 Code 2 Dev\\x")).toBe(false);
    expect(isForkProfileName("../E6 Code 2 Dev")).toBe(false);
    expect(isForkProfileName("")).toBe(false);
  });
});

describe("assertPlainFolder", () => {
  function temporary(): string {
    return mkdtempSync(join(tmpdir(), "e6-control-"));
  }

  it("accepts a real folder and a missing path", () => {
    const base = temporary();
    try {
      mkdirSync(join(base, "E6"));
      expect(() => assertPlainFolder(join(base, "E6"))).not.toThrow();
      expect(() => assertPlainFolder(join(base, "missing"))).not.toThrow();
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("refuses a link and a file", () => {
    const base = temporary();
    try {
      mkdirSync(join(base, "target"));
      symlinkSync(join(base, "target"), join(base, "E6-link"));
      writeFileSync(join(base, "E6-file"), "x");
      expect(() => assertPlainFolder(join(base, "E6-link"))).toThrow("is a link");
      expect(() => assertPlainFolder(join(base, "E6-file"))).toThrow("not a folder");
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

describe("the environment of the app that the run starts", () => {
  it("drops the settings of the agent that started the script, and keeps the rest", () => {
    const environment = {
      PATH: "/bin",
      HOME: "/Users/e6",
      CLAUDECODE: "1",
      CLAUDE_CODE_ENTRYPOINT: "cli",
      CLAUDE_CONFIG_DIR: "/elsewhere",
      AI_AGENT: "agent",
    };
    expect(runnerEnvironment(environment, { E6_ISOLATION_RUN: "run-1" })).toEqual({
      PATH: "/bin",
      HOME: "/Users/e6",
      E6_ISOLATION_RUN: "run-1",
    });
  });
});
