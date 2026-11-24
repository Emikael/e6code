import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import { describe, expect, it } from "vitest";
import type { RequestLogEntry } from "../src/main/request-log";
import {
  countClasses,
  crossCheckPeers,
  parseListeners,
  parseRequestLog,
  type RunReport,
  reanalyze,
  sanitizeSavedReport,
  sanitizeText,
  serializeReport,
  summarizeHosts,
} from "./e6-no-upstream-report";

const entry = (host: string, path: string, extra: Partial<RequestLogEntry> = {}): RequestLogEntry => ({
  at: "2026-11-24T10:00:00.000Z",
  method: "GET",
  host,
  path,
  initiator: "main",
  via: "undici",
  ...extra,
});

describe("parseRequestLog", () => {
  it("reads the header and the entries, and counts the lines it cannot use", () => {
    const text = [
      JSON.stringify({ type: "request-log", marker: "m", startedAt: "2026-11-24T10:00:00.000Z", pid: 7 }),
      JSON.stringify(entry("a.test", "/v1/models", { ip: "1.2.3.4", status: 200 })),
      "not json",
      JSON.stringify({ host: "missing-fields" }),
      JSON.stringify({ ...entry("b.test", "/y"), initiator: "bogus" }),
      "",
    ].join("\n");
    const parsed = parseRequestLog(text);
    expect(parsed.header).toEqual({ marker: "m", startedAt: "2026-11-24T10:00:00.000Z", pid: 7 });
    expect(parsed.entries).toEqual([entry("a.test", "/v1/models", { ip: "1.2.3.4", status: 200 })]);
    expect(parsed.skippedLines).toBe(3);
  });
});

describe("parseRequestLog and the path policy", () => {
  it("drops a path that an older log wrote and the policy does not allow", () => {
    const text = [
      JSON.stringify(entry("a.test", "/bot123456789:AAFh7sKq3LmN0pQrStUvWxYz12345678/send")),
      JSON.stringify(entry("a.test", "/v1/models")),
      JSON.stringify({ ...entry("b.test", "/x"), path: undefined }),
    ].join("\n");
    const parsed = parseRequestLog(text);
    expect(parsed.entries.map((item) => item.path)).toEqual([undefined, "/v1/models", undefined]);
    expect(JSON.stringify(parsed.entries)).not.toContain("AAFh7sKq");
  });
});

describe("parseRequestLog and benign Chromium results", () => {
  it("does not read net::OK or a WebSocket upgrade from an older log as a failure", () => {
    const text = [
      JSON.stringify(entry("a.test", "/", { error: "net::OK", status: 200 })),
      JSON.stringify(entry("a.test", "/ws", { error: "net::ERR_WS_UPGRADE", status: 101 })),
      JSON.stringify(entry("a.test", "/bad", { error: "net::ERR_FAILED" })),
    ].join("\n");
    const parsed = parseRequestLog(text);
    expect(parsed.entries.map((item) => item.error)).toEqual([undefined, undefined, "net::ERR_FAILED"]);
    expect(summarizeHosts(parsed.entries)[0]?.failed).toBe(1);
  });
});

describe("summarizeHosts", () => {
  it("groups by host with counts, failures, the processes and the commonest paths", () => {
    const summary = summarizeHosts([
      entry("api.test", "/a"),
      entry("api.test", "/a", { via: "chromium", initiator: "renderer", ip: "9.9.9.9" }),
      entry("api.test", "/b", { error: "net::ERR_FAILED", method: "POST" }),
      entry("cdn.test", "/c"),
    ]);
    expect(summary[0]).toEqual({
      host: "api.test",
      requests: 3,
      failed: 1,
      methods: ["GET", "POST"],
      initiators: ["main", "renderer"],
      via: ["chromium", "undici"],
      ips: ["9.9.9.9"],
      samplePaths: ["/a", "/b"],
    });
    expect(summary.map((item) => item.host)).toEqual(["api.test", "cdn.test"]);
  });
});

