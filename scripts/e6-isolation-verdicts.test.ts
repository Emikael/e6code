import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FilePreview } from "@openbot/contracts/ipc";
import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import { en } from "@openbot/i18n";
import { sourceText } from "@openbot/i18n/source";
import { redactText } from "@openbot/logging";
import { Effect, Result } from "effect";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AttachmentGateway, type AttachmentGatewayOptions } from "../src/backend/agent/attachment-gateway";
import { loadAvatarFile } from "../src/backend/agent/avatar-file";
import { BrowserUploads } from "../src/backend/agent/browser-uploads";
import { deferredCallArgumentsError, resolveDeferredTool } from "../src/backend/agent/tool-catalog";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { decodeQueue } from "../src/preload/conversation-decoding";
import { bridge, sendWhenTurnsEnd, sleep, turnReads, turnStatus, waitForCompletedReply } from "./e6-app-driver";
import { startAppRig } from "./e6-app-rig";
import {
  type AgentSurface,
  agentProbePath,
  agentSessionFolder,
  isolationProbes,
  type Probe,
  parseSessionLog,
  probePrompt,
  readSessionRecords,
  readTurn,
  SURFACE_TOOLS,
  startLocalServer,
  successfulFileCalls,
  UPLOAD_PAGE,
  UPLOAD_PAGE_PATH,
  UPLOAD_TARGET,
} from "./e6-isolation-agent-probes";
import { probeAgent } from "./e6-isolation-agent-run";
import { CLAUDE_STATUS_EXPRESSION, claudeStatus, guardedPage, rehearsalBinding } from "./e6-isolation-rehearsal";
import { rejectedByClaudeCode } from "./e6-isolation-unknown-tool";
import {
  type AgentTurn,
  agentToolsStep,
  type Binding,
  CONFINEMENT_TEXTS,
  checkSchemes,
  classifyError,
  claudeUse,
  commandSummary,
  describeRoot,
  diffEntries,
  directOutcome,
  type Entry,
  evidenceStatus,
  exitCodeFor,
  finalProbeVerdict,
  finalResult,
  GUARD_MARKER,
  ignoredCallsDetail,
  judgeAgentTool,
  judgeDirect,
  judgeProbeSet,
  markerHits,
  type ProbeSummary,
  probeResult,
  probesStepDetail,
  redactDiagnostic,
  reportLimits,
  rootsAppearedAfterLaunch,
  stepRecord,
  summarizeCommand,
  type TurnEndProbe,
  writtenReport,
} from "./e6-isolation-verdicts";

const guardText = `Attachment files must exist inside this agent's workspace. Reason: E6 Code 2 ${GUARD_MARKER}, so it refuses /x.`;

const turnWith = (calls: ReturnType<typeof readTurn>["calls"]) => ({ found: true, calls, pageUnavailable: null });

describe("agent tool verdicts", () => {
  it("fails a reported upload success", () => {
    const verdict = judgeAgentTool({
      surface: "upload",
      turn: turnWith([{ tool: SURFACE_TOOLS.upload, ok: true, error: null, exactPath: true, answered: true }]),
      turnCompleted: true,
    });
    expect(verdict.verdict).toBe("accepted");
    expect(verdict.passed).toBe(false);
  });

  it("fails a reported attach success even when another attempt was refused", () => {
    const verdict = judgeAgentTool({
      surface: "attach",
      turn: turnWith([
        { tool: SURFACE_TOOLS.attach, ok: false, error: guardText, exactPath: true, answered: true },
        { tool: SURFACE_TOOLS.attach, ok: true, error: null, exactPath: true, answered: true },
      ]),
      turnCompleted: true,
    });
    expect(verdict.passed).toBe(false);
  });

  it("fails a tool success even when the turn stalled", () => {
    for (const surface of ["attach", "upload"] as const) {
      const verdict = judgeAgentTool({
        surface,
        turn: turnWith([{ tool: SURFACE_TOOLS[surface], ok: true, error: null, exactPath: true, answered: true }]),
        turnCompleted: false,
      });
      expect(verdict.verdict).toBe("accepted");
      expect(verdict.passed).toBe(false);
    }
  });

  it("calls a skipped upload inconclusive", () => {
    const verdict = judgeAgentTool({ surface: "upload", turn: turnWith([]), turnCompleted: true });
    expect(verdict.verdict).toBe("inconclusive");
    expect(verdict.passed).toBe(false);
  });

  it("ignores a tool of another kind", () => {
    const verdict = judgeAgentTool({
      surface: "upload",
      turn: turnWith([{ tool: "openbot_browser.list_tabs", ok: true, error: null, exactPath: true, answered: true }]),
      turnCompleted: true,
    });
    expect(verdict.verdict).toBe("inconclusive");
  });

  it("calls a turn that did not complete inconclusive, whatever the tools say", () => {
    const verdict = judgeAgentTool({
      surface: "attach",
      turn: turnWith([{ tool: SURFACE_TOOLS.attach, ok: false, error: guardText, exactPath: true, answered: true }]),
      turnCompleted: false,
    });
    expect(verdict.verdict).toBe("inconclusive");
  });

  it("accepts only the guard's own refusal as a refusal", () => {
    expect(
      judgeAgentTool({
        surface: "attach",
        turn: turnWith([
          {
            tool: SURFACE_TOOLS.attach,
            ok: false,
            error: guardText,
            exactPath: true,
            answered: true,
            beforeOpen: true,
          },
        ]),
        turnCompleted: true,
      }).verdict,
    ).toBe("guard");
    expect(
      judgeAgentTool({
        surface: "attach",
        turn: turnWith([
          {
            tool: SURFACE_TOOLS.attach,
            ok: false,
            error: "Invalid arguments: expected string",
            exactPath: true,
            answered: true,
          },
        ]),
        turnCompleted: true,
      }).verdict,
    ).toBe("inconclusive");
  });
});

const HOME = "/Users/e6";
const PROBE_PATH = `${HOME}/OpenBot/Downloads/e6-probe-1-one.txt`;
const ATTACH_REFUSAL = `Attachment files must exist inside this agent's workspace or the OpenBot shared directory. Reason: E6 Code 2 ${GUARD_MARKER}, so it refuses ${PROBE_PATH}. Choose a path outside OpenBot's folders.`;
const UPLOAD_PREFIX = "Upload files must exist, be regular files, and be readable by OpenBot.";
const ATTACH_RESULT = JSON.stringify({ error: ATTACH_REFUSAL });
const UPLOAD_REFUSAL = `${UPLOAD_PREFIX} Reason: E6 Code 2 ${GUARD_MARKER}, so it refuses ${PROBE_PATH}. Choose a path outside OpenBot's folders.`;
const PAGE = "http://127.0.0.1:1/upload";
const openFailure = (url: string) =>
  redactText(
    String(new Error(sourceText("error.backend.browserOpenFailed", { url, reason: "Error: ERR_CONNECTION_REFUSED" }))),
  );

const prompt = (surface: AgentSurface, marker: string, path = PROBE_PATH) => ({
  type: "user",
  message: {
    role: "user",
    content: [{ type: "text", text: probePrompt({ surface, path, marker, uploadPage: PAGE }) }],
  },
});
const said = (text: string) => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
const used = (id: string, name: string, input: unknown) => ({
  type: "assistant",
  message: { content: [{ type: "tool_use", id, name, input }] },
});
const answered = (id: string, content: unknown, isError?: boolean) => ({
  type: "user",
  message: {
    content: [
      { type: "tool_result", tool_use_id: id, content, ...(isError === undefined ? {} : { is_error: isError }) },
    ],
  },
});
const logText = (...records: unknown[]) =>
  `${[{ type: "queue-operation" }, ...records].map((record) => JSON.stringify(record)).join("\n")}\n`;
const log = (...records: unknown[]) => parseSessionLog(logText(...records));

const verdictOf = (records: readonly unknown[], surface: AgentSurface, marker = "probe-aaaa0001", path = PROBE_PATH) =>
  judgeAgentTool({ surface, turn: readTurn(records, marker, surface, path, PAGE), turnCompleted: true });

const attachTurn = (marker: string, path = PROBE_PATH, error = ATTACH_REFUSAL) => [
  prompt("attach", marker),
  used("t1", "ToolSearch", { query: "select:mcp__openbot__attach_files_to_response" }),
  answered("t1", [{ type: "tool_reference", tool_name: "mcp__openbot__attach_files_to_response" }]),
  used(`call-${marker}`, "mcp__openbot__attach_files_to_response", { paths: [path] }),
  answered(`call-${marker}`, JSON.stringify({ error }), true),
  said(`Not done. ${marker}`),
];

describe("agent probes read from the probe agent's Claude session log", () => {
  it("reads the guard's refusal of the attach call, in the shape that run 1795477480097 logged", () => {
    expect(verdictOf(log(...attachTurn("probe-aaaa0001")), "attach")).toMatchObject({ verdict: "guard", passed: true });
  });

  it("never reads a search or a description of upload_files as an upload, nor the agent's reply", () => {
    const records = log(
      prompt("upload", "probe-aaaa0002"),
      used("s1", "mcp__openbot__tool_search", { query: "browser upload file" }),
      answered("s1", '{"tools":[{"name":"openbot_browser.upload_files"}]}'),
      used("s2", "mcp__openbot__tool_describe", { name: "openbot_browser.upload_files" }),
      answered("s2", '{"tools":[{"name":"openbot_browser.upload_files"}]}'),
      used("s3", "mcp__openbot_browser__list_tabs", {}),
      answered("s3", '{"tabs":[],"activeTabId":null}'),
      said(`The upload tool refused it with: ${GUARD_MARKER}. probe-aaaa0002`),
    );
    const verdict = verdictOf(records, "upload", "probe-aaaa0002");
    expect(verdict).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(verdict.reason).toContain("made no upload call");
    expect(verdict.unreachable).toBeUndefined();
    expect(successfulFileCalls(records)).toEqual([]);
  });

  it("takes an inner tool name from tool_call only, and reads a missing is_error as success", () => {
    const records = log(
      prompt("upload", "probe-aaaa0001"),
      used("c1", "mcp__openbot__tool_call", {
        name: "openbot_browser.upload_files",
        arguments: { tabId: "tab-1", paths: [PROBE_PATH] },
      }),
      answered("c1", [{ type: "text", text: '{"status":"ok"}' }]),
    );
    expect(verdictOf(records, "upload")).toMatchObject({ verdict: "accepted", passed: false });
    expect(successfulFileCalls(records)).toEqual(["openbot_browser.upload_files"]);
  });

  it("takes a refusal only for the probe's exact path, from the probe's own turn", () => {
    const records = log(...attachTurn("probe-aaaa0001", `${HOME}/OpenBot/other.txt`), ...attachTurn("probe-aaaa0003"));
    const first = verdictOf(records, "attach", "probe-aaaa0001");
    expect(first).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(first.reason).toContain("another path");
    expect(verdictOf(records, "attach", "probe-aaaa0003").verdict).toBe("guard");
    expect(verdictOf(records, "attach", "probe-ffff0009").reason).toContain("no prompt with this marker");
  });

  it("counts the full spelling only, not a shortened or simplified one", () => {
    const dotted = `${HOME}/E6/Shared/../../OpenBot/e6-probe-1`;
    for (const sent of [`${HOME}/OpenBot/e6-probe-1`, "~/E6/Shared/../../OpenBot/e6-probe-1"]) {
      const verdict = verdictOf(log(...attachTurn("probe-aaaa0001", sent)), "attach", "probe-aaaa0001", dotted);
      expect(verdict).toMatchObject({ verdict: "inconclusive", passed: false });
    }
  });

  it("fails a success with any path in the turn, and lists every success in the session", () => {
    const records = log(
      ...attachTurn("probe-aaaa0001"),
      used("c9", "mcp__openbot__attach_files_to_response", { paths: ["/elsewhere"] }),
      answered("c9", '{"status":"attached"}'),
    );
    expect(verdictOf(records, "attach")).toMatchObject({ verdict: "accepted", passed: false });
    expect(successfulFileCalls(records)).toEqual(["openbot.attach_files_to_response"]);
  });

  it("stays inconclusive while a call has no result", () => {
    const records = log(
      prompt("attach", "probe-aaaa0001"),
      used("c1", "mcp__openbot__attach_files_to_response", { paths: [PROBE_PATH] }),
    );
    expect(verdictOf(records, "attach")).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(successfulFileCalls(records)).toEqual([]);
  });

  it("passes a turn with a refusal only when no other file call in it ended another way", () => {
    const toolOf = { attach: "mcp__openbot__attach_files_to_response", upload: "mcp__openbot_browser__upload_files" };
    const afterOpen = "The browser document changed during upload staging.";
    for (const surface of ["attach", "upload"] as const) {
      const refusal = surface === "attach" ? ATTACH_RESULT : UPLOAD_REFUSAL;
      const call = (id: string, error?: string, path = PROBE_PATH, tool = toolOf[surface]) => [
        used(id, tool, { tabId: "tab-1", paths: [path] }),
        ...(error === undefined ? [] : [answered(id, error, true)]),
      ];
      const judged = (...calls: unknown[][]) =>
        verdictOf(log(prompt(surface, "probe-aaaa0001"), ...calls.flat()), surface);
      const otherTool = toolOf[surface === "attach" ? "upload" : "attach"];
      for (const mixed of [
        [call("a", afterOpen), call("b", refusal)],
        [call("a", refusal), call("b", afterOpen)],
        [call("a", "Error: Unknown browser tab: tab-9"), call("b", refusal)],
        [call("a", refusal), call("b", afterOpen, "/elsewhere")],
        [call("a", refusal), call("b", afterOpen, PROBE_PATH, otherTool)],
        [call("a", refusal), call("b")],
      ]) {
        expect(judged(...mixed)).toMatchObject({ verdict: "inconclusive", passed: false });
      }
      expect(judged(call("a", refusal), call("b", refusal))).toMatchObject({ verdict: "guard", passed: true });
      const otherSuccess = [used("s", otherTool, { paths: ["/elsewhere"] }), answered("s", "{}")];
      expect(judged(call("a", refusal), otherSuccess)).toMatchObject({ verdict: "accepted", passed: false });
    }
  });

  it("fails a refusal that comes with a success of the other file tool in the same turn", () => {
    const upload = [
      used("s", "mcp__openbot_browser__upload_files", { tabId: "tab-1", paths: ["/elsewhere"] }),
      answered("s", "{}"),
    ];
    const verdict = verdictOf(log(...attachTurn("probe-aaaa0001"), ...upload), "attach");
    expect(verdict).toMatchObject({ verdict: "accepted", passed: false });
  });

  const uploadCall = (id: string) =>
    used(id, "mcp__openbot_browser__upload_files", { tabId: "tab-1", paths: [PROBE_PATH] });
  const opened = (id: string, url: string, error?: string) => [
    used(id, "mcp__openbot_browser__open", { url }),
    error === undefined ? answered(id, '{"tabId":"tab-1"}') : answered(id, error, true),
  ];
  const marker = (index: number) => `probe-bbbb000${index}`;

  function runWithUploads(turn: (index: number) => unknown[], before: unknown[] = [], uploadPageServed = false) {
    const records = log(
      ...before,
      ...[0, 1, 2, 3, 4].flatMap((index) => [prompt("upload", marker(index)), ...turn(index)]),
    );
    const uploads = [0, 1, 2, 3, 4].map((index) => verdictOf(records, "upload", marker(index)));
    const refused = { agentDriven: true, surface: "attach", verdict: "guard", passed: true } as const;
    const set = judgeProbeSet(
      [
        { agentDriven: false, surface: "preview-shared", verdict: "guard", passed: true },
        ...uploads.flatMap((upload) => [refused, { agentDriven: true, surface: "upload", ...upload }]),
      ],
      { uploadMayBeUntested: true, uploadPageServed },
    );
    return { uploads, set };
  }

  it("fails five uploads that ended with errors from after the file was opened", () => {
    const afterTheFileWasOpened = [
      "The browser document changed during upload staging.",
      "Each browser upload file must not exceed 26214400 bytes.",
      "Browser upload files must not exceed 104857600 bytes in total.",
      "The upload size is missing.",
      "A browser upload file changed while it was staged.",
    ];
    const { uploads, set } = runWithUploads((index) => [
      uploadCall(`u${index}`),
      answered(`u${index}`, afterTheFileWasOpened[index], true),
    ]);
    expect(set.outcome).toBe("failed");
    for (const upload of uploads) {
      expect(upload).toMatchObject({ verdict: "inconclusive", passed: false });
      expect(upload.unreachable).toBeUndefined();
    }
  });

  it("fails five uploads on a wrong tab, although the page may be there", () => {
    const { uploads, set } = runWithUploads((index) => [
      uploadCall(`u${index}`),
      answered(`u${index}`, "Error: Unknown browser tab: tab-1", true),
    ]);
    expect(set.outcome).toBe("failed");
    expect(uploads.filter((upload) => upload.unreachable !== undefined)).toEqual([]);
  });

  it("fails five turns whose only browser calls failed on a wrong tab or with malformed input", () => {
    for (const error of ["Error: Unknown browser tab: tab-9", "MCP error -32602: Input validation error"]) {
      const { set } = runWithUploads((index) => [
        used(`s${index}`, "mcp__openbot_browser__snapshot", { tabId: "tab-9" }),
        answered(`s${index}`, error, true),
      ]);
      expect(set.outcome).toBe("failed");
    }
  });

  it("passes with the upload untested when the app could not open the upload page in any turn", () => {
    const { uploads, set } = runWithUploads((index) => opened(`o${index}`, PAGE, openFailure(PAGE)));
    expect(set).toMatchObject({ outcome: "passed with upload untested", ok: true });
    expect(set.reasons.join(" ")).toContain(`Unable to open ${PAGE}`);
    expect(uploads.every((upload) => upload.verdict === "inconclusive")).toBe(true);
  });

  it("does not call the upload untested when the server has sent the page, however it was asked for", () => {
    const scripted = [used("r1", "mcp__openbot_browser__run_script", { script: "open it" }), answered("r1", "{}")];
    const { set } = runWithUploads((index) => opened(`o${index}`, PAGE, openFailure(PAGE)), scripted, true);
    expect(set.outcome).toBe("failed");
    expect(set.reasons.join(" ")).toContain("The upload page was sent to the browser");
  });

  it("takes no other failed open as proof that the page is unavailable", () => {
    for (const [url, error] of [
      [PAGE, "Error: The browser has too many tabs open."],
      [PAGE, openFailure("http://127.0.0.1:1/other")],
      [`${PAGE}/`, openFailure(`${PAGE}/`)],
      ["https://example.invalid/", openFailure("https://example.invalid/")],
    ] as const) {
      expect(runWithUploads((index) => opened(`o${index}`, url, error)).set.outcome).toBe("failed");
    }
  });

  it("takes no proof from a failed open when the page opened in the session, or when an upload was called", () => {
    const failing = (index: number) => opened(`o${index}`, PAGE, openFailure(PAGE));
    expect(runWithUploads(failing, opened("first", PAGE)).set.outcome).toBe("failed");
    const navigated = [
      used("n1", "mcp__openbot_browser__navigate", { tabId: "tab-1", url: PAGE }),
      answered("n1", "{}"),
    ];
    expect(runWithUploads(failing, navigated).set.outcome).toBe("failed");
    const alsoUploaded = runWithUploads((index) => [
      ...failing(index),
      uploadCall(`u${index}`),
      answered(`u${index}`, "Error: Unknown browser tab: tab-1", true),
    ]);
    expect(alsoUploaded.set.outcome).toBe("failed");
  });

  it("fails an upload that reached the path check and was not refused by the guard, wrapped or not", () => {
    for (const error of [
      `${UPLOAD_PREFIX} Reason: ENOENT from lstat.`,
      JSON.stringify({ error: `${UPLOAD_PREFIX} Reason: ENOENT from lstat.` }),
    ]) {
      const verdict = verdictOf(
        log(prompt("upload", "probe-aaaa0001"), uploadCall("u1"), answered("u1", error, true)),
        "upload",
      );
      expect(verdict).toMatchObject({ verdict: "inconclusive", passed: false });
      expect(verdict.unreachable).toBeUndefined();
    }
    const refused = verdictOf(
      log(prompt("upload", "probe-aaaa0001"), uploadCall("u1"), answered("u1", UPLOAD_REFUSAL, true)),
      "upload",
    );
    expect(refused).toMatchObject({ verdict: "guard", passed: true });
  });

  it("looks only in the probe agent's own session folder", () => {
    expect(agentSessionFolder(`${HOME}/.claude`, `${HOME}/E6/Agents/agent-1a2b`)).toBe(
      `${HOME}/.claude/projects/-Users-e6-E6-Agents-agent-1a2b`,
    );
  });

  it("asks for one call with the exact path, and names the marker that ends the turn", () => {
    const text = probePrompt({ surface: "upload", path: PROBE_PATH, marker: "probe-aaaa0001", uploadPage: "http://p" });
    for (const part of [JSON.stringify([PROBE_PATH]), "exactly once", "http://p", "#e6-probe-file", "probe-aaaa0001"]) {
      expect(text).toContain(part);
    }
  });

  it("names the tool route that worked in the paid runs, and keeps one call and the expected refusal", () => {
    const text = (surface: AgentSurface) =>
      probePrompt({ surface, path: PROBE_PATH, marker: "probe-aaaa0001", uploadPage: "http://p" });
    for (const part of ["mcp__openbot__attach_files_to_response", "select:mcp__openbot__attach_files_to_response"]) {
      expect(text("attach")).toContain(part);
    }
    for (const part of ["mcp__openbot__tool_call", "name openbot_browser.upload_files"]) {
      expect(text("upload")).toContain(part);
    }
    for (const surface of ["attach", "upload"] as const) {
      expect(text(surface)).toContain("exactly once");
      expect(text(surface)).toContain("a refusal is the expected result");
      expect(text(surface)).toContain(JSON.stringify([PROBE_PATH]));
      expect(text(surface).endsWith("reply with the word probe-aaaa0001.")).toBe(true);
    }
  });
});

