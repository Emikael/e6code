import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { developmentInstanceIdForWorktree, developmentUserDataName } from "../src/main/development-profile";
import { providerRuntimeRoot } from "../src/main/provider-runtime-manager";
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
import {
  guardedPage,
  otherClaudePrograms,
  REHEARSAL_LIMITS,
  rehearsalAfter,
  rehearsalBinding,
  rehearsalRequested,
  rehearsalTurns,
  removeRehearsalWorkspace,
  runEnvironment,
  runVerdict,
  standInProof,
  startBarrier,
} from "./e6-isolation-rehearsal";
import { forkProcesses } from "./e6-isolation-sampler";
import { exitCodeFor, redactDiagnostic, stepRecord, writtenReport } from "./e6-isolation-verdicts";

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
    E6_DEV_USER_DATA_DIR: "/somewhere/else",
  };
  const overrides = { E6_ISOLATION_RUN: "run-1" };
  const instanceId = developmentInstanceIdForWorktree("/work/rehearsal-env");
  const userDataDir = join(resolveDevelopmentAppDataRoot("darwin"), developmentUserDataName("app", instanceId));
  const files = {
    executable: "/tmp/rehearsal/claude",
    configFolder: "/tmp/rehearsal/config",
    profile: { userDataDir, env: { OPENBOT_DEV_INSTANCE_ID: instanceId, OPENBOT_DEV_SKIP_SEED: "1" } },
  };

  it("is off without the flag, and on with exactly the flag", () => {
    expect(rehearsalRequested([])).toBe(false);
    expect(rehearsalRequested(["--rehearsal"])).toBe(true);
  });

  it("refuses every other option, so that a mistyped flag never starts a paid run", () => {
    for (const args of [["--rehersal"], ["--rehearsal=true"], ["rehearsal"], ["--rehearsal", "--again"]]) {
      expect(() => rehearsalRequested(args)).toThrow("Nothing was started.");
    }
  });

  it("never passes an inherited profile folder switch to the app, so a paid run keeps its own profile", () => {
    const rest = Object.fromEntries(Object.entries(environment).filter(([name]) => name !== "E6_DEV_USER_DATA_DIR"));
    expect(runEnvironment(environment, overrides, null)).toEqual(runnerEnvironment(rest, overrides));
  });

  it("points the app at the stand-in and its own new profile, with no key and a closed model address", () => {
    expect(runEnvironment(environment, overrides, files)).toEqual({
      PATH: "/usr/bin",
      E6_ISOLATION_RUN: "run-1",
      OPENBOT_CLAUDE_PATH: files.executable,
      CLAUDE_CONFIG_DIR: files.configFolder,
      ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
      OPENBOT_DEV_INSTANCE_ID: instanceId,
      OPENBOT_DEV_SKIP_SEED: "1",
      E6_DEV_USER_DATA_DIR: userDataDir,
    });
  });

  it("makes the real launcher put that profile folder on the app's command line", () => {
    expect(createDevelopmentServiceSpec("app", runEnvironment(environment, overrides, files)).args.slice(-2)).toEqual([
      "--",
      `--user-data-dir=${userDataDir}`,
    ]);
  });

  describe("the barrier: no Claude in the folder the app downloads it to", () => {
    const profile = () => mkdtempSync(join(tmpdir(), "e6-barrier-"));
    const put = (root: string, ...parts: string[]) => {
      mkdirSync(join(root, ...parts.slice(0, -1)), { recursive: true });
      writeFileSync(join(root, ...parts), "#!/bin/sh\n");
    };

    it("looks where the app itself looks when it gets that profile folder", () => {
      expect(providerRuntimeRoot({ appData: "/app-data", userDataOverride: userDataDir })).toBe(
        join(userDataDir, "provider-runtimes"),
      );
    });

    it("refuses to start while a real copy is there, at any version", () => {
      for (const version of ["2.1.332", "0.0.1"]) {
        const root = profile();
        put(root, "provider-runtimes", "claude", "darwin-arm64", version, "bin", "claude");
        const barrier = startBarrier(root);
        expect(barrier.ok).toBe(false);
        expect(barrier.detail).toContain("Nothing was started.");
        rmSync(root, { recursive: true, force: true });
      }
    });

    it("refuses a linked or unreadable download folder", () => {
      const linked = profile();
      const elsewhere = profile();
      put(elsewhere, "claude", "bin", "claude");
      symlinkSync(elsewhere, join(linked, "provider-runtimes"));
      const unreadable = profile();
      put(unreadable, "provider-runtimes", "claude");
      for (const root of [linked, unreadable]) expect(startBarrier(root).ok).toBe(false);
      for (const root of [linked, elsewhere, unreadable]) rmSync(root, { recursive: true, force: true });
    });

    it("opens for an empty profile, also once the app has downloaded another tool there", () => {
      const root = profile();
      expect(startBarrier(root).ok).toBe(true);
      put(root, "provider-runtimes", "bun", "darwin-arm64", "1.0.0", "bin", "bun");
      mkdirSync(join(root, "provider-runtimes", "claude"));
      expect(startBarrier(root).ok).toBe(true);
      rmSync(root, { recursive: true, force: true });
    });
  });

  describe("the proof before every send", () => {
    const standIn = { version: "9999.0.0", cliSource: "system", email: "stand-in@example.invalid" };
    const good: Parameters<typeof rehearsalBinding>[0] = {
      appCommand: `/x/Electron out-dev-app/main/start.js --user-data-dir=${userDataDir} --remote-debugging-port=9333`,
      appHasStandInVariable: true,
      copies: [],
      claude: standIn,
    };

    it("holds when the app has the profile, the stand-in, no copy, and reports the stand-in itself", () => {
      expect(rehearsalBinding(good, userDataDir)).toMatchObject({
        ok: true,
        detail: expect.stringContaining("9999.0.0"),
      });
    });

    it("fails on each missing part, and names it", () => {
      const cases: [Partial<Parameters<typeof rehearsalBinding>[0]>, string][] = [
        [{ appCommand: "/x/Electron out-dev-app/main/start.js" }, "command line"],
        [{ appCommand: `/x/Electron --user-data-dir=${userDataDir}-other` }, "command line"],
        [{ appCommand: `/x/Electron --user-data-dir=${userDataDir}/..` }, "command line"],
        [{ appCommand: null }, "command line"],
        [{ appHasStandInVariable: false }, "environment"],
        [{ copies: ["darwin-arm64"] }, "a Claude copy"],
        [{ copies: "unreadable" as const }, "cannot be read"],
        [{ claude: null }, "does not report the stand-in"],
        [{ claude: { ...standIn, version: "2.1.332", cliSource: "managed" } }, "does not report"],
        [{ claude: { version: "2.1.332", cliSource: "system", email: "stand-in@example.invalid" } }, "does not report"],
        [
          { claude: { version: "9999.0.0", cliSource: "managed", email: "stand-in@example.invalid" } },
          "does not report",
        ],
        [{ claude: { version: "9999.0.0", cliSource: "system", email: "someone@example.com" } }, "does not report"],
      ];
      for (const [broken, reason] of cases) {
        const judged = rehearsalBinding({ ...good, ...broken }, userDataDir);
        expect(judged.ok).toBe(false);
        expect(judged.detail).toContain(reason);
        expect(judged.detail).toContain("Nothing was sent.");
        expect(judged.detail).not.toContain("someone@");
      }
    });

    it("reads the app's own process, not the build tool that the dev launch records as the app", async () => {
      const profileSwitch = `--user-data-dir=${userDataDir}`;
      const asked: number[] = [];
      const proofWith = (appCommand: string, appPid: number | null) =>
        standInProof(
          {
            appPid: async () => appPid,
            processes: () => [
              { pid: 10, parent: 1, command: `node electron-vite dev -- ${profileSwitch}` },
              { pid: 20, parent: 10, command: appCommand },
            ],
            environmentHas: (pid, needle) => {
              asked.push(pid);
              return needle === `OPENBOT_CLAUDE_PATH=${files.executable}`;
            },
            copies: () => [],
            status: async () => ({
              ok: true,
              value: { providers: [{ id: "claude", ...standIn }] },
            }),
          },
          { ...files, profile: { userDataDir, env: {} } },
        )();
      expect(await proofWith(`/x/Electron out-dev-app/main/start.js ${profileSwitch}`, 20)).toMatchObject({ ok: true });
      expect(asked).toEqual([20]);
      expect((await proofWith("/x/Electron out-dev-app/main/start.js", 20)).detail).toContain("command line");
      for (const missing of [null, 99]) {
        expect((await proofWith(`/x/Electron ${profileSwitch}`, missing)).ok).toBe(false);
      }
    });

    it("runs before every message and every new agent, and stops them when it fails", async () => {
      const forwarded: string[] = [];
      let proofs = 0;
      let ok = true;
      const page = guardedPage(
        {
          evaluate: async (expression: string) => {
            forwarded.push(expression);
          },
        },
        async () => {
          proofs += 1;
          return { ok, detail: "The proof failed. Nothing was sent." };
        },
      );
      const sends = ["window.openbot.agent.createAgent({})", "window.openbot.agent.sendMessage({})"];
      for (const expression of [...sends, ...sends, "window.openbot.agent.listQueue(1)"]) {
        await page.evaluate(`(async () => (${expression}))()`);
      }
      expect([proofs, forwarded.length]).toEqual([4, 5]);
      ok = false;
      for (const expression of sends) await expect(page.evaluate(expression)).rejects.toThrow("Nothing was sent.");
      expect(forwarded).toHaveLength(5);
    });
  });

  it("flags any other Claude program among the sampled processes", () => {
    const standIn = "/tmp/e6-rehearsal-1/bin/claude";
    const ours = {
      1: `/bin/sh ${standIn} --version`,
      2: "/opt/bun /work/scripts/provider-fakes/agents/claude-turn.ts auth status",
      3: "/x/Electron out-dev-app/main/start.js",
    };
    expect(otherClaudePrograms(ours, standIn)).toEqual([]);
    for (const command of [
      "/Users/e6/Library/Application Support/E6 Code 2/provider-runtimes/claude/darwin-arm64/2.1.332/bin/claude -p",
      "/opt/homebrew/bin/claude --version",
      "/work/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude",
      "claude",
    ]) {
      expect(otherClaudePrograms({ ...ours, 4: command }, standIn)).toEqual([command]);
    }
  });

  it("passes the check after the run only with no downloaded copy and no other Claude seen", () => {
    expect(rehearsalAfter([], [])).toMatchObject({ ok: true });
    for (const [copies, others] of [
      [["claude"], []],
      ["unreadable", []],
      [[], ["/opt/homebrew/bin/claude"]],
    ] as const) {
      const seen = rehearsalAfter(copies === "unreadable" ? copies : [...copies], others);
      expect(seen.ok).toBe(false);
      expect(seen.detail).not.toContain("/opt/homebrew");
    }
  });

  describe("the rehearsal agent's folder under ~/E6", () => {
    const agentId = "agent-0f0f0f0f-1111-2222-3333-444444444444";
    const clean = { ownershipEstablished: true, stopSucceeded: true, survivorsClear: true };
    function home() {
      const root = mkdtempSync(join(tmpdir(), "e6-rehearsal-home-"));
      const folder = join(root, "E6", "Agents", agentId);
      mkdirSync(join(folder, ".claude"), { recursive: true });
      mkdirSync(join(root, "E6", "Agents", "agent-older"));
      return { root, folder };
    }

    it("is removed after a proven stop, and nothing else is", () => {
      const { root, folder } = home();
      const removal = removeRehearsalWorkspace({ home: root, agentId, existedBefore: ["agent-older"], state: clean });
      expect(removal).toMatchObject({ removed: true, left: false });
      expect(existsSync(folder)).toBe(false);
      expect(existsSync(join(root, "E6", "Agents", "agent-older"))).toBe(true);
      rmSync(root, { recursive: true, force: true });
    });

    it("is kept when anything about it or the stop is not proven", () => {
      const { root, folder } = home();
      const kept = (input: Partial<Parameters<typeof removeRehearsalWorkspace>[0]>) =>
        removeRehearsalWorkspace({ home: root, agentId, existedBefore: [], state: clean, ...input });
      for (const state of [
        { ...clean, ownershipEstablished: false },
        { ...clean, stopSucceeded: false },
        { ...clean, survivorsClear: false },
      ]) {
        expect(kept({ state })).toMatchObject({ removed: false, left: true });
      }
      expect(kept({ existedBefore: [agentId] })).toMatchObject({ removed: false, left: true });
      expect(kept({ existedBefore: null })).toMatchObject({ removed: false, left: true });
      for (const id of [null, "", "agent-older", "..", `${agentId}/..`]) {
        expect(kept({ agentId: id })).toMatchObject({ removed: false, left: true });
      }
      expect(existsSync(folder)).toBe(true);
      const target = mkdtempSync(join(tmpdir(), "e6-rehearsal-target-"));
      rmSync(folder, { recursive: true });
      symlinkSync(target, folder);
      expect(kept({})).toMatchObject({ removed: false, left: true });
      expect(existsSync(target)).toBe(true);
      rmSync(folder);
      expect(kept({})).toMatchObject({ removed: false, left: false });
      rmSync(root, { recursive: true, force: true });
      rmSync(target, { recursive: true, force: true });
    });
  });

  it("states what a rehearsal can still reach and how its profile differs, each line whole in the report", () => {
    const text = REHEARSAL_LIMITS.join(" ");
    for (const part of [
      "does not restrict the network",
      "not a barrier",
      "codex",
      "opencode",
      "git and ssh",
      "not seeded",
      "tool-runtime downloads",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("no network");
    expect(REHEARSAL_LIMITS.map((limit) => redactDiagnostic(limit, "/Users/e6", 400))).toEqual(REHEARSAL_LIMITS);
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