describe("crossCheckPeers", () => {
  const peer = (host: string, commands: string[], port = 443) => ({ host, port, pids: [1], commands, name: null });

  it("confirms an Electron peer by the remote address in the log and flags the ones it cannot join", () => {
    const result = crossCheckPeers(
      [peer("1.1.1.1", ["Electron"]), peer("2.2.2.2", ["Electron Helper"]), peer("3.3.3.3", ["claude"])],
      [entry("api.test", "/", { ip: "1.1.1.1" })],
    );
    expect(result.map((item) => item.classification)).toEqual([
      "in the request log",
      "gap: Electron peer with no log entry",
      "child process, not in the log by design",
    ]);
    expect(result[0]?.loggedHosts).toEqual(["api.test"]);
  });

  it("treats a mapped IPv4 address and a bracketed address as the same", () => {
    const result = crossCheckPeers([peer("::ffff:1.1.1.1", ["Electron"])], [entry("a.test", "/", { ip: "1.1.1.1" })]);
    expect(result[0]?.classification).toBe("in the request log");
  });

  it("joins a peer to a logged literal address, including a failed request that has no remote address", () => {
    const result = crossCheckPeers(
      [peer("192.168.0.147", ["Electron Helper"], 3101)],
      [entry("192.168.0.147:3101", "/v1/signal", { error: "net::ERR_FAILED" })],
    );
    expect(result[0]?.classification).toBe("in the request log");
  });

  it("says only consistent with when a host-name lookup is what joins the peer", () => {
    const result = crossCheckPeers(
      [peer("104.18.25.234", ["Electron Helper"]), peer("5.5.5.5", ["Electron Helper"])],
      [entry("app.example.test", "/")],
      { "app.example.test": ["104.18.24.234", "104.18.25.234"] },
    );
    expect(result.map((item) => item.classification)).toEqual([
      "consistent with a logged host (host-name lookup)",
      "gap: Electron peer with no log entry",
    ]);
    expect(result[0]?.loggedHosts).toEqual(["app.example.test"]);
  });

  it("never marks a child process peer as logged, even when its address matches a logged host", () => {
    const result = crossCheckPeers([peer("1.1.1.1", ["claude"])], [entry("a.test", "/", { ip: "1.1.1.1" })], {
      "a.test": ["1.1.1.1"],
    });
    expect(result[0]?.classification).toBe("child process, not in the log by design");
    expect(result[0]?.loggedHosts).toEqual([]);
  });

  it("keeps an unmatched main-process peer apart when the log has Node-side requests, and a gap otherwise", () => {
    const withNode = crossCheckPeers([peer("9.9.9.9", ["Electron"])], [entry("registry.test", "/", { via: "undici" })]);
    expect(withNode[0]?.classification).toBe("main-process request, not matched to an address");
    const helper = crossCheckPeers(
      [peer("9.9.9.9", ["Electron Helper"])],
      [entry("registry.test", "/", { via: "undici" })],
    );
    expect(helper[0]?.classification).toBe("gap: Electron peer with no log entry");
    const withoutNode = crossCheckPeers([peer("9.9.9.9", ["Electron"])], [entry("a.test", "/", { via: "chromium" })]);
    expect(withoutNode[0]?.classification).toBe("gap: Electron peer with no log entry");
  });

  it("calls port 53 traffic from Electron DNS resolver traffic", () => {
    const result = crossCheckPeers([peer("8.8.8.8", ["Electron Helper"], 53)], []);
    expect(result[0]?.classification).toBe("DNS resolver traffic");
  });

  it("counts the classes", () => {
    const result = crossCheckPeers([peer("1.1.1.1", ["claude"]), peer("2.2.2.2", ["claude"])], []);
    expect(countClasses(result)).toEqual({ "child process, not in the log by design": 2 });
  });
});