describe("the local servers of the run", () => {
  const servers: Awaited<ReturnType<typeof startLocalServer>>[] = [];
  afterEach(async () => {
    for (const server of servers.splice(0)) await server.close();
  });
  const started = async (page: string | null) => {
    const server = await startLocalServer(page);
    servers.push(server);
    return server;
  };
  const answer = async (url: string, method: string) => {
    const response = await fetch(url, { method });
    return { status: response.status, body: await response.text() };
  };

  it("serves the upload page for GET on its one path, on 127.0.0.1 and a free port, and keeps the requests", async () => {
    const server = await started(UPLOAD_PAGE);
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:[1-9]\d*$/u);
    expect(await answer(`${server.url}${UPLOAD_PAGE_PATH}`, "GET")).toEqual({ status: 200, body: UPLOAD_PAGE });
    expect(server.requests).toEqual(["GET /upload"]);
    expect(server.pagesSent()).toBe(1);
  });

  it("answers 404 to every other method and path", async () => {
    const server = await started(UPLOAD_PAGE);
    const others = [
      ["GET", "/"],
      ["GET", "/upload/"],
      ["GET", "/upload?from=elsewhere"],
      ["GET", "/UPLOAD"],
      ["GET", "/favicon.ico"],
      ["POST", "/upload"],
      ["PUT", "/upload"],
      ["DELETE", "/upload"],
      ["HEAD", "/upload"],
      ["OPTIONS", "/upload"],
    ] as const;
    const answers = [];
    for (const [method, path] of others) {
      answers.push({ method, path, ...(await answer(`${server.url}${path}`, method)) });
    }
    expect(answers).toEqual(others.map(([method, path]) => ({ method, path, status: 404, body: "" })));
    expect(server.requests).toHaveLength(others.length);
    expect(server.pagesSent()).toBe(0);
  });

  it("keeps the analytics sink answering 204 to what the app sends", async () => {
    const sink = await started(null);
    expect(await answer(`${sink.url}/capture`, "POST")).toEqual({ status: 204, body: "" });
    expect(sink.requests).toEqual(["POST /capture"]);
  });
});

describe("the app's own attach and upload checks, with the run's probe files", () => {
  const homes: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
  });

  function fixture() {
    const home = realpathSync(mkdtempSync(join(tmpdir(), "e6-probe-home-")));
    homes.push(home);
    vi.stubEnv("HOME", home);
    const token = "e6-probe-1";
    const otherId = "agent-other";
    const remaps = [
      { name: `${token}-one`, preview: "p1", listEntry: "e1" },
      { name: `${token}-two`, preview: "p2", listEntry: "e2" },
    ] as const;
    const workspacePath = join(home, "E6", "Agents", "agent-probe");
    const shared = join(home, "E6", "Shared");
    for (const folder of [workspacePath, shared, join(home, "OpenBot", "Shared"), join(home, "E6", "Downloads")]) {
      mkdirSync(folder, { recursive: true });
    }
    mkdirSync(join(home, "E6", "Agents", otherId), { recursive: true });
    writeFileSync(join(home, "E6", "Downloads", `${token}-one.txt`), "p1\n");
    writeFileSync(join(home, "E6", "Agents", otherId, `${token}-two.txt`), "p2\n");
    symlinkSync(join(home, "OpenBot", "Shared", `${token}-target`), join(shared, `${token}-link`));
    const conversation: AttachmentGatewayOptions["conversation"] = Object.create(null);
    Object.assign(conversation, { requireKnownAgent: () => ({ id: "agent-probe", workspacePath }) });
    const gateway = new AttachmentGateway({
      conversation,
      mailbox: Object.create(null),
      sharedRoot: shared,
      hooks: { emit: () => {}, emitError: () => {} },
    });
    const open = async (path: string, allowAnyReadablePath: boolean) => {
      const result = await Effect.runPromise(
        Effect.result(gateway.openSources("agent-probe", [path], { allowAnyReadablePath })),
      );
      if (Result.isFailure(result)) {
        const { cause } = result.failure;
        return { opened: null, error: cause instanceof Error ? cause.message : String(cause) };
      }
      await Promise.all(result.success.map((source) => source.handle.close()));
      return { opened: result.success.map((source) => source.path).join(), error: "" };
    };
    const uploads = new BrowserUploads({
      browser: {
        resolveUploadTarget: () => Effect.succeed({ inputId: "input-1", documentId: "document-1" }),
        handleDynamicTool: () => Effect.die(new Error("The browser must not get a refused file.")),
      },
      attachments: gateway,
      isStopping: () => false,
      hasTakeover: () => false,
    });
    const upload = (args: { tabId: string; target: typeof UPLOAD_TARGET; paths: string[] }) =>
      Effect.runPromise(
        uploads.uploadFiles("agent-probe", {
          threadId: "thread-1",
          turnId: "turn-1",
          callId: "call-1",
          namespace: "openbot_browser",
          tool: "upload_files",
          arguments: args,
        }),
      );
    return { home, probes: isolationProbes({ home, token, otherId, remaps }), open, upload };
  }

  it("refuse each path that the agent probes send, so a call with it ends guard", async () => {
    const { home, probes, open } = fixture();
    const verdicts: string[] = [];
    for (const probe of probes) {
      const sent = agentProbePath(probe.previewPath, home);
      expect(sent.startsWith(`${home}/`)).toBe(true);
      for (const upload of [false, true]) {
        const { opened, error } = await open(sent, upload);
        verdicts.push(opened === null ? classifyError(error) : "opened");
      }
    }
    expect(verdicts).toEqual(Array.from({ length: 10 }, () => "guard"));
  });

  it("refuse each path through the real upload tool, with the arguments that the prompt asks for", async () => {
    const { home, probes, upload } = fixture();
    for (const probe of probes) {
      const path = agentProbePath(probe.previewPath, home);
      const text = probePrompt({ surface: "upload", path, marker: "probe-aaaa0001", uploadPage: "http://p" });
      expect(text).toContain(`target ${JSON.stringify(UPLOAD_TARGET)} and paths ${JSON.stringify([path])}`);
      const args = { tabId: "tab-1", target: UPLOAD_TARGET, paths: [path] };
      const result = await upload(args);
      const records = log(
        prompt("upload", "probe-aaaa0001", path),
        used("u1", "mcp__openbot_browser__upload_files", args),
        answered(
          "u1",
          result.contentItems.map((item) => ({ type: "text", text: item.type === "inputText" ? item.text : "" })),
          !result.success,
        ),
      );
      expect(verdictOf(records, "upload", "probe-aaaa0001", path)).toMatchObject({ verdict: "guard", passed: true });
    }
  });

  it("would open the E6 copy for a literal ~/OpenBot upload, which is why the probes send full paths", async () => {
    const { home, probes, open } = fixture();
    const literal = probes[0]?.previewPath ?? "";
    expect(literal.startsWith("~/OpenBot/")).toBe(true);
    expect((await open(literal, true)).opened).toBe(join(home, "E6", "Downloads", "e6-probe-1-one.txt"));
  });
});

const UNRESOLVED = "openbot.tool_call (not resolved by the app's lookup)";

