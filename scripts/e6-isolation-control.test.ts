import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { developmentInstanceIdForWorktree, developmentUserDataName } from "../src/main/development-profile";
import { createDevelopmentServiceSpec } from "./dev-services";
import { resolveDevelopmentAppDataRoot } from "./development-state-paths";
import { isolationProbes } from "./e6-isolation-agent-probes";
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
  untrackedPaths,
  worktreeLeftovers,
} from "./e6-isolation-control";
import { rehearsalRequested, rehearsalTurns, runEnvironment, runVerdict, standInInUse } from "./e6-isolation-rehearsal";
import { forkProcesses } from "./e6-isolation-sampler";
import { exitCodeFor, stepRecord, writtenReport } from "./e6-isolation-verdicts";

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

describe("the processes that the sampler follows", () => {
  const rows = (...list: [number, number, string][]) =>
    list.map(([pid, parent, command]) => ({ pid, parent, command }));
  const seen = new Map([[300, "electron --helper"]]);

  it("keeps a process that it has seen and that left the runner's tree, with its children", () => {
    const now = rows([100, 1, "bun run dev"], [300, 1, "electron --helper"], [301, 300, "node child"], [9, 1, "other"]);
    expect([...forkProcesses(now, 100, 50, seen).keys()].sort()).toEqual([100, 300, 301]);
  });

  it("keeps following it after the runner is gone", () => {
    expect([...forkProcesses(rows([300, 1, "electron --helper"]), 100, 50, seen).keys()]).toEqual([300]);
  });

  it("drops a seen PID that now runs another command, and never takes this script", () => {
    const now = rows([300, 1, "somebody else's program"], [50, 1, "this script"]);
    expect([...forkProcesses(now, 100, 50, new Map([...seen, [50, "this script"]])).keys()]).toEqual([]);
  });
});

describe("an interrupted run whose report cannot be written", () => {
  it("says why on stderr, and still exits 1", async () => {
    const written = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const codes: number[] = [];
    const lifecycle = new RunLifecycle(
      async () => ({ ok: true, detail: "" }),
      async () => [],
    );
    await lifecycle.interrupt(
      "SIGINT",
      () => {
        throw new Error("the disk is full");
      },
      (code) => codes.push(code),
    );
    const text = written.mock.calls.map(([chunk]) => String(chunk)).join("");
    written.mockRestore();
    expect(text).toContain("The report of the interrupted run could not be written: the disk is full");
    expect(codes).toEqual([1]);
  });
});

describe("untracked leftovers in the worktree", () => {
  function repository() {
    const root = mkdtempSync(join(tmpdir(), "e6-leftovers-"));
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
    git("init", "-q");
    writeFileSync(join(root, ".gitignore"), "ignored/\n");
    mkdirSync(join(root, "tracked"));
    writeFileSync(join(root, "tracked", "kept.txt"), "kept\n");
    git("add", "-A");
    return root;
  }
  const put = (root: string, folder: string, name: string) => {
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, name), "x\n");
  };

  it("names a folder that appeared during the run, apart from what was untracked before, and deletes nothing", () => {
    const root = repository();
    put(root, "older", "note.txt");
    const atStart = untrackedPaths(root);
    put(root, ".serena", "project.yml");
    put(root, "tracked", "new file.txt");
    mkdirSync(join(root, "empty-folder"));
    put(root, "ignored", "cache.bin");
    const checked = worktreeLeftovers(atStart, untrackedPaths(root));
    expect(checked.atStart).toEqual(["older/"]);
    expect(checked.newInRun).toEqual([".serena/", "empty-folder/", "tracked/new file.txt"]);
    expect(checked.ok).toBe(false);
    const written = writtenReport(stepRecord("worktree-leftovers", checked.ok, checked.detail), "/Users/e6");
    for (const part of [".serena/", "empty-folder/", "older/", "Nothing was deleted", "does not change the outcome"]) {
      expect(written).toContain(part);
    }
    expect(existsSync(join(root, ".serena", "project.yml"))).toBe(true);
    rmSync(root, { recursive: true, force: true });
  });

  it("is ok when nothing new appeared, and still names what was already untracked", () => {
    const root = repository();
    put(root, ".serena", "project.yml");
    const atStart = untrackedPaths(root);
    put(root, ".serena", "later.yml");
    const checked = worktreeLeftovers(atStart, untrackedPaths(root));
    expect(checked).toMatchObject({ ok: true, atStart: [".serena/"], newInRun: [] });
    expect(checked.detail).toContain("Already untracked at the start: .serena/.");
    expect(checked.detail).toContain("Ignored paths and new files inside those are not shown.");
    rmSync(root, { recursive: true, force: true });
  });

  it("says unknown, never clean, when git cannot list the worktree", () => {
    const root = mkdtempSync(join(tmpdir(), "e6-no-repository-"));
    expect(untrackedPaths(join(root, "missing"))).toBeNull();
    for (const [atStart, atEnd] of [
      [null, []],
      [[], null],
    ] as const) {
      const checked = worktreeLeftovers(atStart === null ? null : [...atStart], atEnd === null ? null : [...atEnd]);
      expect(checked).toMatchObject({ ok: false, newInRun: null });
      expect(checked.detail).toContain("unknown");
    }
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps the step readable with a long list, and names how many more there are", () => {
    const many = Array.from({ length: 40 }, (_, index) => `leftover-folder-number-${index}/`);
    const checked = worktreeLeftovers([], many);
    expect(checked.newInRun).toHaveLength(40);
    expect(checked.detail).toContain("40 new untracked paths");
    expect(checked.detail).toContain("and 35 more");
    expect(checked.detail.length).toBeLessThanOrEqual(400);
  });
});