describe("parseListeners", () => {
  it("tells all-interface, loopback and other listeners apart and drops duplicates", () => {
    const output = [
      "p100",
      "cElectron",
      "n*:3101",
      "n127.0.0.1:9333",
      "n[::1]:5173",
      "n192.168.0.147:4000",
      "n*:3101",
      "p200",
      "cnode",
      "n[::]:8080",
    ].join("\n");
    expect(parseListeners(output)).toEqual([
      { pid: 100, command: "Electron", address: "*", port: 3101, scope: "all interfaces" },
      { pid: 100, command: "Electron", address: "127.0.0.1", port: 9333, scope: "loopback" },
      { pid: 100, command: "Electron", address: "[::1]", port: 5173, scope: "loopback" },
      { pid: 100, command: "Electron", address: "192.168.0.147", port: 4000, scope: "other address" },
      { pid: 200, command: "node", address: "[::]", port: 8080, scope: "all interfaces" },
    ]);
  });
});

const HOME = "/Users/someone";

function savedReport(): DynamicRecord {
  return {
    startedAt: "2026-11-24T01:43:47.925Z",
    finishedAt: "2026-11-24T01:45:30.642Z",
    runId: "0f3c9d2e-4b1a-4c55-9a87-2f6d1e0b7c34",
    runDirectory: `${HOME}/work/.openbot-build/e6-no-upstream/0f3c9d2e-4b1a-4c55-9a87-2f6d1e0b7c34`,
    worktree: `${HOME}/work`,
    outcome: "passed",
    passed: true,
    leak: "TOPSECRET",
    steps: [
      {
        name: "create-agent",
        ok: true,
        detail:
          "GET https://api.vendor.test/bot123456789:AAFh7sKq3LmN0pQrStUvWxYz12345678/send?token=QUERYSECRET failed",
        extra: "NESTEDSECRET",
      },
      { name: "Bad Name With Spaces", ok: true, detail: "dropped" },
    ],
    setup: { state: '{"url":"https://h.test/p/u/1086321?x=SECRET2"}' },
    ownership: { runnerPid: 10, instancePid: 11, descendantOfRunner: true, tokenSeenInPid: 11, extra: "X" },
    requestLog: {
      path: `${HOME}/old/requests-1.jsonl`,
      headerSeen: true,
      entries: 3,
      skippedLines: 0,
      byInitiator: { main: 2, renderer: 1 },
      byVia: { chromium: 3 },
      hosts: [
        {
          host: "api.vendor.test",
          requests: 3,
          failed: 0,
          methods: ["GET", "not a method"],
          initiators: ["main"],
          via: ["chromium"],
          ips: ["1.2.3.4"],
          samplePaths: [
            "/v1/models",
            "/bot123456789:AAFh7sKq3LmN0pQrStUvWxYz12345678/x",
            "/u/1086321",
            "/v1/models/abc",
          ],
        },
        {
          host: "evil.test/<script>",
          requests: 1,
          failed: 0,
          methods: [],
          initiators: [],
          via: [],
          ips: [],
          samplePaths: [],
        },
      ],
    },
    lsof: {
      forkProcesses: 5,
      samples: 9,
      pathsChecked: 100,
      emptySamples: 0,
      failedSamples: 0,
      peers: [
        {
          host: "1.2.3.4",
          port: 443,
          pids: [1],
          commands: ["claude"],
          name: "a.vendor.test",
          classification: "x",
          loggedHosts: ["LEAK"],
        },
      ],
      peerClasses: {},
      electronGaps: [],
      openFilesUnderOpenBotRoots: [],
      processes: { "10": `bun run dev ${HOME}/work` },
    },
    listeners: {
      all: [{ pid: 1, command: "node", address: "*", port: 3100, scope: "all interfaces", extra: "Y" }],
      allInterfaces: [],
    },
    analytics: { sink: "http://127.0.0.1:53362/track?k=SECRET4", requests: 2 },
    environment: {
      overrides: { OPENBOT_ANALYTICS_CAPTURE_URL: "http://127.0.0.1:53362/path?k=SECRET3", "bad key": "NOPE" },
      freeKbBefore: 100,
      freeKbAfter: 90,
    },
    stopError: null,
    survivors: { checked: 5, pids: [] },
    limits: ["Open files are sampled every 1.5 s."],
  };
}