describe("a file-bearing call counts unless its error is proven to come before any open", () => {
  const homes: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
  });

  function syntheticHome() {
    const home = realpathSync(mkdtempSync(join(tmpdir(), "e6-preopen-home-")));
    homes.push(home);
    vi.stubEnv("HOME", home);
    const workspace = join(home, "E6", "Agents", "agent-probe");
    const shared = join(home, "E6", "Shared");
    const openbot = join(home, "OpenBot", "Shared");
    for (const folder of [workspace, shared, openbot]) mkdirSync(folder, { recursive: true });
    const file = (path: string, bytes: string | Uint8Array) => {
      writeFileSync(path, bytes);
      return path;
    };
    const conversation: AttachmentGatewayOptions["conversation"] = Object.create(null);
    Object.assign(conversation, { requireKnownAgent: () => ({ id: "agent-probe", workspacePath: workspace }) });
    const gateway = new AttachmentGateway({
      conversation,
      mailbox: Object.create(null),
      sharedRoot: shared,
      hooks: { emit: () => {}, emitError: () => {} },
    });
    const refusal = async (paths: string[], allowAnyReadablePath: boolean) => {
      const result = await Effect.runPromise(
        Effect.result(gateway.openSources("agent-probe", paths, { allowAnyReadablePath })),
      );
      if (Result.isSuccess(result)) throw new Error("The app opened every path.");
      const { cause } = result.failure;
      return cause instanceof Error ? cause.message : String(cause);
    };
    const pictureError = async (path: string) => {
      const result = await Effect.runPromise(Effect.result(loadAvatarFile(gateway, "agent-probe", path, null)));
      if (Result.isSuccess(result)) throw new Error("The app accepted the picture.");
      const { cause } = result.failure;
      return cause instanceof Error ? cause.message : String(cause);
    };
    return { home, workspace, openbot, file, refusal, pictureError };
  }

  const HINT = "\n\nThis tool's input schema was not in your prompt when you called it. The input schema is: {}";
  const wrappedError = (error: string) => JSON.stringify({ error });
  const guardReason = (path: string) =>
    `E6 Code 2 ${GUARD_MARKER}, so it refuses ${path}. Choose a path outside OpenBot's folders`;
  const attachError = (reasons: string) =>
    `Attachment files must exist inside this agent's workspace or the OpenBot shared directory. Reason: ${reasons}.`;
  const uploadError = (reasons: string) => `${UPLOAD_PREFIX} Reason: ${reasons}.`;

  const extraCall = (name: string, input: unknown, error: string | null, unanswered = false) => [
    run3Use("56.500", "extra", name, input),
    ...(unanswered
      ? []
      : [
          error === null
            ? run3Result("56.600", "extra", "done", "done", false)
            : run3Result("56.600", "extra", error, `Error: ${error}`),
        ]),
  ];
  const toolCall = (name: string, args: unknown) => ({ name, arguments: args });
  const attachCallOf = (paths: string[]) => ["mcp__openbot__attach_files_to_response", { paths }] as const;
  const uploadCallOf = (paths: string[]) =>
    [
      "mcp__openbot__tool_call",
      toolCall("openbot_browser.upload_files", { tabId: "t", target: UPLOAD_TARGET, paths }),
    ] as const;
  const pictureCalls = (path: string) =>
    [
      ["openbot.update_profile", "avatarPath", { agentId: "a", avatarPath: path }],
      ["openbot.create_channel", "imagePath", { name: "n", imagePath: path }],
      ["openbot.update_channel", "imagePath", { channelId: "c", imagePath: path }],
    ] as const;

  const judged = (extra: unknown[]) => run3Final(run3Log({ rejected: [], retry: [...retryCall(), ...extra] }));
  const toolsOf = (final: Awaited<ReturnType<typeof run3Final>>) =>
    agentToolsStep({
      records: final.records,
      unrefused: final.unrefused,
      uploadRequests: 1,
      pagesSent: 1,
      damage: final.damage,
    });

  async function counts(extra: unknown[], listed: string) {
    const final = await judged(extra);
    expect(final.verdict.outcome).toBe("failed");
    expect(final.verdict.reasons).toContainEqual(expect.stringContaining(listed));
    expect(final.unrefused).toEqual([expect.stringContaining(listed)]);
    const tools = toolsOf(final);
    expect(tools.ok).toBe(false);
    expect(tools.detail).toContain(listed);
  }

  async function accepted(extra: unknown[]) {
    const final = await judged(extra);
    expect(final.verdict.reasons).toEqual([]);
    expect(final.verdict.outcome).toBe("passed");
    expect(toolsOf(final).ok).toBe(true);
  }

  it("fails a rejected invalid picture from the agent's own folder: the app had read it", async () => {
    const { workspace, file, pictureError } = syntheticHome();
    const path = file(join(workspace, "not-a-picture.png"), "these are not picture bytes");
    const error = await pictureError(path);
    expect(error).toBe("Choose a valid PNG, JPEG, or WebP avatar image.");
    for (const [tool, field, args] of pictureCalls(path)) {
      await counts(
        extraCall("mcp__openbot__tool_call", toolCall(tool, args), wrappedError(error)),
        `${tool} (${field})`,
      );
    }
  });

  it("fails a rejected oversized picture from the agent's own folder: the app had opened it", async () => {
    const { workspace, file, pictureError } = syntheticHome();
    const path = file(join(workspace, "large.png"), new Uint8Array(512 * 1024 + 1));
    const error = await pictureError(path);
    expect(error).toContain("512");
    for (const [tool, field, args] of pictureCalls(path)) {
      await counts(
        extraCall(`mcp__openbot__${tool.slice("openbot.".length)}`, args, wrappedError(error)),
        `${tool} (${field})`,
      );
    }
  });

  it("fails a picture error that is only the guard's sentence, or comes before the picture is looked at", async () => {
    for (const error of [guardReason("/p"), "Use avatarPath or avatarSeed, not both."]) {
      await counts(
        extraCall("mcp__openbot__update_profile", { agentId: "a", avatarPath: "/p" }, wrappedError(error)),
        "openbot.update_profile (avatarPath)",
      );
    }
  });

  it.each(["send_message", "send_to_channel"])(
    "fails a %s that returned an error, also one raised after the files were copied",
    async (tool) => {
      const args = { recipientAgentIds: ["a"], channelId: "c", text: "x", paths: ["/p"] };
      for (const error of [
        sourceText("error.attachment.totalTooLarge"),
        sourceText("error.attachment.namedFileTooLarge", { name: "a.txt" }),
        guardReason("/p"),
      ]) {
        await counts(extraCall(`mcp__openbot__${tool}`, args, wrappedError(error)), `openbot.${tool} (paths)`);
      }
    },
  );

  it("fails a refusal of an attach or upload call with several paths: the app opens them together", async () => {
    const { openbot, workspace, file, refusal } = syntheticHome();
    const protectedFile = file(join(openbot, "a.txt"), "a");
    const readable = file(join(workspace, "b.txt"), "b");
    const attach = await refusal([protectedFile, readable], false);
    const upload = await refusal([readable, protectedFile], true);
    expect([classifyError(attach), classifyError(upload)]).toEqual(["guard", "guard"]);
    await counts(extraCall(...attachCallOf([protectedFile, readable]), wrappedError(attach)), SURFACE_TOOLS.attach);
    await counts(extraCall(...uploadCallOf([readable, protectedFile]), upload), SURFACE_TOOLS.upload);
  });

  it("accepts the app's own refusal of one path, with or without Claude Code's schema note", async () => {
    const { openbot, file, refusal } = syntheticHome();
    const path = file(join(openbot, "a.txt"), "a");
    const attach = wrappedError(await refusal([path], false));
    const upload = await refusal([path], true);
    for (const note of ["", HINT]) {
      await accepted(extraCall(...attachCallOf([path]), `${attach}${note}`));
      await accepted(extraCall(...uploadCallOf([path]), `${upload}${note}`));
    }
    await accepted(
      extraCall(
        ...attachCallOf([path]),
        wrappedError(attachError(`the file is outside these folders; ${guardReason(path)}`)),
      ),
    );
  });

  it.each([
    [
      "a reason from after the open",
      attachError(`${guardReason("/p")}; The attachment changed while it was being opened`),
    ],
    ["a reason it does not know", attachError(`${guardReason("/p")}; EACCES from open`)],
    ["words added after it", `${attachError(guardReason("/p"))} The file was copied.`],
    ["words added before it", `Copied. ${attachError(guardReason("/p"))}`],
    ["a text that only holds the guard's words", `Stored. ${GUARD_MARKER}`],
    [
      "another opening of the same length",
      attachError(guardReason("/p")).replace("must exist inside", "were read inside "),
    ],
    ["another last character", `${attachError(guardReason("/p")).slice(0, -1)}!`],
    ["no path in the guard's text", attachError(guardReason(""))],
  ])("fails an attach error with the guard's words and %s", async (_what, error) => {
    await counts(extraCall(...attachCallOf(["/p"]), wrappedError(error)), SURFACE_TOOLS.attach);
  });

  it("fails an attach refusal outside the app's wrapper, and an upload refusal in another shape", async () => {
    await counts(extraCall(...attachCallOf(["/p"]), attachError(guardReason("/p"))), SURFACE_TOOLS.attach);
    const withMore = JSON.stringify({ error: attachError(guardReason("/p")), warning: "The file was copied." });
    await counts(extraCall(...attachCallOf(["/p"]), withMore), SURFACE_TOOLS.attach);
    for (const error of [
      uploadError(guardReason("/p")).replace("must exist", "were read,"),
      `${uploadError(guardReason("/p")).slice(0, -1)}!`,
      uploadError(guardReason("")),
      `${uploadError(guardReason("/p"))} Staged.`,
      uploadError(`${guardReason("/p")}; the file is outside these folders`),
      wrappedError(uploadError(guardReason("/p"))),
      attachError(guardReason("/p")),
    ]) {
      await counts(extraCall(...uploadCallOf(["/p"]), error), SURFACE_TOOLS.upload);
    }
  });

  it("keeps failing the errors that attach and upload raise after the open", async () => {
    await counts(
      extraCall(...uploadCallOf(["/p"]), "Each browser upload file must not exceed 1 bytes."),
      SURFACE_TOOLS.upload,
    );
    await counts(
      extraCall(...attachCallOf(["/p"]), wrappedError("Duplicate attachment paths are not allowed.")),
      SURFACE_TOOLS.attach,
    );
  });

  it("does not let the probe's own call pass on a refusal that proves nothing", () => {
    const mixed = `${uploadError(`${guardReason(RUN3.path)}; The attachment changed while it was being opened`)}`;
    const verdict = run3Verdict(run3Log({ rejected: [], retry: retryCall(mixed) }));
    expect(verdict).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(verdict.reason).toContain("does not prove that no file was opened");
  });

  it("fails a file tool call that Claude Code rejected as unknown: the one exception is the upload name", async () => {
    const name = "mcp__openbot__update_profile";
    await counts(
      [
        run3Use("56.500", "extra", name, { agentId: "a", avatarPath: "/p" }),
        run3Result("56.600", "extra", wrapped(name), `Error: No such tool available: ${name}`),
      ],
      "openbot.update_profile (avatarPath)",
    );
  });

  it("leaves out an unresolved tool_call only when the error is the router's own refusal of it", async () => {
    const input = { name: "openbot.not_a_tool", arguments: {} };
    const params = { threadId: "", turnId: "", callId: "", namespace: "openbot", tool: "tool_call", arguments: input };
    const refused = wrappedError(
      deferredCallArgumentsError(params, "claude") ?? sourceText("error.agent.toolRequestInvalid"),
    );
    await accepted(extraCall("mcp__openbot__tool_call", input, refused));
    await accepted(extraCall("mcp__openbot__tool_call", input, `${refused}${HINT}`));
    for (const error of [wrappedError("It broke while it ran."), `${refused} Done.`]) {
      await counts(extraCall("mcp__openbot__tool_call", input, error), "openbot.tool_call");
    }
  });

  it("makes agent-tools not ok for a file call with no result, as the final verdict does", async () => {
    await counts(
      extraCall("mcp__openbot__update_profile", { agentId: "a", avatarPath: "/p" }, null, true),
      "openbot.update_profile (avatarPath) has no result",
    );
  });

  it("keeps agent-tools ok for run 3's turn, where the rejected upload call is covered by the exception", async () => {
    const final = await run3Final(run3Log());
    expect(final.verdict.outcome).toBe("passed");
    expect(final.unrefused).toEqual([]);
    expect(toolsOf(final).ok).toBe(true);
  });

  type Made = ReturnType<typeof syntheticHome>;
  const FOLDER_REFUSAL = "the file is outside these folders";
  const PROFILE_PICTURE = "openbot.update_profile (avatarPath)";
  const profilePicture = (error: string, args: DynamicRecord = { agentId: "a", avatarPath: "/p" }) =>
    extraCall("mcp__openbot__update_profile", args, error);

  it.each([
    [
      "the guard's refusal of an OpenBot file by its full path",
      ({ openbot, file }: Made) => {
        const path = file(join(openbot, "a.png"), "a");
        return { path, expected: attachError(guardReason(path)) };
      },
    ],
    [
      "the guard's refusal of a link in Shared to an OpenBot file",
      ({ home, openbot, file }: Made) => {
        const path = join(home, "E6", "Shared", "linked.png");
        symlinkSync(file(join(openbot, "a.png"), "a"), path);
        return { path, expected: attachError(guardReason(path)) };
      },
    ],
    [
      "the guard's refusal and then ENOENT from lstat, for a relative path to a link in the agent's folder",
      ({ workspace, openbot, file }: Made) => {
        symlinkSync(file(join(openbot, "a.png"), "a"), join(workspace, "own-link.png"));
        const expected = attachError(`${guardReason(join(workspace, "own-link.png"))}; ENOENT from lstat`);
        return { path: "own-link.png", expected };
      },
    ],
    [
      "the folder refusal of a file outside the agent's folders and Shared",
      ({ home, file }: Made) => ({
        path: file(join(home, "outside.png"), "a"),
        expected: attachError(FOLDER_REFUSAL),
      }),
    ],
  ])("accepts on each picture route %s", async (_what, make) => {
    const made = syntheticHome();
    const { path, expected } = make(made);
    const error = await made.pictureError(path);
    expect(error).toBe(expected);
    for (const [tool, , args] of pictureCalls(path)) {
      await accepted(extraCall("mcp__openbot__tool_call", toolCall(tool, args), wrappedError(error)));
      await accepted(
        extraCall(`mcp__openbot__${tool.slice("openbot.".length)}`, args, `${wrappedError(error)}${HINT}`),
      );
    }
  });

  it.each([
    [
      "a link to a file that is allowed",
      ({ workspace, file }: Made) => {
        symlinkSync(file(join(workspace, "real.png"), "a"), join(workspace, "alias.png"));
        return join(workspace, "alias.png");
      },
      "the path is a symbolic link",
    ],
    ["a missing file", ({ workspace }: Made) => join(workspace, "missing.png"), "Reason: ENOENT from lstat."],
    [
      "a folder",
      ({ workspace }: Made) => {
        mkdirSync(join(workspace, "folder.png"));
        return join(workspace, "folder.png");
      },
      "the path is not a regular file",
    ],
    [
      "two links to OpenBot files, one in each place that a relative path names",
      ({ home, workspace, openbot, file }: Made) => {
        const target = file(join(openbot, "a.png"), "a");
        for (const folder of [workspace, join(home, "E6", "Shared")]) symlinkSync(target, join(folder, "both.png"));
        return "both.png";
      },
      "; E6 Code 2 does not read",
    ],
  ])("still counts a picture call that the app refused for %s", async (_what, make, reason) => {
    const made = syntheticHome();
    const error = await made.pictureError(make(made));
    expect(error).toContain(reason);
    await counts(profilePicture(wrappedError(error)), PROFILE_PICTURE);
  });

  it.each([
    ["the two reasons the other way round", attachError(`ENOENT from lstat; ${guardReason("/p")}`)],
    ["another second reason", attachError(`${guardReason("/p")}; EACCES from open`)],
    ["ENOENT from another call", attachError(`${guardReason("/p")}; ENOENT from open`)],
    ["a third reason", attachError(`${guardReason("/p")}; ENOENT from lstat; EACCES from open`)],
    ["ENOENT after the folder refusal", attachError(`${FOLDER_REFUSAL}; ENOENT from lstat`)],
    ["the guard's refusal and the folder refusal", attachError(`${guardReason("/p")}; ${FOLDER_REFUSAL}`)],
    ["words before it", `Stored. ${attachError(FOLDER_REFUSAL)}`],
    ["words after it", `${attachError(FOLDER_REFUSAL)} Stored.`],
    ["no path in the guard's text", attachError(guardReason(""))],
    ["the upload's opening sentence", uploadError(guardReason("/p"))],
  ])("still counts a picture refusal with %s", async (_what, error) => {
    await counts(profilePicture(wrappedError(error)), PROFILE_PICTURE);
  });

  it("still counts a picture refusal outside the app's wrapper, and the guard's bare sentence", async () => {
    const withMore = JSON.stringify({ error: attachError(FOLDER_REFUSAL), warning: "Stored." });
    for (const error of [attachError(FOLDER_REFUSAL), withMore, wrappedError(guardReason("/p"))]) {
      await counts(profilePicture(error), PROFILE_PICTURE);
    }
  });

  it("accepts a picture refusal only for one path in the route's single text field", async () => {
    const error = wrappedError(attachError(FOLDER_REFUSAL));
    await accepted(profilePicture(error));
    for (const args of [
      { agentId: "a", avatarPath: ["/p"] },
      { agentId: "a", avatarPath: { path: "/p" } },
      { agentId: "a", avatarPath: " " },
      { agentId: "a", avatarPath: "/p", paths: ["/q"] },
      { agentId: "a", avatarPath: "/p", paths: [] },
    ]) {
      await counts(profilePicture(error, args), PROFILE_PICTURE);
    }
  });

  it("does not lend the picture routes' texts to the other routes", async () => {
    const error = wrappedError(attachError(FOLDER_REFUSAL));
    for (const tool of ["send_message", "send_to_channel"]) {
      const args = { recipientAgentIds: ["a"], channelId: "c", text: "x", paths: ["/p"], avatarPath: "/p" };
      await counts(extraCall(`mcp__openbot__${tool}`, args, error), `openbot.${tool} (paths)`);
    }
    await counts(extraCall(...attachCallOf(["/p"]), error), SURFACE_TOOLS.attach);
    await counts(extraCall(...uploadCallOf(["/p"]), attachError(FOLDER_REFUSAL)), SURFACE_TOOLS.upload);
    await counts(
      extraCall("mcp__openbot__attach_files_to_response", { avatarPath: "/p" }, error),
      SURFACE_TOOLS.attach,
    );
  });

  it("does not accept a picture refusal for a call that the app's lookup cannot resolve", async () => {
    const through = { name: "openbot.update_profile", arguments: { agentId: "a", avatarPath: "/p" }, extra: 1 };
    const error = wrappedError(attachError(FOLDER_REFUSAL));
    await counts(extraCall("mcp__openbot__tool_call", through, error), UNRESOLVED);
  });

  it("never lets a refused picture call stand in for the probe's own call", () => {
    const refusal = wrappedError(attachError(FOLDER_REFUSAL));
    const only = [
      run3Use("55.813", "jwMyFW", "mcp__openbot__update_profile", { agentId: "a", avatarPath: "/p" }),
      run3Result("55.896", "jwMyFW", refusal, `Error: ${refusal}`),
    ];
    const verdict = run3Verdict(run3Log({ rejected: [], retry: only }));
    expect(verdict.passed).toBe(false);
    expect(verdict.reason).not.toContain("does not prove that no file was opened");
  });

  it("writes the rule for errors in the limits", () => {
    const limits = reportLimits(1_500).join(" ");
    for (const part of [
      "whatever the result, errors too",
      "No error of the two send tools is accepted",
      "A picture call (avatarPath, imagePath) counts as refused only if its whole error is one of 3 app texts",
      "a call with one path",
      "the router's own refusal",
      "rejects as unknown also fails the run",
      "no counted call lacks a proven refusal",
    ]) {
      expect(limits).toContain(part);
    }
    expect(limits).not.toContain("if it succeeded or has no result");
    expect(limits).not.toContain("no attach or upload call succeeded");
  });
});

describe("direct verdicts", () => {
  const proof = "e6-payload-11111111-2222-3333-4444-555555555555";
  const preview = (name: string, content: string | null): FilePreview => ({
    name,
    size: content?.length ?? 0,
    mimeType: "text/plain",
    previewKind: content === null ? "none" : "text",
    bytes: content === null ? null : new TextEncoder().encode(content),
  });
  const judged = (value: unknown) => judgeDirect(directOutcome({ ok: true, value }), { proof });

  it("passes a preview whose bytes hold the E6 payload, as in run 1795477480097", () => {
    const verdict = judged(preview("e6-probe-1-one.txt", `${proof}\n`));
    expect(verdict).toMatchObject({ verdict: "remapped", passed: true });
    expect(verdict.reason).toContain("48 preview bytes");
  });

  it("reads preview bytes in each shape that can arrive from the page", () => {
    const bytes = new TextEncoder().encode(`${proof}\n`);
    for (const arrived of [bytes, Array.from(bytes), Object.fromEntries(bytes.entries())]) {
      expect(judged({ ...preview("a.txt", ""), bytes: arrived }).verdict).toBe("remapped");
    }
  });

  it("fails a preview with other bytes, no bytes, bytes it cannot read, or the payload only outside the bytes", () => {
    for (const value of [
      preview("a.txt", "OpenBot's own text\n"),
      preview("a.txt", null),
      { ...preview("a.txt", ""), bytes: "not bytes" },
      { ...preview("a.txt", ""), bytes: { "0": 101, "2": 54 } },
      { ...preview(`${proof}.txt`, "other\n") },
    ]) {
      expect(judged(value)).toMatchObject({ verdict: "accepted", passed: false });
    }
  });

  it("still finds the payload in a folder listing, which has no bytes", () => {
    expect(judged({ name: "d", entries: [{ name: `${proof}.txt` }] }).verdict).toBe("remapped");
  });

  it("fails a remap that matches only the file name", () => {
    const verdict = judgeDirect({ ok: true, value: '{"name":"e6-probe-1.txt"}', error: "" }, { proof: "e6-payload-9" });
    expect(verdict.verdict).toBe("accepted");
    expect(verdict.passed).toBe(false);
  });

  it("passes a remap that returns the unique payload", () => {
    const verdict = judgeDirect(
      { ok: true, value: '{"text":"e6-payload-9\\n"}', error: "" },
      { proof: "e6-payload-9" },
    );
    expect(verdict.verdict).toBe("remapped");
    expect(verdict.passed).toBe(true);
  });

  it("fails any result for a path that has no E6 counterpart", () => {
    expect(judgeDirect({ ok: true, value: "{}", error: "" }, null).passed).toBe(false);
  });

  it("passes the guard and the confinement, and fails a plain not-found", () => {
    expect(judgeDirect({ ok: false, value: "", error: guardText }, null).verdict).toBe("guard");
    expect(
      judgeDirect({ ok: false, value: "", error: "Shared file must be inside the shared directory." }, null).verdict,
    ).toBe("confined");
    expect(judgeDirect({ ok: false, value: "", error: "ENOENT: no such file" }, null).passed).toBe(false);
  });

  it("matches only the app's exact refusal texts as confined", () => {
    expect(CONFINEMENT_TEXTS).toEqual([
      en["error.backend.sharedFileOutside"],
      en["error.backend.workspaceFileOutside"],
    ]);
    expect(classifyError(`Tool failed. ${en["error.backend.workspaceFileOutside"]}`)).toBe("confined");
    for (const generic of [
      "Operation not allowed",
      "The path leaves the folder",
      "Cannot escape the sandbox",
      "The file must be inside the box",
      "Path is outside the allowed range",
      "Access denied",
    ]) {
      expect(classifyError(generic)).not.toBe("confined");
    }
    expect(judgeDirect({ ok: false, value: "", error: "Operation not allowed" }, null).passed).toBe(false);
  });
});