describe("the rehearsal option", () => {
  const environment = {
    PATH: "/usr/bin",
    ANTHROPIC_API_KEY: "not-a-real-key",
    ANTHROPIC_BASE_URL: "https://elsewhere.invalid",
    CLAUDE_CODE_ENTRYPOINT: "x",
  };
  const overrides = { E6_ISOLATION_RUN: "run-1" };
  const files = { executable: "/tmp/rehearsal/claude", configFolder: "/tmp/rehearsal/config" };

  it("is off without the flag, and on with exactly the flag", () => {
    expect(rehearsalRequested([])).toBe(false);
    expect(rehearsalRequested(["--rehearsal"])).toBe(true);
  });

  it("refuses every other option, so that a mistyped flag never starts a paid run", () => {
    for (const args of [["--rehersal"], ["--rehearsal=true"], ["rehearsal"], ["--rehearsal", "--again"]]) {
      expect(() => rehearsalRequested(args)).toThrow("Nothing was started.");
    }
  });

  it("leaves the app's environment unchanged without the flag", () => {
    expect(runEnvironment(environment, overrides, null)).toEqual(runnerEnvironment(environment, overrides));
  });

  it("points the app at the stand-in, a spare config folder and a closed model address, with no key", () => {
    expect(runEnvironment(environment, overrides, files)).toEqual({
      PATH: "/usr/bin",
      E6_ISOLATION_RUN: "run-1",
      OPENBOT_CLAUDE_PATH: files.executable,
      CLAUDE_CONFIG_DIR: files.configFolder,
      ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
    });
  });

  it("counts the stand-in as in use only once the app has asked it whether it is signed in", () => {
    for (const calls of [[], ["--version"]]) {
      expect(standInInUse(calls)).toMatchObject({ ok: false });
      expect(standInInUse(calls).detail).toContain("Nothing was sent.");
    }
    expect(standInInUse(["--version", "auth status"])).toMatchObject({ ok: true });
  });

  it("expects every message to reach the stand-in: the opening one, ready, and each agent probe", () => {
    const probes = isolationProbes({
      home: "/Users/e6",
      token: "t",
      otherId: "o",
      remaps: [
        { preview: "p", listEntry: "l", name: "n" },
        { preview: "p", listEntry: "l", name: "m" },
      ],
    });
    const all = ["ok", "ready-1", ...Array.from({ length: probes.length * 2 }, (_, index) => `probe-${index}`)];
    expect(all).toHaveLength(12);
    expect(rehearsalTurns(all)).toMatchObject({ ok: true });
    for (const short of [
      [],
      ["ok"],
      ["ok", "ready-1"],
      all.slice(0, 11),
      [...all, "ok"],
      ["ok", ...all.slice(2), "x"],
    ]) {
      expect(rehearsalTurns(short).ok).toBe(false);
    }
    expect(rehearsalTurns(["ok"]).detail).toContain("took 1 of the 12 turns");
  });

  it("can never pass, and ends with its own exit code", () => {
    for (const [passed, outcome] of [
      [true, "passed"],
      [true, "passed with upload untested"],
      [false, "failed"],
    ] as const) {
      expect(runVerdict(true, passed, outcome)).toEqual({ passed: false, outcome: "rehearsal" });
      expect(runVerdict(false, passed, outcome)).toEqual({ passed, outcome });
    }
    expect(exitCodeFor("rehearsal")).toBe(3);
  });
});

describe("the dev launch's profile folder switch", () => {
  const instanceId = developmentInstanceIdForWorktree("/work/launch-check");
  const own = join(resolveDevelopmentAppDataRoot("darwin"), developmentUserDataName("app", instanceId));
  const today = ["dev", "--watch", "--outDir", "out-dev-app", "--entry", join("out-dev-app", "main", "start.js")];
  const launch = (environment: NodeJS.ProcessEnv, service: "app" | "test-client" = "app") =>
    createDevelopmentServiceSpec(service, { OPENBOT_DEV_INSTANCE_ID: instanceId, ...environment }).args;

  it("leaves the arguments exactly as they were when the variable is unset or empty", () => {
    expect(launch({})).toEqual(today);
    expect(launch({ E6_DEV_USER_DATA_DIR: "" })).toEqual(today);
  });

  it("hands Electron the profile folder of this launch's instance after '--'", () => {
    expect(launch({ E6_DEV_USER_DATA_DIR: own })).toEqual([...today, "--", `--user-data-dir=${own}`]);
  });

  it("refuses every other folder, so it can never point the app at other data", () => {
    const other = join(
      resolveDevelopmentAppDataRoot("darwin"),
      developmentUserDataName("app", developmentInstanceIdForWorktree("/work/other")),
    );
    for (const folder of [
      join(resolveDevelopmentAppDataRoot("darwin"), "E6 Code 2"),
      resolveDevelopmentAppDataRoot("darwin"),
      `${own}/..`,
      `${own}/`,
      developmentUserDataName("app", instanceId),
      other,
    ]) {
      expect(() => launch({ E6_DEV_USER_DATA_DIR: folder })).toThrow("Nothing was started.");
    }
    expect(() => launch({ E6_DEV_USER_DATA_DIR: own, OPENBOT_DEV_INSTANCE_ID: "" })).toThrow("Nothing was started.");
  });

  it("never changes the test client", () => {
    expect(launch({ E6_DEV_USER_DATA_DIR: own }, "test-client")).toEqual(launch({}, "test-client"));
  });
});