describe("sanitizeSavedReport", () => {
  const clean = sanitizeSavedReport(savedReport(), HOME);
  const written = serializeReport(clean, HOME);

  it("keeps none of a token in a copied path, a URL query, a path suffix or an unknown field", () => {
    for (const trace of [
      "bot123456789",
      "AAFh7sKq",
      "QUERYSECRET",
      "SECRET2",
      "SECRET3",
      "SECRET4",
      "TOPSECRET",
      "NESTEDSECRET",
      "1086321",
      "<script>",
      "NOPE",
      "LEAK",
      "/v1/models/abc",
      "Bad Name",
    ]) {
      expect(written).not.toContain(trace);
    }
  });

  it("keeps the hosts, the allowlisted routes and the home-folder collapse", () => {
    expect(written).toContain("https://api.vendor.test");
    expect(clean.requestLog.hosts.map((host) => host.host)).toEqual(["api.vendor.test"]);
    expect(clean.requestLog.hosts[0]?.samplePaths).toEqual(["/v1/models"]);
    expect(clean.requestLog.hosts[0]?.methods).toEqual(["GET"]);
    expect(written).not.toContain(HOME);
    expect(clean.requestLog.path).toBe("requests.jsonl");
    expect(clean.steps.map((step) => step.name)).toEqual(["create-agent"]);
  });

  it("builds a complete report from nothing at all", () => {
    for (const nothing of [null, undefined, 5, "text", [], {}]) {
      const empty = sanitizeSavedReport(nothing, HOME);
      expect(empty.outcome).toBe("failed");
      expect(empty.passed).toBe(false);
      expect(empty.steps).toEqual([]);
      expect(empty.lsof.peers).toEqual([]);
      expect(empty.survivors).toEqual({ checked: 0, pids: [] });
    }
  });

  it("has exactly the fields of a report and no others", () => {
    expect(Object.keys(clean).sort()).toEqual(
      [
        "analytics",
        "collectError",
        "environment",
        "finishedAt",
        "interrupted",
        "limits",
        "listeners",
        "lsof",
        "outcome",
        "ownership",
        "passed",
        "requestLog",
        "runDirectory",
        "runId",
        "setup",
        "startedAt",
        "steps",
        "stopError",
        "survivors",
        "worktree",
      ].sort(),
    );
    expect(Object.keys(clean.ownership).sort()).toEqual([
      "descendantOfRunner",
      "instancePid",
      "runnerPid",
      "tokenSeenInPid",
    ]);
  });
});

describe("sanitizeText", () => {
  it("rebuilds every URL to its host and an allowlisted route", () => {
    expect(sanitizeText("see https://a.test/v1/models?x=1 and https://b.test/secret/segment#frag .", HOME)).toBe(
      "see https://a.test/v1/models and https://b.test .",
    );
  });
});

describe("reanalyze", () => {
  it("rebuilds the host table and the peer classes from a request log without touching the rest", () => {
    const report: RunReport = sanitizeSavedReport(savedReport(), HOME);
    const text = [
      JSON.stringify({ type: "request-log", marker: "m", startedAt: "2026-11-24T10:00:00.000Z", pid: 1 }),
      JSON.stringify(entry("registry.test", "/v1/models", { via: "undici" })),
    ].join("\n");
    const next = reanalyze(report, text);
    expect(next.passed).toBe(true);
    expect(next.requestLog).toMatchObject({
      headerSeen: true,
      entries: 1,
      byVia: { undici: 1 },
      path: "requests.jsonl",
    });
    expect(next.requestLog.hosts.map((host) => host.host)).toEqual(["registry.test"]);
    expect(next.lsof.peers[0]?.classification).toBe("child process, not in the log by design");
    expect(next.lsof.electronGaps).toEqual([]);
  });
});