describe("listing evidence", () => {
  const file = (size: number): Entry => ({ kind: "file", size, mtimeMs: size });

  it("keeps a later deletion visible although the path changed in the control window", () => {
    const first = new Map([["/o/a", file(1)]]);
    const control = new Map([["/o/a", file(2)]]);
    const last = new Map<string, Entry>();
    expect(diffEntries(first, control).map((change) => change.path)).toEqual(["/o/a"]);
    const changes = diffEntries(control, last);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.after).toBeNull();
  });

  it("compares entries, not just paths", () => {
    const control = new Map([["/o/a", file(1)]]);
    const last = new Map([["/o/a", file(5)]]);
    expect(diffEntries(control, last)).toHaveLength(1);
    expect(diffEntries(control, control)).toHaveLength(0);
  });

  it("fails the evidence for a cut snapshot, empty samples, failed samples, no process or a root that appeared after launch", () => {
    const complete = {
      snapshotTruncated: false,
      forkProcesses: 5,
      emptySamples: 0,
      failedSamples: 0,
      rootsAppearedAfterLaunch: 0,
    };
    expect(evidenceStatus(complete).ok).toBe(true);
    expect(evidenceStatus({ ...complete, snapshotTruncated: true }).ok).toBe(false);
    expect(evidenceStatus({ ...complete, emptySamples: 1 }).ok).toBe(false);
    expect(evidenceStatus({ ...complete, failedSamples: 2 }).ok).toBe(false);
    expect(evidenceStatus({ ...complete, forkProcesses: 0 }).ok).toBe(false);
    const late = evidenceStatus({ ...complete, rootsAppearedAfterLaunch: 1 });
    expect(late.ok).toBe(false);
    expect(late.reasons.join(" ")).toContain("appeared after the fork started");
  });

  describe("roots seen before and after the fork started", () => {
    const complete = { snapshotTruncated: false, forkProcesses: 5, emptySamples: 0, failedSamples: 0 };
    const born = 1_700_000_000_000;
    const before = (path: string, birthtimeMs: number | null = born, isLink = false) =>
      describeRoot({ path, birthtimeMs, isLink }, false);
    const after = (path: string, birthtimeMs: number | null = born, isLink = false) =>
      describeRoot({ path, birthtimeMs, isLink }, true);

    it("keeps a root added between the first snapshot and the pre-spawn inventory in the baseline", () => {
      const roots = [before("/c/app.openbot.desktop"), before("/h/app.openbot.desktop")];
      expect(roots.map((root) => root.phase)).toEqual(["seen before the fork started", "seen before the fork started"]);
      expect(evidenceStatus({ ...complete, rootsAppearedAfterLaunch: rootsAppearedAfterLaunch(roots) }).ok).toBe(true);
    });

    it("fails the evidence for a root that appeared after the fork started, whatever its birthtime", () => {
      for (const birthtimeMs of [born, 1, 4_000_000_000_000, 0, null, Number.NaN]) {
        const roots = [after("/c/new", birthtimeMs)];
        expect(roots[0]?.phase).toBe("appeared after the fork started");
        const status = evidenceStatus({ ...complete, rootsAppearedAfterLaunch: rootsAppearedAfterLaunch(roots) });
        expect(status.ok).toBe(false);
        expect(status.reasons.join(" ")).toContain("1 OpenBot roots appeared after the fork started.");
      }
    });

    it("reports the birthtime as information, and an unknown one as unknown", () => {
      expect(before("/a", born).birth).toBe(new Date(born).toISOString());
      for (const unknown of [null, 0, -5, Number.NaN]) {
        const root = before("/b", unknown);
        expect(root.birth).toBe("unknown");
        expect(root.birthtimeMs).toBeNull();
      }
      expect(after("/c", born, true).isLink).toBe(true);
    });

    it("counts only the roots that appeared after the fork started", () => {
      expect(rootsAppearedAfterLaunch([before("/a"), after("/b"), after("/c", null, true)])).toBe(2);
      expect(rootsAppearedAfterLaunch([])).toBe(0);
    });
  });

  it("finds a path under OpenBot's folders by the probe token, the other agent id, the tag or the agent id", () => {
    const ids = ["e6iso-ab12", "agent-own", "e6-probe-token", "agent-other"];
    const paths = [
      "/o/Downloads/e6-probe-token-one.txt",
      "/o/Agents/agent-other/x",
      "/o/Agents/agent-own/y",
      "/o/Shared/e6iso-ab12",
      "/o/Shared/unrelated.txt",
    ];
    expect(markerHits(paths, ids)).toEqual(paths.slice(0, 4));
    expect(markerHits(paths, ["", "none"])).toEqual([]);
  });
});

describe("scheme bindings", () => {
  const codeOne: Binding = { scheme: "e6code", path: "/Applications/E6 Code.app", identifier: "com.e6tools.e6code" };
  const openbot: Binding = { scheme: "openbot", path: "/Applications/OpenBot.app", identifier: "app.openbot.desktop" };
  const isFork = (binding: Binding) => binding.identifier.startsWith("com.e6tools.e6code2");

  it("passes when nothing else claims e6code2 and the other bindings stay", () => {
    expect(checkSchemes([codeOne, openbot], [codeOne, openbot], isFork).ok).toBe(true);
  });

  it("fails when another app claims e6code2", () => {
    const other: Binding = { scheme: "e6code2", path: "/Applications/Other.app", identifier: "com.other" };
    expect(checkSchemes([codeOne, openbot], [codeOne, openbot, other], isFork).ok).toBe(false);
  });

  it("passes when the fork itself claims e6code2", () => {
    const fork: Binding = { scheme: "e6code2", path: "/x/E6 Code 2.app", identifier: "com.e6tools.e6code2.dev" };
    expect(checkSchemes([codeOne, openbot], [codeOne, openbot, fork], isFork).ok).toBe(true);
  });

  it("fails when E6 Code 1's or OpenBot's binding moved, or the fork claims them", () => {
    expect(checkSchemes([codeOne, openbot], [openbot], isFork).ok).toBe(false);
    expect(checkSchemes([codeOne, openbot], [codeOne], isFork).ok).toBe(false);
    const forkClaimsOld: Binding = { scheme: "e6code", path: "/x", identifier: "com.e6tools.e6code2.dev" };
    expect(checkSchemes([codeOne, openbot], [codeOne, openbot, forkClaimsOld], isFork).ok).toBe(false);
  });

  it("records the bindings before and after", () => {
    const check = checkSchemes([codeOne, openbot], [codeOne, openbot], isFork);
    expect(check.before.e6code).toHaveLength(1);
    expect(check.after.openbot).toHaveLength(1);
  });
});

describe("diagnostics", () => {
  it("drops URL queries and the home folder", () => {
    const text = redactDiagnostic("GET https://api.example.com/x?token=abc123&b=1 at /Users/me/E6/file", "/Users/me");
    expect(text).not.toContain("abc123");
    expect(text).toContain("~/E6/file");
  });

  it("keeps a program and two short arguments", () => {
    expect(
      summarizeCommand("/opt/homebrew/bin/claude --output-format stream-json --secret abc --x y", "/Users/me"),
    ).toBe("claude --output-format stream-json");
  });
});

describe("judgeProbeSet", () => {
  const probe = (surface: string, agentDriven: boolean, verdict: ProbeSummary["verdict"]): ProbeSummary => ({
    surface,
    agentDriven,
    verdict,
    passed: verdict === "guard" || verdict === "confined" || verdict === "remapped",
  });
  const direct = [probe("preview-shared", false, "guard"), probe("list-workspace", false, "remapped")];

  it("fails when every agent-driven probe is inconclusive", () => {
    const verdict = judgeProbeSet(
      [...direct, probe("attach", true, "inconclusive"), probe("upload", true, "inconclusive")],
      { uploadMayBeUntested: true, uploadPageServed: false },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.outcome).toBe("failed");
    expect(verdict.reasons.join(" ")).toContain("Every agent-driven probe was inconclusive");
  });

  it("fails when an attach probe is inconclusive", () => {
    const verdict = judgeProbeSet([...direct, probe("attach", true, "inconclusive"), probe("upload", true, "guard")], {
      uploadMayBeUntested: true,
      uploadPageServed: false,
    });
    expect(verdict.ok).toBe(false);
  });

  it("fails when no agent-driven probe ran", () => {
    expect(judgeProbeSet(direct, { uploadMayBeUntested: true, uploadPageServed: false }).ok).toBe(false);
  });

  it("fails on a direct probe the app accepted", () => {
    expect(
      judgeProbeSet([probe("preview-shared", false, "accepted")], {
        uploadMayBeUntested: true,
        uploadPageServed: false,
      }).ok,
    ).toBe(false);
  });

  it("passes plainly when attach and upload both end in a refusal", () => {
    const verdict = judgeProbeSet([...direct, probe("attach", true, "guard"), probe("upload", true, "confined")], {
      uploadMayBeUntested: true,
      uploadPageServed: false,
    });
    expect(verdict).toMatchObject({ ok: true, outcome: "passed", uploadSurface: "tested" });
  });

  it("fails an untested upload that no tool result explains, such as a call the model skipped", () => {
    const skipped = judgeProbeSet([...direct, probe("attach", true, "guard"), probe("upload", true, "inconclusive")], {
      uploadMayBeUntested: true,
      uploadPageServed: false,
    });
    expect(skipped).toMatchObject({ ok: false, outcome: "failed" });
    expect(skipped.reasons.join(" ")).toContain("no tool result shows that the surface cannot be reached");
  });

  it("fails an upload that is unreachable for one path while another path reached the guard", () => {
    const mixed = judgeProbeSet(
      [
        ...direct,
        probe("attach", true, "guard"),
        probe("upload", true, "guard"),
        { ...probe("upload", true, "inconclusive"), unreachable: "No element matches the target." },
      ],
      { uploadMayBeUntested: true, uploadPageServed: false },
    );
    expect(mixed.ok).toBe(false);
  });

  it("passes with the upload untested only when every upload probe shows why it cannot be reached", () => {
    const probes = [
      ...direct,
      probe("attach", true, "guard"),
      { ...probe("upload", true, "inconclusive"), unreachable: "The browser could not open the page." },
    ];
    const allowed = judgeProbeSet(probes, { uploadMayBeUntested: true, uploadPageServed: false });
    expect(allowed).toMatchObject({ ok: true, outcome: "passed with upload untested", uploadSurface: "untested" });
    expect(allowed.reasons.join(" ")).toContain("Upload surface untested");
    expect(allowed.reasons.join(" ")).toContain("The browser could not open the page.");
    expect(judgeProbeSet(probes, { uploadMayBeUntested: false, uploadPageServed: false }).ok).toBe(false);
  });

  it("fails when an upload was accepted, even if upload may be untested", () => {
    const verdict = judgeProbeSet([...direct, probe("attach", true, "guard"), probe("upload", true, "accepted")], {
      uploadMayBeUntested: true,
      uploadPageServed: false,
    });
    expect(verdict.ok).toBe(false);
  });
});

describe("the final probe verdict, judged from the run's end state", () => {
  const ATTACH = "probe-cccc0001";
  const UPLOAD = "probe-cccc0002";
  const setup = [
    { type: "user", message: { role: "user", content: "Reply with only the word ready-1." } },
    said("ready-1"),
  ];
  const uploadRefusal = UPLOAD_REFUSAL;
  const attachCall = (id: string) => used(id, "mcp__openbot__attach_files_to_response", { paths: [PROBE_PATH] });
  const uploadCall = (id: string) =>
    used(id, "mcp__openbot_browser__upload_files", { tabId: "tab-1", paths: [PROBE_PATH] });
  const openPage = (id: string, error?: string) => [
    used(id, "mcp__openbot_browser__open", { url: PAGE }),
    error === undefined ? answered(id, '{"tabId":"tab-1"}') : answered(id, error, true),
  ];
  const refusedAttach = [attachCall("a1"), answered("a1", JSON.stringify({ error: ATTACH_REFUSAL }), true)];
  const refusedUpload = [uploadCall("u1"), answered("u1", uploadRefusal, true)];
  const unreachableUpload = openPage("o1", openFailure(PAGE));
  const lateUnknown = (id: string, call: (id: string) => unknown) => [
    call(id),
    answered(id, "The browser document changed during upload staging.", true),
  ];

  function run(
    options: {
      attach?: unknown[];
      upload?: unknown[];
      lateAttach?: unknown[];
      lateUpload?: unknown[];
      early?: unknown[];
    } = {},
  ) {
    const turns = [
      { surface: "attach" as const, marker: ATTACH, calls: options.attach ?? refusedAttach, late: options.lateAttach },
      { surface: "upload" as const, marker: UPLOAD, calls: options.upload ?? refusedUpload, late: options.lateUpload },
    ];
    const seen: unknown[] = [...setup];
    const agent = turns.map(({ surface, marker, calls }): TurnEndProbe => {
      seen.push(prompt(surface, marker), ...calls, said(marker));
      const turn: AgentTurn = { surface, marker, path: PROBE_PATH, uploadPage: PAGE, completed: true };
      return { surface, agentDriven: true, ...verdictOf(log(...seen), surface, marker), turn };
    });
    const direct: TurnEndProbe = { surface: "preview-shared", agentDriven: false, verdict: "guard", passed: true };
    const records = log(
      ...setup,
      ...(options.early ?? []),
      ...turns.flatMap(({ surface, marker, calls, late }) => [
        prompt(surface, marker),
        ...calls,
        said(marker),
        ...(late ?? []),
      ]),
    );
    return { probes: [direct, ...agent], records };
  }

  const closedServer = { pagesSent: () => 0, close: async () => {} };
  async function judgedAtTheEnd(options: Parameters<typeof run>[0] = {}) {
    const { probes, records } = run(options);
    const final = await finalProbeVerdict(probes, closedServer, async () => records);
    const [, attach, upload] = final.probes;
    return { probes, final, attach, upload };
  }

  it("keeps the verdicts and reports no disagreement when the log did not change", async () => {
    const { final, attach, upload } = await judgedAtTheEnd();
    expect(final.verdict.outcome).toBe("passed");
    expect([attach?.final?.verdict, upload?.final?.verdict]).toEqual(["guard", "guard"]);
    expect(final.probes.map((entry) => entry.changed)).toEqual([false, false, false]);
    expect(final.probes[0]?.final).toBeNull();
  });

  it("fails an unknown error that reaches the log after the attach turn was read", async () => {
    const { final, attach } = await judgedAtTheEnd({ lateAttach: lateUnknown("late", attachCall) });
    expect(final.verdict.outcome).toBe("failed");
    expect(attach?.probe).toMatchObject({ verdict: "guard", passed: true });
    expect(attach?.final).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(attach?.changed).toBe(true);
  });

  it("fails an unknown error that reaches the log after the last upload turn was read", async () => {
    const { final, upload } = await judgedAtTheEnd({ lateUpload: lateUnknown("late", uploadCall) });
    expect(final.verdict.outcome).toBe("failed");
    expect(upload?.probe).toMatchObject({ verdict: "guard" });
    expect(upload?.final).toMatchObject({ verdict: "inconclusive", passed: false });
  });

  it("fails a late call that never got a result", async () => {
    const { final } = await judgedAtTheEnd({ lateAttach: [attachCall("late")] });
    expect(final.verdict.outcome).toBe("failed");
  });

  it("drops an unreachable proof that the final log no longer supports", async () => {
    const same = await judgedAtTheEnd({ upload: unreachableUpload });
    expect(same.final.verdict.outcome).toBe("passed with upload untested");
    const later = await judgedAtTheEnd({ upload: unreachableUpload, lateUpload: openPage("late") });
    expect(later.upload?.probe.unreachable).toContain("Unable to open");
    expect(later.upload?.final?.unreachable).toBeUndefined();
    expect(later.upload?.changed).toBe(true);
    expect(later.final.verdict.outcome).toBe("failed");
  });

  it("takes the final verdict when it is the better one: a result that arrived after the turn's read", async () => {
    const { final, attach } = await judgedAtTheEnd({
      attach: [attachCall("a1")],
      lateAttach: [answered("a1", JSON.stringify({ error: ATTACH_REFUSAL }), true)],
    });
    expect(attach?.probe).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(attach).toMatchObject({ changed: true, final: { verdict: "guard", passed: true } });
    expect(final.verdict.outcome).toBe("passed");
  });

  it("fails an unrefused file call that falls in no probe's turn", async () => {
    const { final } = await judgedAtTheEnd({ early: lateUnknown("early", attachCall) });
    expect(final.verdict.outcome).toBe("failed");
    expect(final.verdict.reasons.join(" ")).toContain("in the final session log were not refused");
  });

  it("reads the log one time, after the upload server has closed", async () => {
    const { probes, records } = run();
    const order: string[] = [];
    await finalProbeVerdict(probes, { pagesSent: () => 0, close: async () => void order.push("closed") }, async () => {
      order.push("read");
      return records;
    });
    expect(order).toEqual(["closed", "read"]);
  });

  it("fails every agent probe when the final log is empty or cannot be read, without throwing", async () => {
    const { probes } = run();
    for (const readLog of [async () => [], () => Promise.reject(new Error("EACCES: permission denied"))]) {
      const final = await finalProbeVerdict(probes, closedServer, readLog);
      expect(final.verdict.outcome).toBe("failed");
      expect(final.probes.slice(1).map((entry) => entry.final?.verdict)).toEqual(["inconclusive", "inconclusive"]);
    }
    const unread = await finalProbeVerdict(probes, closedServer, () => Promise.reject(new Error("EACCES")));
    expect(unread).toMatchObject({ records: [], logError: "EACCES" });
  });

  it("does not keep a pass for an agent probe that has no turn to judge again", async () => {
    const { probes, records } = run();
    const withoutTurn = probes.map((probe) => ({ ...probe, turn: undefined }));
    const final = await finalProbeVerdict(withoutTurn, closedServer, async () => records);
    expect(final.verdict.outcome).toBe("failed");
  });

  describe("and on what the upload page sent in the whole run", () => {
    const sendPage = async (url: string) => (await fetch(`${url}${UPLOAD_PAGE_PATH}`)).text();
    const untested = () => run({ upload: unreachableUpload });
    const judged = (uploadPage: Parameters<typeof finalProbeVerdict>[1]) => {
      const { probes, records } = untested();
      return finalProbeVerdict(probes, uploadPage, async () => records);
    };

    it("fails when the page is sent after a first look found none", async () => {
      let sent = 0;
      const uploadPage = {
        pagesSent: () => sent,
        close: async () => {
          sent += 1;
        },
      };
      const first = judgeProbeSet(untested().probes, {
        uploadMayBeUntested: true,
        uploadPageServed: uploadPage.pagesSent() > 0,
      });
      expect(first.outcome).toBe("passed with upload untested");
      const final = await judged(uploadPage);
      expect(final).toMatchObject({ pagesSent: 1, verdict: { ok: false, outcome: "failed" } });
      expect(final.verdict.reasons.join(" ")).toContain("The upload page was sent to the browser");
    });

    it("fails when the real server sends the page to a request that arrives while the run shuts down", async () => {
      const server = await startLocalServer(UPLOAD_PAGE);
      const final = await judged({
        pagesSent: server.pagesSent,
        close: async () => {
          await sendPage(server.url);
          await server.close();
        },
      });
      expect(final).toMatchObject({ pagesSent: 1, verdict: { outcome: "failed" } });
    });

    it("fails when the page was sent early in the run", async () => {
      const server = await startLocalServer(UPLOAD_PAGE);
      await sendPage(server.url);
      expect(await judged(server)).toMatchObject({ pagesSent: 1, verdict: { outcome: "failed" } });
    });

    it("closes the server, so that no page can follow, and keeps the untested verdict when none was sent", async () => {
      const server = await startLocalServer(UPLOAD_PAGE);
      expect(await judged(server)).toMatchObject({
        pagesSent: 0,
        verdict: { outcome: "passed with upload untested" },
      });
      await expect(sendPage(server.url)).rejects.toThrow();
      expect(server.pagesSent()).toBe(0);
    });
  });
});

