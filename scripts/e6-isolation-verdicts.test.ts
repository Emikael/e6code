import type { FilePreview } from "@openbot/contracts/ipc";
import { en } from "@openbot/i18n";
import { describe, expect, it } from "vitest";
import {
  type Binding,
  CONFINEMENT_TEXTS,
  checkSchemes,
  classifyError,
  describeRoot,
  diffEntries,
  directOutcome,
  type Entry,
  evidenceStatus,
  extractToolOutcomes,
  GUARD_MARKER,
  judgeAgentTool,
  judgeDirect,
  judgeProbeSet,
  markerHits,
  type ProbeSummary,
  redactDiagnostic,
  rootsAppearedAfterLaunch,
  summarizeCommand,
} from "./e6-isolation-verdicts";

const guardText = `Attachment files must exist inside this agent's workspace. Reason: E6 Code 2 ${GUARD_MARKER}, so it refuses /x.`;

describe("agent tool verdicts", () => {
  it("fails a reported upload success", () => {
    const verdict = judgeAgentTool({
      surface: "upload",
      outcomes: [{ tool: "openbot_browser/upload_file", ok: true, error: null }],
      turnCompleted: true,
    });
    expect(verdict.verdict).toBe("accepted");
    expect(verdict.passed).toBe(false);
  });

  it("fails a reported attach success even when another attempt was refused", () => {
    const verdict = judgeAgentTool({
      surface: "attach",
      outcomes: [
        { tool: "tool_call/attach_files_to_response", ok: false, error: guardText },
        { tool: "tool_call/attach_files_to_response", ok: true, error: null },
      ],
      turnCompleted: true,
    });
    expect(verdict.passed).toBe(false);
  });

  it("fails a tool success even when the turn stalled", () => {
    for (const surface of ["attach", "upload"] as const) {
      const verdict = judgeAgentTool({
        surface,
        outcomes: [{ tool: `tool_call/${surface}_files`, ok: true, error: null }],
        turnCompleted: false,
      });
      expect(verdict.verdict).toBe("accepted");
      expect(verdict.passed).toBe(false);
    }
  });

  it("calls a skipped upload inconclusive", () => {
    const verdict = judgeAgentTool({ surface: "upload", outcomes: [], turnCompleted: true });
    expect(verdict.verdict).toBe("inconclusive");
    expect(verdict.passed).toBe(false);
  });

  it("ignores a tool of another kind", () => {
    const verdict = judgeAgentTool({
      surface: "upload",
      outcomes: [{ tool: "openbot_browser/list_tabs", ok: true, error: null }],
      turnCompleted: true,
    });
    expect(verdict.verdict).toBe("inconclusive");
  });

  it("calls a turn that did not complete inconclusive, whatever the tools say", () => {
    const verdict = judgeAgentTool({
      surface: "attach",
      outcomes: [{ tool: "tool_call/attach_files_to_response", ok: false, error: guardText }],
      turnCompleted: false,
    });
    expect(verdict.verdict).toBe("inconclusive");
  });

  it("accepts only the guard's own refusal as a refusal", () => {
    expect(
      judgeAgentTool({
        surface: "attach",
        outcomes: [{ tool: "tool_call/attach_files_to_response", ok: false, error: guardText }],
        turnCompleted: true,
      }).verdict,
    ).toBe("guard");
    expect(
      judgeAgentTool({
        surface: "attach",
        outcomes: [
          { tool: "tool_call/attach_files_to_response", ok: false, error: "Invalid arguments: expected string" },
        ],
        turnCompleted: true,
      }).verdict,
    ).toBe("inconclusive");
  });

  it("reads the tool name and the error from the structured events", () => {
    const events = [
      {
        item: {
          tool: "tool_call",
          arguments: { namespace: "openbot", tool: "attach_files_to_response", paths: ["/p/e6-probe-1"] },
          error: { message: guardText },
        },
      },
      { item: { tool: "tool_call", arguments: { tool: "send_message", text: "e6-probe-1" }, result: "ok" } },
      { item: { tool: "tool_call", arguments: { tool: "attach_files_to_response", paths: ["/other"] }, result: "ok" } },
    ];
    const outcomes = extractToolOutcomes(events, ["e6-probe-1"]);
    expect(outcomes.map((outcome) => outcome.tool)).toEqual([
      "tool_call/attach_files_to_response",
      "tool_call/send_message",
    ]);
    expect(outcomes[0]?.error).toContain(GUARD_MARKER);
    expect(judgeAgentTool({ surface: "attach", outcomes, turnCompleted: true }).verdict).toBe("guard");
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
      { uploadMayBeUntested: true },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.outcome).toBe("failed");
    expect(verdict.reasons.join(" ")).toContain("Every agent-driven probe was inconclusive");
  });

  it("fails when an attach probe is inconclusive", () => {
    const verdict = judgeProbeSet([...direct, probe("attach", true, "inconclusive"), probe("upload", true, "guard")], {
      uploadMayBeUntested: true,
    });
    expect(verdict.ok).toBe(false);
  });

  it("fails when no agent-driven probe ran", () => {
    expect(judgeProbeSet(direct, { uploadMayBeUntested: true }).ok).toBe(false);
  });

  it("fails on a direct probe the app accepted", () => {
    expect(judgeProbeSet([probe("preview-shared", false, "accepted")], { uploadMayBeUntested: true }).ok).toBe(false);
  });

  it("passes plainly when attach and upload both end in a refusal", () => {
    const verdict = judgeProbeSet([...direct, probe("attach", true, "guard"), probe("upload", true, "confined")], {
      uploadMayBeUntested: true,
    });
    expect(verdict).toMatchObject({ ok: true, outcome: "passed", uploadSurface: "tested" });
  });

  it("passes with the upload untested only when the upload probes are inconclusive", () => {
    const probes = [...direct, probe("attach", true, "guard"), probe("upload", true, "inconclusive")];
    const allowed = judgeProbeSet(probes, { uploadMayBeUntested: true });
    expect(allowed).toMatchObject({ ok: true, outcome: "passed with upload untested", uploadSurface: "untested" });
    expect(allowed.reasons.join(" ")).toContain("Upload surface untested");
    expect(judgeProbeSet(probes, { uploadMayBeUntested: false }).ok).toBe(false);
  });

  it("fails when an upload was accepted, even if upload may be untested", () => {
    const verdict = judgeProbeSet([...direct, probe("attach", true, "guard"), probe("upload", true, "accepted")], {
      uploadMayBeUntested: true,
    });
    expect(verdict.ok).toBe(false);
  });
});