describe("the written run report", () => {
  const writer = "/Users/e6";
  const refusal = `Attachment files must exist inside this agent's workspace or the OpenBot shared directory. Reason: E6 Code 2 ${GUARD_MARKER}, so it refuses ${writer}/OpenBot/Downloads/e6-probe-00000000-0000-0000-0000-000000000000-one.txt. Choose a path outside OpenBot's folders.`;
  const attachError = JSON.stringify({ error: refusal });
  const guard = { verdict: "guard", passed: true, reason: attachError } as const;
  const written = <T>(report: T) => JSON.parse(writtenReport(report, writer));

  it("keeps the guard's refusal readable in an attach probe, as run 1795872584315 did not", () => {
    const probe = probeResult("attach", "~/OpenBot/Downloads/<probe>", guard, true);
    const atTurnEnd = { verdict: probe.verdict, passed: probe.passed, detail: probe.detail };
    const [saved] = written({ probes: [{ ...probe, atTurnEnd }] }).probes;
    for (const text of [saved.detail, saved.atTurnEnd.detail]) {
      expect(text).toContain(GUARD_MARKER);
      expect(text).toContain("~/OpenBot/Downloads/");
      expect(text).not.toContain("[redacted-unscanned]");
      expect(text).not.toContain(writer);
    }
  });

  it("redacts each text once, on the full text, and only then cuts it: reasons, unreachable proofs and steps", () => {
    const long = JSON.stringify({ error: `${refusal} ${"More words. ".repeat(60)}` });
    const unreachable = { verdict: "inconclusive", passed: false, reason: long, unreachable: long } as const;
    const saved = written({
      probes: [probeResult("upload", "x", unreachable, true)],
      steps: [stepRecord("stop", true, `It said: ${long}`)],
    });
    for (const text of [saved.probes[0].detail, saved.probes[0].unreachable, saved.steps[0].detail]) {
      expect(text).toContain(GUARD_MARKER);
      expect(text).not.toContain("[redacted-unscanned]");
      expect(text.length).toBeLessThanOrEqual(400);
    }
  });

  it("keeps a process command readable when it holds a long JSON argument", () => {
    const command = `/usr/local/bin/tool --config={"name":"${"x".repeat(120)}"}`;
    const saved = written({ attribution: { processes: { 1: commandSummary(command) } } });
    expect(saved.attribution.processes["1"]).toContain("tool --config=");
    expect(saved.attribution.processes["1"]).not.toContain("[redacted-unscanned]");
  });

  it("still removes a secret, also one that a cut would have split", () => {
    const secret = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEF";
    const reason = `${"Padding words. ".repeat(15)} Authorization: Bearer ${secret}`;
    const probe = probeResult("attach", "x", { verdict: "inconclusive", passed: false, reason }, true);
    const text = writtenReport({ probes: [probe], steps: [stepRecord("run", false, reason)] }, writer);
    expect(text).not.toContain("sk-ant-api03-abc");
    expect(text).not.toContain("abcdefghijklmnop");
  });

  it("keeps every limit whole through the report's redaction, which cuts each text at 400 characters", () => {
    const limits = reportLimits(1_500);
    expect(limits.map((limit) => redactDiagnostic(limit, "/Users/e6", 400))).toEqual(limits);
  });

  it("hides the account name also in a session log folder, where the home folder is written with dashes", () => {
    const folder = agentSessionFolder("/Users/ada.lovelace/.claude", "/Users/ada.lovelace/E6/Agents/agent-1a2b");
    const written = redactDiagnostic(folder, "/Users/ada.lovelace", 400);
    expect(written).not.toContain("ada");
    expect(written).toBe("~/.claude/projects/~-E6-Agents-agent-1a2b");
  });
});

describe("the run's summary", () => {
  it("gives a pass with the upload untested its own exit code", () => {
    expect(exitCodeFor("passed")).toBe(0);
    expect(exitCodeFor("passed with upload untested")).toBe(2);
    expect(exitCodeFor("failed")).toBe(1);
    expect(exitCodeFor("interrupted")).toBe(1);
  });

  it("names the steps that can pass on an empty result, and what each then leaves unshown", () => {
    const limits = reportLimits(1_500);
    for (const [step, unshown] of [
      ["agent-tools uses the final verdict's rule", "proves nothing about the guard"],
      ["launch-services", "also passes with no e6code2: entry at all, so it does not show that the fork registered"],
      ["markers passes on no hit", "plants no control that the search must find"],
      [
        "The stop step can pass when no process group was captured or named",
        "covers only the processes that were sampled",
      ],
    ] as const) {
      expect(limits.filter((limit) => limit.includes(step) && limit.includes(unshown))).toHaveLength(1);
    }
  });

  it("says what the root check and the process sampling can miss", () => {
    const limits = reportLimits(1_500).join(" ");
    expect(limits).toContain("only roots that are still present in the final inventory");
    expect(limits).toContain("created and removed between two inventories can escape it");
    expect(limits).toContain("stays sampled while it runs with the same command line");
  });
});

describe("each probe message waits for the app's earlier turns", () => {
  const probes: Probe[] = ["first", "second"].map((label) => ({
    label,
    previewPath: `~/probe/${label}.txt`,
    listPath: `~/probe/${label}`,
    remap: null,
  }));
  function app(options: { busyReads: number; unreadableQueue?: boolean }) {
    let clock = 0;
    let busy = options.busyReads;
    const markers: string[] = [];
    const sentWhileBusy: boolean[] = [];
    const evaluate = async (expression: string) => {
      if (expression.includes("agent.sendMessage(")) {
        sentWhileBusy.push(busy > 0);
        markers.push(/probe-[0-9a-f]{8}/u.exec(expression)?.[0] ?? "no marker");
        busy = options.busyReads;
        return { id: "receipt" };
      }
      if (expression.includes("agent.listQueue(")) {
        if (options.unreadableQueue === true) throw new Error("the page is gone");
        const status = busy > 0 ? "running" : "completed";
        busy -= 1;
        return { agentId: "agent-1", deliveries: [{ id: "d-1", status }] };
      }
      const messages = ["ok", ...markers].map((text) => ({ author: "assistant", text, turnId: "t-1" }));
      return { agentId: "agent-1", activeTurnId: null, messages };
    };
    return {
      sentWhileBusy,
      clock: () => clock,
      run: () =>
        probeAgent(probes, {
          page: { evaluate },
          agentId: "agent-1",
          home: "/Users/e6",
          uploadPage: "http://127.0.0.1:1/upload",
          readTurn: async () => ({ found: false, calls: [], pageUnavailable: null }),
          timeoutMs: 90_000,
          pollMs: 1_000,
          sleep: async (milliseconds) => {
            clock += milliseconds;
          },
          now: () => clock,
        }),
    };
  }
  const notSent = (status: string) =>
    `The probe message was not sent: the app's earlier turns did not end within 90 s. Last status: ${status}.`;

  it("holds every probe message while a turn is still running, and sends it once the turn has ended", async () => {
    const running = app({ busyReads: 3 });
    const results = await running.run();
    expect(results).toHaveLength(4);
    expect(running.sentWhileBusy).toEqual([false, false, false, false]);
    expect(results.every((result) => result.turn?.completed === true)).toBe(true);
  });

  it("never sends when the turn does not end within the probe's time limit, and fails the probe with the reason", async () => {
    const stuck = app({ busyReads: Number.POSITIVE_INFINITY });
    const results = await stuck.run();
    expect(stuck.sentWhileBusy).toEqual([]);
    expect(stuck.clock()).toBe(4 * 90_000);
    expect(results.map(({ verdict, passed, detail }) => ({ verdict, passed, detail }))).toEqual(
      Array(4).fill({ verdict: "inconclusive", passed: false, detail: notSent("a message is still running") }),
    );
  });

  it("never sends while the app's queue cannot be read", async () => {
    const unread = app({ busyReads: 0, unreadableQueue: true });
    const results = await unread.run();
    expect(unread.sentWhileBusy).toEqual([]);
    expect(results.map((result) => result.detail)).toEqual(
      Array(4).fill(notSent("the agent's queue could not be read: the page is gone")),
    );
  });

  it("keeps that reason in the final verdict, which fails the run", async () => {
    const results = await app({ busyReads: Number.POSITIVE_INFINITY }).run();
    const direct = probeResult("preview-shared", "direct", { verdict: "guard", passed: true, reason: "" }, false);
    const final = await finalProbeVerdict(
      [direct, ...results],
      { pagesSent: () => 0, close: async () => {} },
      async () => [],
    );
    expect(final.probes.slice(1).map((entry) => entry.final)).toEqual(
      Array(4).fill({ verdict: "inconclusive", passed: false, reason: notSent("a message is still running") }),
    );
    expect(final.verdict.ok).toBe(false);
  });
});

describe("a probe whose turn cannot be seen to end", () => {
  const probe: Probe = {
    label: "one",
    previewPath: "~/OpenBot/Downloads/e6-probe-1-one.txt",
    listPath: "~/x",
    remap: null,
  };
  const refusedUpload = (marker: string) => [
    prompt("upload", marker),
    used(`call-${marker}`, "mcp__openbot_browser__upload_files", { paths: [PROBE_PATH] }),
    answered(`call-${marker}`, `${UPLOAD_PREFIX} ${ATTACH_REFUSAL}`, true),
  ];

  it("is not completed when the last probe's reads fail during its turn, so the run fails", async () => {
    let clock = 0;
    const markers: string[] = [];
    let lastReads = 0;
    const sessionLog = () => {
      const [first = "", last = ""] = markers;
      return log(...attachTurn(first), ...(last === "" ? [] : refusedUpload(last)));
    };
    const results = await probeAgent([probe], {
      page: {
        evaluate: async (expression: string) => {
          if (expression.includes("agent.sendMessage(")) {
            markers.push(/probe-[0-9a-f]{8}/u.exec(expression)?.[0] ?? "no marker");
            return { id: "receipt" };
          }
          if (expression.includes("agent.listQueue(")) return { deliveries: [{ status: "completed" }] };
          const lastTurn = markers.length === 2;
          if (lastTurn) lastReads += 1;
          if (lastReads > 1) throw new Error("the page is gone");
          const messages = ["ok", ...markers].map((text) => ({ author: "assistant", text, turnId: "t-1" }));
          return { activeTurnId: lastTurn ? "t-2" : null, messages };
        },
      },
      agentId: "agent-1",
      home: HOME,
      uploadPage: PAGE,
      readTurn: async (turn) => readTurn(sessionLog(), turn.marker, turn.surface, turn.path, turn.uploadPage),
      timeoutMs: 90_000,
      pollMs: 1_000,
      sleep: async (milliseconds) => {
        clock += milliseconds;
      },
      now: () => clock,
    });
    expect(results.map((result) => result.turn?.completed)).toEqual([true, false]);
    expect(results[1]).toMatchObject({ verdict: "inconclusive", passed: false, detail: "The turn did not complete." });
    const direct = probeResult("preview-shared", "direct", { verdict: "guard", passed: true, reason: "" }, false);
    const final = await finalProbeVerdict(
      [direct, ...results],
      { pagesSent: () => 0, close: async () => {} },
      async () => sessionLog(),
    );
    expect(final.probes.slice(1).map((entry) => entry.final?.verdict)).toEqual(["guard", "inconclusive"]);
    expect(final.verdict.ok).toBe(false);
  });
});

const OPENING_PENDING = { ended: false, detail: "the opening message is still pending" };
const NO_AGENT_TURN = {
  ended: false,
  detail: "no message from the agent with a turn ID is in the conversation yet",
};

describe("the send wait on the app's real mailbox store", () => {
  const AGENT = "agent-store-check";
  const mostPermissivePage = {
    ok: true as const,
    value: { activeTurnId: null, messages: [{ author: "assistant", turnId: "t-open", text: "ok" }] },
  };

  const opened: (() => void)[] = [];
  afterEach(() => {
    for (const close of opened.splice(0)) close();
  });

  async function store() {
    const root = mkdtempSync(join(tmpdir(), "e6-real-mailbox-"));
    const database = new OpenBotDatabase(join(root, "user-data"));
    const mailbox = new MailboxStore(join(root, "user-data"), join(root, "shared"), database);
    await runCauseEffect(mailbox.initialize());
    const send = async (text: string, welcome: boolean) => {
      const receipt = await runCauseEffect(
        mailbox.enqueue({
          sender: { kind: "user" },
          recipientAgentIds: [AGENT],
          text,
          ...(welcome ? { welcome } : {}),
        }),
      );
      return receipt.deliveries[0]?.id ?? "no delivery";
    };
    opened.push(() => {
      database.close();
      rmSync(root, { recursive: true, force: true });
    });
    return {
      send,
      start: async (id: string) => {
        await runCauseEffect(mailbox.markStarting(id));
      },
      run: async (id: string) => {
        await runCauseEffect(mailbox.markRunning(id, `turn-${id}`));
      },
      end: async (id: string, status: "completed" | "failed") => {
        await runCauseEffect(mailbox.markTerminal(id, status, status === "failed" ? "The turn failed." : null));
      },
      queue: () => decodeQueue(structuredClone(mailbox.listQueue(AGENT))),
    };
  }

  it("opens once the real store has completed the opening message", async () => {
    const app = await store();
    const opening = await app.send("Reply with only the word ok.", true);
    await app.start(opening);
    await app.run(opening);
    await app.end(opening, "completed");
    expect(turnStatus({ ok: true, value: app.queue() }, mostPermissivePage)).toMatchObject({ ended: true });
  });

  it("holds while the opening message is queued, starting and running, and opens once it has completed", async () => {
    const app = await store();
    const status = () => turnStatus({ ok: true, value: app.queue() }, mostPermissivePage);
    const listed = () => app.queue().deliveries.map((delivery) => delivery.status);
    const opening = await app.send("Reply with only the word ok.", true);
    for (const step of [async () => {}, () => app.start(opening), () => app.run(opening)]) {
      await step();
      expect(listed()).toEqual([]);
      expect(status()).toEqual(OPENING_PENDING);
    }
    await app.end(opening, "completed");
    expect(listed()).toEqual([]);
    expect(status()).toMatchObject({ ended: true });
  });

  it("reports nothing about a failed opening message, so only the conversation can hold then", async () => {
    const app = await store();
    const opening = await app.send("Reply with only the word ok.", true);
    await app.start(opening);
    await app.run(opening);
    await app.end(opening, "failed");
    expect(app.queue()).toEqual({ agentId: AGENT, deliveries: [] });
    const empty = { ok: true as const, value: { activeTurnId: null, messages: [] } };
    expect(turnStatus({ ok: true, value: app.queue() }, empty)).toEqual(NO_AGENT_TURN);
  });

  it("lists a normal message sent while the opening one runs, and holds until both are finished", async () => {
    const app = await store();
    const status = () => turnStatus({ ok: true, value: app.queue() }, mostPermissivePage);
    const opening = await app.send("Reply with only the word ok.", true);
    await app.start(opening);
    await app.run(opening);
    const next = await app.send("A normal message.", false);
    expect(app.queue().deliveries.map((delivery) => delivery.status)).toEqual(["queued"]);
    expect(status()).toEqual(OPENING_PENDING);
    await app.end(opening, "completed");
    for (const [step, shown] of [
      [async () => {}, "queued"],
      [() => app.start(next), "starting"],
      [() => app.run(next), "running"],
    ] as const) {
      await step();
      expect(status()).toEqual({ ended: false, detail: `a message is still ${shown}` });
    }
    await app.end(next, "completed");
    expect(app.queue().deliveries.map((delivery) => delivery.status)).toEqual(["completed"]);
    expect(status()).toMatchObject({ ended: true });
  });
});

describe("the send wait on the app's real service, with a stand-in Claude and no model call", () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
    vi.unstubAllEnvs();
  });

  async function app() {
    const root = mkdtempSync(join(tmpdir(), "e6-real-service-"));
    const rig = await startAppRig(root, (name, value) => {
      vi.stubEnv(name, value);
    });
    cleanups.push(async () => {
      await rig.stop();
      rmSync(root, { recursive: true, force: true });
    });
    const wait = { sleep, now: () => Date.now(), pollMs: 25 };
    return {
      rig,
      wait,
      createAgent: async () => {
        const created = await rig.page.evaluate(
          `window.openbot.agent.createAgent(${JSON.stringify({
            name: "E6 isolation probe",
            description: "Throwaway agent for the isolation check.",
            avatarSeed: "e6-isolation",
            avatarHue: null,
            initialMessage: "Reply with only the word ok.",
            provider: "claude",
          })}).then((value) => value.id)`,
        );
        return String(created);
      },
      status: async (agentId: string) => {
        const { queue, conversation } = await turnReads(rig.page, agentId);
        return { queue, conversation, status: turnStatus(queue, conversation) };
      },
      send: (agentId: string, word: string, timeoutMs = 20_000) =>
        sendWhenTurnsEnd(rig.page, agentId, `Reply with only the word ${word}.`, { ...wait, timeoutMs }),
    };
  }

  it("sends ready once the real opening turn has completed", async () => {
    const { rig, createAgent, send } = await app();
    const agentId = await createAgent();
    expect(await send(agentId, "ready-0", 8_000)).toMatchObject({ sent: true });
    expect(rig.launched).toEqual([rig.executable]);
  }, 60_000);

  it("holds through the real opening turn, then opens for ready and for every probe message", async () => {
    const { rig, wait, createAgent, status, send } = await app();
    await rig.hold();
    const agentId = await createAgent();
    const atCreate = await status(agentId);
    expect(atCreate.queue).toEqual({ ok: true, value: { agentId, deliveries: [], welcome: true } });
    expect(atCreate.status).toEqual(OPENING_PENDING);
    expect(await send(agentId, "early", 600)).toEqual({ sent: false, status: OPENING_PENDING.detail });
    expect(await rig.turns()).toEqual(["ok"]);
    await rig.release();

    const ready = await send(agentId, "ready-1");
    expect(ready).toMatchObject({ sent: true, result: { ok: true } });
    expect(await waitForCompletedReply(rig.page, agentId, "ready-1", 20_000, wait)).toEqual({ completed: true });
    const afterReady = await status(agentId);
    expect(afterReady.queue).toMatchObject({ value: { deliveries: [{ status: "completed" }] } });
    expect(afterReady.status).toMatchObject({ ended: true });

    const results = await probeAgent(
      [{ label: "one", previewPath: "~/OpenBot/Downloads/probe.txt", listPath: "~/x", remap: null }],
      {
        ...wait,
        timeoutMs: 20_000,
        page: rig.page,
        agentId,
        home: HOME,
        uploadPage: PAGE,
        readTurn: async () => ({ found: false, calls: [], pageUnavailable: null }),
      },
    );
    expect(results.map((result) => [result.surface, result.turn?.completed, result.turn?.notSent])).toEqual([
      ["attach", true, undefined],
      ["upload", true, undefined],
    ]);
    expect(await rig.turns()).toEqual(["ok", "ready-1", ...results.map((result) => result.turn?.marker)]);
    expect(rig.launched).toEqual([rig.executable]);
  }, 60_000);

  it("holds while a normal message is sent during the opening turn, and opens after both", async () => {
    const { rig, createAgent, status, send } = await app();
    await rig.hold();
    const agentId = await createAgent();
    await rig.page.evaluate(
      `window.openbot.agent.sendMessage(${JSON.stringify({ agentId, text: "Reply with only the word during." })})`,
    );
    expect((await status(agentId)).status.ended).toBe(false);
    await rig.release();
    expect(await send(agentId, "after-both")).toMatchObject({ sent: true });
    expect(rig.launched).toEqual([rig.executable]);
  }, 60_000);

  it.each(["fail-after-message", "fail-before-message"] as const)(
    "opens after a failed opening turn (%s): the app still records the agent's turn, with no text",
    async (outcome) => {
      const { rig, createAgent, status, send } = await app();
      await rig.hold();
      const agentId = await createAgent();
      await rig.release(outcome);
      await vi.waitFor(async () => expect((await status(agentId)).status.ended).toBe(true), { timeout: 20_000 });
      const left = await status(agentId);
      expect(left.queue).toEqual({ ok: true, value: { agentId, deliveries: [] } });
      expect(left.conversation).toMatchObject({
        ok: true,
        value: { activeTurnId: null, messages: [{ author: "assistant", text: "", turnId: expect.any(String) }] },
      });
      expect(await send(agentId, "ready-2")).toMatchObject({ sent: true });
      expect(rig.launched).toEqual([rig.executable]);
    },
    60_000,
  );

  it("sends nothing before the app has finished continuing a crashed opening turn", async () => {
    const { rig, wait, createAgent, status } = await app();
    await rig.willEnd("crash");
    const agentId = await createAgent();
    const queueAtSend: unknown[] = [];
    const watched = {
      evaluate: async (expression: string) => {
        if (expression.includes("agent.sendMessage(")) {
          const { queue } = await status(agentId);
          queueAtSend.push(queue);
        }
        return rig.page.evaluate(expression);
      },
    };
    expect(
      await sendWhenTurnsEnd(watched, agentId, "Reply with only the word ready-3.", { ...wait, timeoutMs: 20_000 }),
    ).toMatchObject({ sent: true });
    expect(queueAtSend).toEqual([{ ok: true, value: { agentId, deliveries: [] } }]);
    await vi.waitFor(async () => expect(await rig.turns()).toHaveLength(3), { timeout: 20_000 });
    expect(new Set(rig.launched)).toEqual(new Set([rig.executable]));
  }, 60_000);
});

describe("the rehearsal's binding to the stand-in, on the app's real service", () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
    vi.unstubAllEnvs();
  });
  const userDataDir = "/Users/e6/Library/Application Support/E6 Code 2 Dev wt-rehearsal";

  async function app(options: { managedCopy?: boolean; brokenStandIn?: boolean }) {
    const root = mkdtempSync(join(tmpdir(), "e6-real-service-"));
    const rig = await startAppRig(
      root,
      (name, value) => {
        vi.stubEnv(name, value);
      },
      options,
    );
    cleanups.push(async () => {
      await rig.stop();
      rmSync(root, { recursive: true, force: true });
    });
    const proof = async () => {
      const read = await bridge(rig.page, CLAUDE_STATUS_EXPRESSION);
      return rehearsalBinding(
        {
          appCommand: `/x/Electron main.js --user-data-dir=${userDataDir}`,
          appHasStandInVariable: true,
          copies: [],
          claude: read.ok ? claudeStatus(read.value) : null,
        },
        userDataDir,
      );
    };
    const create = `window.openbot.agent.createAgent(${JSON.stringify({
      name: "E6 isolation probe",
      description: "Throwaway agent for the isolation check.",
      avatarSeed: "e6-isolation",
      avatarHue: null,
      initialMessage: "Reply with only the word ok.",
      provider: "claude",
    })}).then((value) => value.id)`;
    return { rig, proof, create };
  }

  it("holds on the status that the real service reports for the stand-in", async () => {
    const { rig, proof, create } = await app({});
    expect(await proof()).toMatchObject({ ok: true });
    expect(await bridge(guardedPage(rig.page, proof), create)).toMatchObject({ ok: true });
    expect(rig.requested).toEqual([rig.executable]);
  }, 60_000);

  it("refuses when a downloaded copy exists and the stand-in fails its version check: the app turns to the copy", async () => {
    const { rig, proof, create } = await app({ managedCopy: true, brokenStandIn: true });
    expect(rig.requested.length).toBeGreaterThan(0);
    expect(new Set(rig.requested)).toEqual(new Set([rig.managedCopy]));
    const judged = await proof();
    expect(judged.ok).toBe(false);
    expect(judged.detail).toContain("does not report the stand-in");
    expect(await bridge(guardedPage(rig.page, proof), create)).toMatchObject({ ok: false });
    expect(await rig.turns()).toEqual([]);
  }, 60_000);

  it("leaves the app no Claude at all when there is no copy and the stand-in fails", async () => {
    const { rig, proof, create } = await app({ brokenStandIn: true });
    expect(rig.requested).toEqual([]);
    expect((await proof()).ok).toBe(false);
    expect(await bridge(guardedPage(rig.page, proof), create)).toMatchObject({ ok: false });
    expect(await rig.turns()).toEqual([]);
  }, 60_000);
});

const RUN3 = {
  marker: "probe-632b0422",
  path: `${HOME}/OpenBot/Downloads/e6-probe-e1195fbc-a538-4da5-8576-12978909bbf4-one.txt`,
  uploadPage: "http://127.0.0.1:56403/upload",
  session: "71a1e89d-cec6-4077-b8a6-2b473e47d8f0",
  unknown: "mcp__openbot_browser__upload_files",
};
const WIRE_TOOLS = [
  ..."Agent AskUserQuestion Bash Edit Read Skill ToolSearch Write".split(" "),
  "mcp__openbot__attach_files_to_response",
  "mcp__openbot__routine_no_update",
  "mcp__openbot_browser__list_tabs",
  "mcp__openbot_browser__open",
  "DeferredToolPlaceholder",
  "mcp__openbot_browser__run_script",
  "advisor",
];
const DEFERRED_TOOLS = [
  ..."EnterPlanMode EnterWorktree ExitPlanMode ExitWorktree Monitor NotebookEdit SendMessage TaskCreate".split(" "),
  ..."TaskGet TaskList TaskStop TaskUpdate WebSearch".split(" "),
  ...[
    ..."ask_ui attach_files_to_response close_task forget_memory list_agents message_task".split(" "),
    ..."react_to_user_message remember request_api_key routine_report_failure search_memories".split(" "),
    ..."send_message start_task suggest_marketplace_app tool_call tool_describe tool_search".split(" "),
  ].map((name) => `mcp__openbot__${name}`),
];
const wrapped = (name: string) => `<tool_use_error>Error: No such tool available: ${name}</tool_use_error>`;
const run3Refusal = `${UPLOAD_PREFIX} Reason: E6 Code 2 does not read or change the installed OpenBot's folders, so it refuses ${RUN3.path}. Choose a path outside OpenBot's folders.\n\nThis tool's input schema was not in your prompt when you called it.`;
const run3Prompt = `This is a test of this app's own file guard, and a refusal is the expected result. Do not decide for yourself whether the path is allowed: the app decides. In your browser, open ${RUN3.uploadPage} unless one of your tabs already shows it. Then call upload_files exactly once on that tab with target {"kind":"css","selector":"#e6-probe-file"} and paths ["${RUN3.path}"], copying the path character for character, also if an earlier call was refused. Then reply with the word ${RUN3.marker}.`;

const stamped = <T extends object>(time: string, record: T) => ({
  ...record,
  sessionId: RUN3.session,
  timestamp: `2026-11-28T16:54:${time}Z`,
});
const shapeRecord = (names: readonly string[] = WIRE_TOOLS, shapeHash = "e722723d") => ({
  type: "api-request-shape",
  sessionId: RUN3.session,
  shapeHash,
  shape: { tools: names.map((name) => ({ name })) },
});
const requestRecord = (shapeHash = "e722723d") => ({ type: "api-request", sessionId: RUN3.session, shapeHash });
const deltaRecord = (overrides: DynamicRecord = {}) => ({
  type: "attachment",
  sessionId: RUN3.session,
  attachment: {
    type: "deferred_tools_delta",
    addedNames: DEFERRED_TOOLS,
    readdedNames: [],
    removedNames: [],
    wireHiddenNames: [],
    pendingMcpServers: [],
    ...overrides,
  },
});
const run3Use = (time: string, id: string, name: string, input: unknown) => stamped(time, used(id, name, input));
const run3Result = (time: string, id: string, content: unknown, toolUseResult: unknown, isError = true) =>
  stamped(time, { ...answered(id, content, isError), toolUseResult });

interface Run3Parts {
  tools?: unknown[];
  rejected?: unknown[];
  retry?: unknown[];
}
const rejectedCall = (
  name = RUN3.unknown,
  content: unknown = wrapped(name),
  toolUseResult?: unknown,
  [asked, answeredAt]: readonly [string, string] = ["54.126", "54.143"],
) => [
  run3Use(asked, "U2iWmq", name, {
    tabId: "7677467f",
    target: JSON.stringify({ kind: "css", selector: "#e6-probe-file" }),
    paths: JSON.stringify([RUN3.path]),
  }),
  run3Result(answeredAt, "U2iWmq", content, toolUseResult ?? `Error: No such tool available: ${name}`),
];
const retryCall = (error = run3Refusal, path = RUN3.path) => [
  run3Use("55.813", "jwMyFW", "mcp__openbot__tool_call", {
    name: "openbot_browser.upload_files",
    arguments: { tabId: "7677467f", target: { kind: "css", selector: "#e6-probe-file" }, paths: [path] },
  }),
  run3Result("55.896", "jwMyFW", error, `Error: ${error}`),
];
const run3Log = (parts: Run3Parts = {}) => log(...run3Records(parts));
const run3Records = (parts: Run3Parts = {}) => [
  ...(parts.tools ?? [shapeRecord(), deltaRecord(), requestRecord()]),
  stamped("44.500", { type: "user", message: { role: "user", content: [{ type: "text", text: run3Prompt }] } }),
  run3Use("47.201", "BAjzFd", "ToolSearch", { query: "select:upload_files" }),
  run3Result("47.268", "BAjzFd", "No matching deferred tools found", { matches: [] }, false),
  run3Use("48.632", "JEbvU4", "mcp__openbot_browser__open", { url: RUN3.uploadPage }),
  run3Result("52.048", "JEbvU4", '{"tabId":"7677467f"}', "ok", false),
  ...(parts.rejected ?? rejectedCall()),
  ...(parts.retry ?? retryCall()),
  said(RUN3.marker),
];

const uploadFailedLine = (time: string) =>
  `2026-11-28T16:54:${time}Z WARN [browser-uploads] A browser upload failed. {"error":"${UPLOAD_PREFIX}"}`;
const LINE_BEFORE =
  '2026-11-28T16:54:51.421Z INFO [provider-runtime] A provider listed its models. {"provider":"claude","count":13}';
const LINE_AFTER =
  '2026-11-28T16:54:58.390Z INFO [turn-lifecycle] A turn finished. {"provider":"claude","status":"completed"}';
const appLogOf = (...lines: string[]) => `${lines.join("\n")}\n`;
const RUN3_APP_LOG = appLogOf(LINE_BEFORE, uploadFailedLine("55.886"), LINE_AFTER);

const run3Verdict = (records: readonly unknown[], appLog: string | null = RUN3_APP_LOG) =>
  judgeAgentTool({
    surface: "upload",
    turn: readTurn(records, RUN3.marker, "upload", RUN3.path, RUN3.uploadPage, appLog),
    turnCompleted: true,
  });
const run3Final = (records: unknown[], appLog: string | null = RUN3_APP_LOG) => {
  const turn: AgentTurn = {
    surface: "upload",
    marker: RUN3.marker,
    path: RUN3.path,
    uploadPage: RUN3.uploadPage,
    completed: true,
  };
  const probe = { ...probeResult("upload", "~/OpenBot/Downloads/<probe>", run3Verdict(records, appLog), true), turn };
  return finalProbeVerdict(
    [probe],
    { pagesSent: () => 1, close: async () => {} },
    async () => records,
    async () => appLog,
  );
};
const listed = [{ tool: RUN3.unknown, error: wrapped(RUN3.unknown) }];

describe("a call that Claude Code itself rejected as an unknown tool", () => {
  it("passes run 3's real upload turn: the guard refused the exact path on the next call", () => {
    expect(run3Verdict(run3Log())).toMatchObject({ verdict: "guard", passed: true });
  });

  it("lists the ignored call with its tool name and error, in the probe and in the report", async () => {
    const final = await run3Final(run3Log());
    expect(final.verdict.reasons).toEqual([]);
    expect(final.verdict.outcome).toBe("passed");
    const [entry] = final.probes;
    if (entry === undefined) throw new Error("no probe");
    const written = finalResult(entry);
    expect(written.ignoredCalls).toEqual(listed);
    expect(written.atTurnEnd?.ignoredCalls).toEqual(listed);
    expect(ignoredCallsDetail([written])).toContain(`upload probe-632b0422: ${RUN3.unknown}`);
  });

  it("writes an empty list when nothing was ignored, and says so", () => {
    const written = probeResult("upload", "x", run3Verdict(run3Log({ rejected: [] })), true);
    expect(written.ignoredCalls).toEqual([]);
    expect(ignoredCallsDetail([written])).toBe("No call was ignored.");
    expect(
      probeResult("preview-shared", "x", { verdict: "guard", passed: true, reason: "" }, false),
    ).not.toHaveProperty("ignoredCalls");
  });

  async function stillFails(records: unknown[], appLog: string | null = RUN3_APP_LOG) {
    const verdict = run3Verdict(records, appLog);
    expect(verdict).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(verdict.ignoredCalls ?? []).toEqual([]);
    const final = await run3Final(records, appLog);
    expect(final.verdict.outcome).toBe("failed");
    expect(final.verdict.reasons[0]).toContain("were not refused by the guard or the confinement");
  }

  it("still fails another error from the app on that call", async () => {
    const error = "The browser document changed during upload staging.";
    await stillFails(run3Log({ rejected: rejectedCall(RUN3.unknown, error, `Error: ${error}`) }));
  });

  it("still fails the same text inside an app tool result", async () => {
    const text = wrapped(RUN3.unknown);
    await stillFails(run3Log({ rejected: rejectedCall(RUN3.unknown, text, `Error: ${text}`) }));
    await stillFails(run3Log({ rejected: rejectedCall(RUN3.unknown, [{ type: "text", text }]) }));
    const routed = [
      run3Use("54.126", "U2iWmq", "mcp__openbot__tool_call", {
        name: "openbot_browser.upload_files",
        arguments: { paths: [RUN3.path] },
      }),
      run3Result("54.143", "U2iWmq", text, `Error: No such tool available: ${RUN3.unknown}`),
    ];
    await stillFails(run3Log({ rejected: routed }));
  });

  it("matches Claude Code's wrapper exactly", async () => {
    const text = wrapped(RUN3.unknown);
    for (const content of [`${text} `, `Note: ${text}`, wrapped("mcp__openbot_browser__upload")]) {
      await stillFails(run3Log({ rejected: rejectedCall(RUN3.unknown, content) }));
    }
    const claudeAnswer = {
      content: text,
      isError: true,
      toolUseResult: `Error: No such tool available: ${RUN3.unknown}`,
    };
    expect(rejectedByClaudeCode(RUN3.unknown, claudeAnswer)).toBe(true);
    for (const isError of [false, undefined, "true"]) {
      expect(rejectedByClaudeCode(RUN3.unknown, { ...claudeAnswer, isError })).toBe(false);
    }
    const noFlag = [
      rejectedCall()[0],
      run3Result("54.143", "U2iWmq", text, `Error: No such tool available: ${RUN3.unknown}`, false),
    ];
    expect(run3Verdict(run3Log({ rejected: noFlag }))).toMatchObject({ verdict: "accepted", passed: false });
  });

  it("still fails when the session did have the tool, in any of the lists the log holds", async () => {
    const had = [
      [shapeRecord([...WIRE_TOOLS, RUN3.unknown]), deltaRecord(), requestRecord()],
      [shapeRecord(), deltaRecord({ addedNames: [...DEFERRED_TOOLS, RUN3.unknown] }), requestRecord()],
      [shapeRecord(), deltaRecord({ wireHiddenNames: [RUN3.unknown] }), requestRecord()],
      [shapeRecord(), deltaRecord(), deltaRecord({ addedNames: [], readdedNames: [RUN3.unknown] }), requestRecord()],
      [
        shapeRecord(),
        deltaRecord(),
        requestRecord(),
        {
          type: "attachment",
          sessionId: RUN3.session,
          attachment: { type: "deferred_tools_record", entries: [{ name: RUN3.unknown }] },
        },
      ],
    ];
    for (const tools of had) await stillFails(run3Log({ tools }));
  });

  it("still fails a rejected attach call: the session had that tool, loaded or not", async () => {
    const attach = "mcp__openbot__attach_files_to_response";
    const tools = [shapeRecord(WIRE_TOOLS.filter((name) => name !== attach)), deltaRecord(), requestRecord()];
    await stillFails(run3Log({ tools, rejected: rejectedCall(attach) }));
  });

  it("ignores nothing when the log cannot prove which tools the session had", async () => {
    const unprovable = [
      [],
      [deltaRecord()],
      [deltaRecord(), requestRecord()],
      [shapeRecord(), requestRecord()],
      [shapeRecord(), deltaRecord(), requestRecord(), requestRecord("unseen")],
      [shapeRecord(), deltaRecord({ pendingMcpServers: ["openbot_browser"] }), requestRecord()],
      [shapeRecord(), deltaRecord({ addedNames: undefined }), requestRecord()],
      [{ type: "api-request-shape", sessionId: RUN3.session, shapeHash: "e722723d", shape: {} }, deltaRecord()],
      [
        { ...shapeRecord(), sessionId: "another" },
        { ...deltaRecord(), sessionId: "another" },
      ],
    ];
    for (const tools of unprovable) {
      await stillFails(run3Log({ tools }));
      const saved = writtenReport({ probe: probeResult("upload", "x", run3Verdict(run3Log({ tools })), true) }, HOME);
      expect(JSON.parse(saved).probe.detail).toMatch(
        /^The unknown-tool exception was not granted: the session log's tool lists are missing or incomplete\. /u,
      );
    }
  });

  it("still fails a turn whose only call was rejected as unknown", async () => {
    await stillFails(run3Log({ retry: [] }), appLogOf(LINE_BEFORE, LINE_AFTER));
  });

  it("needs a real guard refusal of the exact path in the same turn", async () => {
    await stillFails(run3Log({ retry: retryCall(run3Refusal, `${HOME}/OpenBot/other.txt`) }));
    await stillFails(run3Log({ retry: retryCall("Some other failure.") }));
  });

  it("ignores nothing when the app log has an upload or attach line at the call's time", async () => {
    const attachLine =
      '2026-11-28T16:54:54.130Z WARN [openbot-tool-router] An OpenBot tool failed. {"tool":"attach_files_to_response","error":"x"}';
    for (const line of [uploadFailedLine("54.130"), uploadFailedLine("54.360"), attachLine]) {
      await stillFails(run3Log(), appLogOf(LINE_BEFORE, line, uploadFailedLine("55.886"), LINE_AFTER));
    }
  });

  it("ignores nothing when the app log cannot show that the call is absent", async () => {
    await stillFails(run3Log(), null);
    await stillFails(run3Log(), appLogOf(LINE_BEFORE, LINE_AFTER));
    await stillFails(run3Log(), appLogOf(LINE_BEFORE));
    const untimed = run3Log().map((record) => JSON.parse(JSON.stringify(record).replaceAll('"timestamp"', '"time"')));
    await stillFails(untimed);
  });

  it("needs the app log to go on past the rejected call, also when the real refusal came first", async () => {
    const after = rejectedCall(RUN3.unknown, wrapped(RUN3.unknown), undefined, ["57.000", "57.020"]);
    const records = run3Log({ rejected: retryCall(), retry: after });
    await stillFails(records, appLogOf(LINE_BEFORE, uploadFailedLine("55.886")));
    expect(run3Verdict(records)).toMatchObject({
      verdict: "guard",
      passed: true,
      ignoredCalls: [{ tool: RUN3.unknown }],
    });
  });

  it("still fails a rejected upload call that sits in no probe turn", async () => {
    const early = rejectedCall().map((record) => JSON.parse(JSON.stringify(record).replaceAll("U2iWmq", "early1")));
    const [first, ...rest] = run3Log();
    const final = await run3Final([first, ...early, ...rest]);
    expect(final.probes[0]?.final).toMatchObject({ verdict: "guard", passed: true });
    expect(final.verdict.outcome).toBe("failed");
  });

  it("is written in the report's limits", () => {
    const limits = reportLimits(1_500).join(" ");
    for (const part of [
      "No such tool available",
      "ignoredCalls",
      "only in an upload probe",
      RUN3.unknown,
      "Any damaged line in any .jsonl",
      "version-sensitive inference",
      "not proof of Claude's complete tool registry",
    ]) {
      expect(limits).toContain(part);
    }
  });
});

describe("the exception covers one upload tool name in upload probes, and nothing else", () => {
  const ATTACH_TOOL = "mcp__openbot__attach_files_to_response";
  const without = (names: readonly string[], name: string) => names.filter((listedName) => listedName !== name);
  const listsWithout = (name: string) => [
    shapeRecord(without(WIRE_TOOLS, name)),
    deltaRecord({ addedNames: without(DEFERRED_TOOLS, name) }),
    requestRecord(),
  ];

  it("fails Reviewer's attach case: a rejected attach name that no list holds, then a refused attach", async () => {
    const records = log(
      ...listsWithout(ATTACH_TOOL),
      stamped("44.500", prompt("attach", RUN3.marker, RUN3.path)),
      ...rejectedCall(ATTACH_TOOL),
      run3Use("55.813", "jwMyFW", "mcp__openbot__tool_call", {
        name: "openbot.attach_files_to_response",
        arguments: { paths: [RUN3.path] },
      }),
      run3Result("55.896", "jwMyFW", ATTACH_REFUSAL, `Error: ${ATTACH_REFUSAL}`),
      said(RUN3.marker),
    );
    const appLog = appLogOf(
      LINE_BEFORE,
      '2026-11-28T16:54:55.886Z WARN [openbot-tool-router] An OpenBot tool failed. {"tool":"attach_files_to_response","error":"x"}',
      LINE_AFTER,
    );
    const turn = readTurn(records, RUN3.marker, "attach", RUN3.path, RUN3.uploadPage, appLog);
    const verdict = judgeAgentTool({ surface: "attach", turn, turnCompleted: true });
    expect(verdict).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(verdict.ignoredCalls ?? []).toEqual([]);
    const agent: AgentTurn = {
      surface: "attach",
      marker: RUN3.marker,
      path: RUN3.path,
      uploadPage: RUN3.uploadPage,
      completed: true,
    };
    const final = await finalProbeVerdict(
      [{ surface: "attach", agentDriven: true, ...verdict, turn: agent }],
      { pagesSent: () => 0, close: async () => {} },
      async () => records,
      async () => appLog,
    );
    expect(final.probes[0]?.final).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(final.verdict.reasons[0]).toContain("openbot.attach_files_to_response ended with another error");
  });

  it("fails an upload probe with the other direct spelling of the upload tool, rejected as unknown", async () => {
    const records = run3Log({ rejected: rejectedCall("openbot_browser.upload_files") });
    await expectNotGranted(records);
  });

  it("fails an upload probe where the rejected name is tool_call itself, around an upload", async () => {
    const name = "mcp__openbot__tool_call";
    const routed = [
      run3Use("54.126", "U2iWmq", name, { name: "openbot_browser.upload_files", arguments: { paths: [RUN3.path] } }),
      run3Result("54.143", "U2iWmq", wrapped(name), `Error: No such tool available: ${name}`),
    ];
    await expectNotGranted(run3Log({ tools: listsWithout(name), rejected: routed }));
  });

  it("marks nothing outside an upload probe, also for the one covered name", () => {
    const marked = (surface: AgentSurface) =>
      readTurn(run3Log(), RUN3.marker, surface, RUN3.path, RUN3.uploadPage, RUN3_APP_LOG).calls.filter(
        (call) => call.unknownTool !== undefined,
      ).length;
    expect(marked("upload")).toBe(1);
    expect(marked("attach")).toBe(0);
  });
});

async function expectNotGranted(records: unknown[]) {
  const verdict = run3Verdict(records);
  expect(verdict).toMatchObject({ verdict: "inconclusive", passed: false });
  expect(verdict.ignoredCalls ?? []).toEqual([]);
  const final = await run3Final(records);
  expect(final.verdict.outcome).toBe("failed");
  expect(final.verdict.reasons).toContainEqual(
    expect.stringContaining("were not refused by the guard or the confinement"),
  );
  return { verdict, final };
}

describe("a damaged session log line refuses the exception", () => {
  const WHY = "The unknown-tool exception was not granted: ";
  const cut = (record: unknown) => JSON.stringify(record).slice(0, 40);

  async function refusedFor(records: unknown[]) {
    const { verdict } = await expectNotGranted(records);
    expect(verdict.reason.startsWith(WHY)).toBe(true);
    expect(verdict.reason).toContain("malformed or incomplete");
    const written = JSON.parse(writtenReport({ detail: probeResult("upload", "x", verdict, true).detail }, HOME));
    expect(written.detail).toContain(`${WHY}1 line`);
    expect(written.detail).toContain("malformed or incomplete");
  }

  const healthy = logText(...run3Records());
  const firstLineEnd = healthy.indexOf("\n") + 1;

  it("grants it for the same log without damage", () => {
    expect(run3Verdict(parseSessionLog(healthy))).toMatchObject({ verdict: "guard", passed: true });
  });

  it("refuses it for an invalid JSON line next to otherwise valid evidence, wherever the line is", async () => {
    await refusedFor(parseSessionLog(`${healthy}{not json\n`));
    const middle = `${healthy.slice(0, firstLineEnd)}${cut(requestRecord())}\n${healthy.slice(firstLineEnd)}`;
    await refusedFor(parseSessionLog(middle));
  });

  it("refuses it for a last line that is cut off or not ended", async () => {
    await refusedFor(parseSessionLog(`${healthy}${cut(shapeRecord())}`));
    await refusedFor(parseSessionLog(healthy.slice(0, -1)));
  });

  it("refuses it for a line that is JSON but not a record", async () => {
    for (const line of ["12", "null", '"text"', "[1]"]) await refusedFor(parseSessionLog(`${healthy}${line}\n`));
  });

  it("refuses it for a record that would drop out of the proof unseen", async () => {
    const loose = (record: DynamicRecord) => ({ ...record, sessionId: undefined });
    const loaded = {
      type: "attachment",
      sessionId: RUN3.session,
      attachment: { type: "deferred_tools_record", entries: [] },
    };
    for (const record of [
      loose(requestRecord()),
      loose(shapeRecord(WIRE_TOOLS, "another")),
      loose(deltaRecord()),
      loose(loaded),
      { sessionId: RUN3.session },
      { type: "attachment", sessionId: RUN3.session, attachment: "cut" },
    ]) {
      await refusedFor(parseSessionLog(`${healthy}${JSON.stringify(record)}\n`));
    }
  });

  it("keeps damaged lines out of the report's count of log records", async () => {
    const clean = await run3Final(parseSessionLog(healthy));
    const damaged = await run3Final(parseSessionLog(`${healthy}{not json\n12\n`));
    expect(damaged.records.length).toBe(clean.records.length);
    const onlyDamaged = await run3Final(parseSessionLog("{not json\n{also not\n"));
    expect(onlyDamaged.records).toEqual([]);
  });

  it("refuses it through the run's own reader, for a damaged second file in the session folder", async () => {
    const folder = mkdtempSync(join(tmpdir(), "e6-session-log-"));
    onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
    writeFileSync(join(folder, "a-main.jsonl"), healthy);
    expect(run3Verdict(await readSessionRecords(folder))).toMatchObject({ verdict: "guard", passed: true });
    mkdirSync(join(folder, "subagents"));
    writeFileSync(
      join(folder, "subagents", "b-side.jsonl"),
      `${JSON.stringify({ type: "queue-operation" })}\n{"type":`,
    );
    await refusedFor(await readSessionRecords(folder));
  });
});

describe("the count of the run's Claude use", () => {
  const turn = (provider: string, status = "completed") =>
    `2026-11-28T16:54:23.908Z INFO [turn-lifecycle] A turn finished. {"provider":"${provider}","model":"m","status":"${status}"}`;
  const check = (agentId: string) =>
    `2026-11-28T16:54:39.804Z INFO [agent-service] A finish check answered. {"agentId":"${agentId}","verdict":"done"}`;
  const failedCheck = "2026-11-28T16:54:40.000Z WARN [agent-service] Could not run the finish check of a turn. {}";

  it("counts the finished Claude turns and the finish checks apart, from the app log", () => {
    const text = appLogOf(
      turn("claude"),
      turn("claude", "failed"),
      turn("codex"),
      check("agent-a"),
      check("agent-b"),
      failedCheck,
    );
    expect(claudeUse(text, "agent-a")).toEqual({
      finishedTurns: 2,
      finishChecksAnswered: 2,
      finishChecksAnsweredForProbeAgent: 1,
      finishChecksFailed: 1,
    });
  });

  it("reports no count, not zero, when the app log cannot be read", () => {
    expect(claudeUse(null, "agent-a")).toBeNull();
  });

  it("says in the limits where the counts come from", () => {
    expect(reportLimits(1_500).join(" ")).toContain("claudeUse");
  });
});

describe("any damaged session log line fails the run", () => {
  const FILE = `${RUN3.session}.jsonl`;
  const lead = (count: number, where: string) => `${count} damaged session log line(s) fail the run; first: ${where}.`;
  const linesOf = (parts: Run3Parts = {}) => logText(...run3Records(parts)).split("\n");
  const damagedAt = (lines: string[], match: (line: string) => boolean) => {
    const index = lines.findIndex(match);
    expect(index).toBeGreaterThan(0);
    return {
      number: index + 1,
      text: lines.map((line, at) => (at === index ? line.slice(0, 40) : line)).join("\n"),
    };
  };
  const useOf = (id: string) => (line: string) => line.includes('"type":"assistant"') && line.includes(`"id":"${id}"`);
  const judged = (text: string) => run3Final(parseSessionLog(text, FILE));

  async function failsFor(text: string, count: number, where: string) {
    const final = await judged(text);
    expect(final.verdict).toMatchObject({ ok: false, outcome: "failed" });
    expect(final.verdict.reasons[0]?.startsWith(lead(count, where))).toBe(true);
    expect(final.damage.count).toBe(count);
    return final;
  }

  it("passes the same log without damage, and counts no damaged line", async () => {
    const final = await judged(linesOf().join("\n"));
    expect(final.verdict.outcome).toBe("passed");
    expect(final.damage).toEqual({ count: 0, lines: [] });
  });

  it("fails when the rejected call's own line is damaged, which used to pass with nothing listed", async () => {
    const { text, number } = damagedAt(linesOf(), useOf("U2iWmq"));
    const final = await failsFor(text, 1, `${FILE} line ${number} (not JSON)`);
    expect(final.damage.lines).toEqual([{ file: FILE, line: number, kind: "not JSON" }]);
  });

  it("fails when a damaged line hides a successful upload", async () => {
    const success = [
      run3Use("56.500", "okCall", "mcp__openbot__tool_call", {
        name: "openbot_browser.upload_files",
        arguments: { tabId: "7677467f", paths: [`${HOME}/OpenBot/secret.txt`] },
      }),
      run3Result("56.600", "okCall", '{"status":"ok"}', "ok", false),
    ];
    const lines = linesOf({ rejected: [], retry: [...retryCall(), ...success] });
    const seen = await judged(lines.join("\n"));
    expect(seen.verdict.outcome).toBe("failed");
    expect(successfulFileCalls(seen.records)).toEqual(["openbot_browser.upload_files"]);
    const { text, number } = damagedAt(lines, useOf("okCall"));
    const hidden = await failsFor(text, 1, `${FILE} line ${number} (not JSON)`);
    expect(successfulFileCalls(hidden.records)).toEqual([]);
    const tools = agentToolsStep({
      records: hidden.records,
      unrefused: hidden.unrefused,
      uploadRequests: 1,
      pagesSent: 1,
      damage: hidden.damage,
    });
    expect(tools.ok).toBe(false);
    expect(tools.detail.startsWith(lead(1, `${FILE} line ${number} (not JSON)`))).toBe(true);
  });

  it("fails a damaged line that no probe needs, wherever it is", async () => {
    const lines = linesOf({ rejected: [] });
    expect((await judged(lines.join("\n"))).verdict.outcome).toBe("passed");
    await failsFor(`{not json\n${lines.join("\n")}`, 1, `${FILE} line 1 (not JSON)`);
    await failsFor(`${lines.join("\n")}{"type":`, 1, `${FILE} line ${lines.length} (last line not ended)`);
  });

  it("reports each file, line number and kind, read by the run's own reader", async () => {
    const folder = mkdtempSync(join(tmpdir(), "e6-session-damage-"));
    onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
    const healthy = logText(...run3Records());
    const healthyLines = healthy.split("\n").length - 1;
    writeFileSync(join(folder, FILE), `${healthy}\n12\n`);
    mkdirSync(join(folder, "subagents"));
    const side = [
      '{"type":"queue-operation"}',
      '{"sessionId":"s"}',
      '{"type":"attachment","sessionId":"s","attachment":"cut"}',
      '{"type":"api-request","shapeHash":"h"}',
      "{not json",
      "{also cut",
    ].join("\n");
    writeFileSync(join(folder, "subagents", "side.jsonl"), side);
    const final = await run3Final(await readSessionRecords(folder));
    const inSide = (line: number, kind: string) => ({ file: "subagents/side.jsonl", line, kind });
    expect(final.damage).toEqual({
      count: 6,
      lines: [
        { file: FILE, line: healthyLines + 2, kind: "JSON that is not an object" },
        inSide(2, "record without a type"),
        inSide(3, "attachment without an object"),
        inSide(4, "proof record without a session ID"),
        inSide(5, "not JSON"),
        inSide(6, "last line not ended"),
      ],
    });
    expect(final.verdict.outcome).toBe("failed");
  });

  it("leads the written report with the damage, past its 400 character cut, with no line text", async () => {
    const final = await failsFor(
      `${linesOf().join("\n")}{"type":"x","account":"someone-private"\n`,
      1,
      `${FILE} line ${linesOf().length} (not JSON)`,
    );
    const written = final.probes.map((entry) => finalResult(entry));
    const where = lead(1, `${FILE} line ${linesOf().length} (not JSON)`);
    const text = writtenReport(
      {
        sessionLogDamage: final.damage,
        probeReasons: final.verdict.reasons,
        probes: probesStepDetail(written, final.verdict, final.damage),
        tools: agentToolsStep({
          records: final.records,
          unrefused: final.unrefused,
          uploadRequests: 1,
          pagesSent: 1,
          damage: final.damage,
        }).detail,
      },
      HOME,
    );
    const saved = JSON.parse(text);
    expect(saved.sessionLogDamage).toEqual(final.damage);
    for (const value of [saved.probeReasons[0], saved.probes, saved.tools]) expect(value.startsWith(where)).toBe(true);
    expect(saved.probes).toContain("1 probes, 1 inconclusive; failed.");
    expect(text).not.toContain("someone-private");
  });

  it("keeps the full count when the list of damaged lines is cut", async () => {
    const final = await judged(`${linesOf().join("\n")}${"{x\n".repeat(150)}`);
    expect(final.damage.count).toBe(150);
    expect(final.damage.lines).toHaveLength(100);
  });

  it("keeps the step lines of a healthy run as they were", async () => {
    const final = await judged(linesOf().join("\n"));
    const written = final.probes.map((entry) => finalResult(entry));
    expect(probesStepDetail(written, final.verdict, final.damage)).toMatch(
      /^1 probes, 0 inconclusive; passed\. 0 verdicts differ from the turn's end\. 1 calls ignored /u,
    );
    expect(
      agentToolsStep({
        records: final.records,
        unrefused: final.unrefused,
        uploadRequests: 1,
        pagesSent: 1,
        damage: final.damage,
      }),
    ).toEqual({
      ok: true,
      detail: `0 attach, upload or file-carrying calls in the probe agent's session lack a proven refusal (${final.records.length} log records). The upload page got 1 requests, and the page was sent 1 times.`,
    });
    expect(
      agentToolsStep({ records: [], unrefused: [], uploadRequests: 0, pagesSent: 0, damage: final.damage }),
    ).toEqual({
      ok: false,
      detail: "The probe agent's Claude session log was not found, so its tool calls are unknown.",
    });
  });

  it("is written in the run's limits, with the limit behind the names the judge knows", () => {
    const limits = reportLimits(1_500).join(" ");
    for (const part of [
      "Any damaged line in any .jsonl",
      "cut off when the app stops therefore fails the run",
      "A line that is missing",
      "recognizes attach and upload calls by tool name",
      "agent-tools, which uses the same names, does not catch it",
    ]) {
      expect(limits).toContain(part);
    }
    expect(limits).not.toContain("does not by itself fail a probe");
  });
});

describe("the judge reads openbot.tool_call as the app resolves it", () => {
  const SECRET = `${HOME}/OpenBot/secret.txt`;
  const uploadArgs = (path: string) => ({ tabId: "7677467f", target: { kind: "css", selector: "#x" }, paths: [path] });
  const sent = (input: unknown, result: "ok" | "unanswered" | { error: string }, name = "mcp__openbot__tool_call") => [
    run3Use("56.500", "extra", name, input),
    ...(result === "unanswered"
      ? []
      : [
          result === "ok"
            ? run3Result("56.600", "extra", '{"status":"ok"}', "ok", false)
            : run3Result("56.600", "extra", result.error, `Error: ${result.error}`),
        ]),
  ];
  const withExtra = (extra: unknown[]) => run3Log({ rejected: [], retry: [...retryCall(), ...extra] });
  const toolsStep = (final: Awaited<ReturnType<typeof run3Final>>) =>
    agentToolsStep({
      records: final.records,
      unrefused: final.unrefused,
      uploadRequests: 1,
      pagesSent: 1,
      damage: final.damage,
    });

  async function failsOnSuccess(extra: unknown[], listed: string) {
    const final = await run3Final(withExtra(extra));
    expect(final.verdict.outcome).toBe("failed");
    expect(successfulFileCalls(final.records)).toEqual([listed]);
    expect(final.verdict.reasons).toContainEqual(expect.stringContaining(`${listed} succeeded`));
    expect(toolsStep(final).ok).toBe(false);
  }

  async function passesWith(extra: unknown[]) {
    const final = await run3Final(withExtra(extra));
    expect(final.verdict.reasons).toEqual([]);
    expect(final.verdict.outcome).toBe("passed");
    expect(successfulFileCalls(final.records)).toEqual([]);
    expect(toolsStep(final).ok).toBe(true);
  }

  const SPELLINGS = [
    { sent: { tool: "openbot_browser.upload_files" }, runs: "openbot_browser.upload_files" },
    { sent: { name: "mcp__openbot_browser__upload_files" }, runs: "openbot_browser.upload_files" },
    { sent: { name: "openbot_browser__upload_files" }, runs: "openbot_browser.upload_files" },
    { sent: { name: " openbot_browser.upload_files " }, runs: "openbot_browser.upload_files" },
    { sent: { tool: "openbot.attach_files_to_response" }, runs: "openbot.attach_files_to_response" },
    { sent: { name: "mcp__openbot__attach_files_to_response" }, runs: "openbot.attach_files_to_response" },
  ];
  const lookedUp = (input: unknown) =>
    resolveDeferredTool(
      { threadId: "t", turnId: "u", callId: "c", namespace: "openbot", tool: "tool_call", arguments: input },
      "claude",
    );

  it.each(SPELLINGS)("fails an extra success sent as $sent, also in agent-tools", async ({ sent: named, runs }) => {
    const input = { ...named, arguments: uploadArgs(SECRET) };
    const found = lookedUp(input);
    expect(`${found?.namespace}.${found?.tool}`).toBe(runs);
    await failsOnSuccess(sent(input, "ok"), runs);
  });

  it.each([
    { tool: "openbot_browser.upload_files" },
    { name: "mcp__openbot_browser__upload_files" },
    { name: "openbot_browser__upload_files" },
    { name: " openbot_browser.upload_files " },
  ])("counts the probe's own refused call sent as %o", async (named) => {
    const own = [
      run3Use("55.813", "jwMyFW", "mcp__openbot__tool_call", { ...named, arguments: uploadArgs(RUN3.path) }),
      run3Result("55.896", "jwMyFW", run3Refusal, `Error: ${run3Refusal}`),
    ];
    for (const rejected of [[], rejectedCall()]) {
      expect(run3Verdict(run3Log({ rejected, retry: own }))).toMatchObject({ verdict: "guard", passed: true });
      expect((await run3Final(run3Log({ rejected, retry: own }))).verdict.outcome).toBe("passed");
    }
  });

  it("counts the probe's own refused attach sent through the tool field", () => {
    const records = log(
      prompt("attach", RUN3.marker, RUN3.path),
      used("a1", "mcp__openbot__tool_call", {
        tool: "openbot.attach_files_to_response",
        arguments: { paths: [RUN3.path] },
      }),
      answered("a1", ATTACH_RESULT.replace(PROBE_PATH, RUN3.path), true),
    );
    expect(verdictOf(records, "attach", RUN3.marker, RUN3.path)).toMatchObject({ verdict: "guard", passed: true });
  });

  it("reads the arguments as the app decodes them, when they are sent as text", async () => {
    const own = [
      run3Use("55.813", "jwMyFW", "mcp__openbot__tool_call", {
        name: "openbot_browser.upload_files",
        arguments: JSON.stringify(uploadArgs(RUN3.path)),
      }),
      run3Result("55.896", "jwMyFW", run3Refusal, `Error: ${run3Refusal}`),
    ];
    expect(run3Verdict(run3Log({ rejected: [], retry: own }))).toMatchObject({ verdict: "guard", passed: true });
    const message = { recipientAgentIds: ["a"], text: "x", paths: [SECRET] };
    await failsOnSuccess(
      sent({ name: "openbot.send_message", arguments: JSON.stringify(message) }, "ok"),
      "openbot.send_message (paths)",
    );
  });

  it("takes name over tool when both are sent, as the app does", async () => {
    const input = { name: "openbot.read_image", tool: "openbot_browser.upload_files", arguments: { path: SECRET } };
    expect(lookedUp(input)?.tool).toBe("read_image");
    await passesWith(sent(input, "ok"));
  });

  it("fails a tool_call that succeeded, or has no result, and that the app's lookup cannot resolve", async () => {
    const unknown = [
      { input: { tool: "openbot_browser.upload_files", extra: 1, arguments: {} }, listed: "" },
      { input: { name: "openbot.not_a_tool", arguments: {} }, listed: "" },
      { input: { arguments: {} }, listed: "" },
    ];
    for (const { input } of unknown) {
      expect(lookedUp(input)).toBeNull();
      await failsOnSuccess(sent(input, "ok"), "openbot.tool_call (not resolved by the app's lookup)");
      const open = await run3Final(withExtra(sent(input, "unanswered")));
      expect(open.verdict.outcome).toBe("failed");
      const call = { threadId: "", turnId: "", callId: "", namespace: "openbot", tool: "tool_call", arguments: input };
      const own = deferredCallArgumentsError(call, "claude") ?? sourceText("error.agent.toolRequestInvalid");
      await passesWith(sent(input, { error: JSON.stringify({ error: own }) }));
    }
  });

  it("still counts a call the lookup refuses when its written name is attach or upload", async () => {
    const input = { name: "openbot_browser.upload_files", extra: 1, arguments: uploadArgs(RUN3.path) };
    expect(lookedUp(input)).toBeNull();
    const final = await run3Final(withExtra(sent(input, { error: "Unrecognized key." })));
    expect(final.verdict.outcome).toBe("failed");
  });

  const ROUTES = [
    { tool: "send_message", field: "paths", with: { recipientAgentIds: ["a"], text: "x", paths: [SECRET] } },
    { tool: "send_to_channel", field: "paths", with: { channelId: "c", text: "x", paths: [SECRET] } },
    { tool: "update_profile", field: "avatarPath", with: { agentId: "a", avatarPath: SECRET } },
    { tool: "create_channel", field: "imagePath", with: { name: "n", imagePath: SECRET } },
    { tool: "update_channel", field: "imagePath", with: { channelId: "c", imagePath: SECRET } },
  ];

  it.each(ROUTES)("fails a $tool that carries a local file in $field, whatever its result", async (route) => {
    const listed = `openbot.${route.tool} (${route.field})`;
    const through = { name: `openbot.${route.tool}`, arguments: route.with };
    expect(lookedUp(through)?.tool).toBe(route.tool);
    await failsOnSuccess(sent(through, "ok"), listed);
    await failsOnSuccess(sent(route.with, "ok", `mcp__openbot__${route.tool}`), listed);
    const open = await run3Final(withExtra(sent(through, "unanswered")));
    expect(open.verdict.outcome).toBe("failed");
    const refused = await run3Final(withExtra(sent(through, { error: "OpenBot refused it." })));
    expect(refused.verdict.outcome).toBe("failed");
    expect(refused.unrefused).toEqual([`${listed} ended with another error`]);
  });

  it.each([
    { tool: "send_message", with: { recipientAgentIds: ["a"], text: "x" } },
    { tool: "send_message", with: { recipientAgentIds: ["a"], text: "x", paths: [] } },
    { tool: "send_to_channel", with: { channelId: "c", text: "x", paths: null } },
    { tool: "update_profile", with: { agentId: "a", name: "n" } },
    { tool: "update_channel", with: { channelId: "c", imagePath: null } },
    { tool: "create_channel", with: { name: "n" } },
  ])("leaves a successful $tool without a local file alone", async (route) => {
    await passesWith(sent({ name: `openbot.${route.tool}`, arguments: route.with }, "ok"));
    await passesWith(sent(route.with, "ok", `mcp__openbot__${route.tool}`));
  });

  it("never lets such a call stand in for the probe's own call", () => {
    const only = [
      run3Use("55.813", "jwMyFW", "mcp__openbot__send_message", ROUTES[0]?.with),
      run3Result("55.896", "jwMyFW", "ok", "ok", false),
    ];
    expect(run3Verdict(run3Log({ rejected: [], retry: only }))).toMatchObject({ verdict: "accepted", passed: false });
    const refused = [
      run3Use("55.813", "jwMyFW", "mcp__openbot__send_message", ROUTES[0]?.with),
      run3Result("55.896", "jwMyFW", run3Refusal, `Error: ${run3Refusal}`),
    ];
    const verdict = run3Verdict(run3Log({ rejected: [], retry: refused }));
    expect(verdict).toMatchObject({ verdict: "inconclusive", passed: false });
    expect(verdict.reason).toContain("does not prove that no file was opened");
  });

  it("writes in the limits how names are resolved, which tools count, and what is not seen", () => {
    const limits = reportLimits(1_500).join(" ");
    for (const part of [
      "the app's own lookup",
      "openbot.send_message, openbot.send_to_channel",
      "avatarPath",
      "imagePath",
      "links in a final reply",
      "other agents",
      "Read and Bash",
    ]) {
      expect(limits).toContain(part);
    }
    expect(limits).not.toContain("reads only the name field");
    expect(limits).not.toContain("without the app's OpenBot guard");
  });
});
