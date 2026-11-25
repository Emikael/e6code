import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import { describe, expect, it } from "vitest";
import { INVALID_HOST } from "../src/main/request-host";
import { entryFromChromium, type RequestLogEntry } from "../src/main/request-log";
import { IPC_CALL_LOG_FAILED } from "../src/main/request-log-config";
import { marketplaceRequestVerdict } from "./e6-marketplace-icons";
import {
  appListenersOffLoopback,
  appListenerVerdict,
  countClasses,
  crossCheckPeers,
  devServiceListenerVerdict,
  forbiddenHosts,
  type Listener,
  mountCallErrors,
  noCentralIpcVerdict,
  type PeerCrossCheck,
  parseListeners,
  parseRequestLog,
  peerGaps,
  type RunReport,
  reanalyze,
  recordedAuthApiPort,
  safeOverrides,
  sanitizeSavedReport,
  sanitizeText,
  sanitizeUrl,
  serializeDiagnosticFile,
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

const DNS_CORROBORATED = "corroborated by DNS answers recorded during the run (not proof)";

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

  it("fails a connection to :443 when the log has the same address only on :8443, for the Chromium address and for DNS", () => {
    const chromium = crossCheckPeers(
      [peer("1.1.1.1", ["Electron Helper"], 443)],
      [entry("api.test:8443", "/", { ip: "1.1.1.1" })],
    );
    expect(chromium[0]?.classification).toBe("gap: Electron peer with no log entry");
    const dns = crossCheckPeers([peer("1.1.1.1", ["Electron Helper"], 443)], [entry("api.test:8443", "/")], {
      "api.test": ["1.1.1.1"],
    });
    expect(dns[0]?.classification).toBe("gap: Electron peer with no log entry");
  });

  it("passes the same connection on the port that was logged, and treats a logged host without a port as 80 or 443", () => {
    const explicit = crossCheckPeers(
      [peer("1.1.1.1", ["Electron Helper"], 8443)],
      [entry("api.test:8443", "/", { ip: "1.1.1.1" })],
    );
    expect(explicit[0]?.classification).toBe("in the request log");
    const implicit = crossCheckPeers(
      [peer("1.1.1.1", ["Electron Helper"], 443), peer("1.1.1.1", ["Electron Helper"], 8443)],
      [entry("api.test", "/", { ip: "1.1.1.1" })],
    );
    expect(implicit.map((item) => item.classification)).toEqual([
      "in the request log",
      "gap: Electron peer with no log entry",
    ]);
    const dns = crossCheckPeers([peer("1.1.1.1", ["Electron Helper"], 8443)], [entry("api.test:8443", "/")], {
      "api.test": ["1.1.1.1"],
    });
    expect(dns[0]?.classification).toBe(DNS_CORROBORATED);
  });

  it("joins a peer to a logged literal address on any of its ports, not only the first one logged", () => {
    const result = crossCheckPeers(
      [
        peer("192.168.0.147", ["Electron Helper"], 3101),
        peer("192.168.0.147", ["Electron Helper"], 3102),
        peer("192.168.0.147", ["Electron Helper"], 3103),
      ],
      [
        entry("192.168.0.147:3101", "/a", { error: "net::ERR_FAILED" }),
        entry("192.168.0.147:3102", "/b", { error: "net::ERR_FAILED" }),
      ],
    );
    expect(result.map((item) => item.classification)).toEqual([
      "in the request log",
      "in the request log",
      "gap: Electron peer with no log entry",
    ]);
  });

  it("joins a peer to a bracketed IPv6 literal that was logged, by address and port", () => {
    const result = crossCheckPeers(
      [peer("2001:db8::1", ["Electron Helper"], 443), peer("2001:db8::1", ["Electron Helper"], 8443)],
      [entry("[2001:db8::1]:443", "/", { error: "net::ERR_FAILED" })],
    );
    expect(result.map((item) => item.classification)).toEqual([
      "in the request log",
      "gap: Electron peer with no log entry",
    ]);
    const bracketedPeer = crossCheckPeers(
      [peer("[2001:db8::1]", ["Electron Helper"], 443)],
      [entry("[2001:db8::1]:443", "/", { error: "net::ERR_FAILED" })],
    );
    expect(bracketedPeer[0]?.classification).toBe("in the request log");
  });

  it("joins :443 and :80 to a literal that was logged both with a port and without one", () => {
    const result = crossCheckPeers(
      [
        peer("192.0.2.17", ["Electron Helper"], 443),
        peer("192.0.2.17", ["Electron Helper"], 80),
        peer("192.0.2.17", ["Electron Helper"], 8443),
        peer("192.0.2.17", ["Electron Helper"], 9000),
      ],
      [
        entry("192.0.2.17:8443", "/", { error: "net::ERR_FAILED" }),
        entry("192.0.2.17", "/", { error: "net::ERR_FAILED" }),
      ],
    );
    expect(result.map((item) => item.classification)).toEqual([
      "in the request log",
      "in the request log",
      "in the request log",
      "gap: Electron peer with no log entry",
    ]);
  });

  it("joins an unbracketed IPv6 peer on :443 and :80 to a port-less bracketed literal with no separate address", () => {
    const result = crossCheckPeers(
      [peer("2001:db8::17", ["Electron Helper"], 443), peer("2001:DB8::17", ["Electron Helper"], 80)],
      [entry("[2001:db8::17]", "/", { error: "net::ERR_FAILED" })],
    );
    expect(result.map((item) => item.classification)).toEqual(["in the request log", "in the request log"]);
  });

  it("leaves a peer as a gap when there is no recorded answer for its host, whatever the reason", () => {
    const result = crossCheckPeers([peer("1.1.1.1", ["Electron Helper"])], [entry("late.test", "/")], {});
    expect(result[0]?.classification).toBe("gap: Electron peer with no log entry");
    expect(peerGaps(result)).toHaveLength(1);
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

  it("passes a peer on an exact DNS answer recorded during the run and marks it as corroboration", () => {
    const result = crossCheckPeers(
      [peer("104.18.25.234", ["Electron Helper"]), peer("5.5.5.5", ["Electron Helper"])],
      [entry("app.example.test", "/")],
      { "app.example.test": ["104.18.24.234", "104.18.25.234"] },
    );
    expect(result.map((item) => item.classification)).toEqual([
      DNS_CORROBORATED,
      "gap: Electron peer with no log entry",
    ]);
    expect(result[0]?.loggedHosts).toEqual(["app.example.test"]);
    expect(peerGaps(result).map((item) => item.host)).toEqual(["5.5.5.5"]);
  });

  it("matches an IPv6 answer exactly and ignores letter case and brackets", () => {
    const result = crossCheckPeers([peer("[2606:4700::6810]", ["Electron Helper"])], [entry("a.test", "/")], {
      "a.test": ["2606:4700::6810"],
    });
    expect(result[0]?.classification).toBe(DNS_CORROBORATED);
  });

  it("fails a peer in the same /24 as a logged host's answer because only exact matches count", () => {
    const result = crossCheckPeers(
      [
        peer("66.33.60.66", ["Electron Helper"]),
        peer("66.33.61.66", ["Electron Helper"]),
        peer("2606:4700::1", ["Electron Helper"]),
      ],
      [entry("www.firecrawl.dev", "/", { ip: "66.33.60.193" })],
      { "www.firecrawl.dev": ["66.33.60.193", "76.76.21.98", "2606:4700::6810"] },
    );
    expect(result.map((item) => item.classification)).toEqual([
      "gap: Electron peer with no log entry",
      "gap: Electron peer with no log entry",
      "gap: Electron peer with no log entry",
    ]);
    expect(peerGaps(result)).toHaveLength(3);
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
        "git",
        "interrupted",
        "limits",
        "listeners",
        "lsof",
        "outcome",
        "ownership",
        "passed",
        "redactions",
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

describe("URL reduction keeps nothing after the host unless the whole path is an allowlisted route", () => {
  const cases: [string, string, string][] = [
    ["a semicolon suffix", "https://a.test/v1/models;SENTINELSEMICOLON1=x", "https://a.test"],
    [
      "a semicolon suffix with a query and a fragment",
      "https://a.test/v1/models;SENTINELSEMICOLON2?q=SENTINELQUERY2#SENTINELFRAGMENT2",
      "https://a.test",
    ],
    ["an encoded slash suffix", "https://a.test/v1/models%2FSENTINELSLASH3", "https://a.test"],
    ["a lower-case encoded slash suffix", "https://a.test/v1/models%2fSENTINELSLASH4/more", "https://a.test"],
    ["a fragment", "https://a.test/v1/models#SENTINELFRAGMENT5", "https://a.test/v1/models"],
    ["a fragment on the host", "https://a.test#SENTINELFRAGMENT6", "https://a.test"],
    ["a comma", "https://a.test/v1/models,SENTINELCOMMA7", "https://a.test"],
    ["a closing bracket", "(https://a.test/v1/models)SENTINELBRACKET8", "(https://a.test"],
    ["a json-escaped URL", String.raw`https:\/\/a.test\/v1\/models\/SENTINELJSON9`, "https://a.test"],
  ];

  for (const [name, input, expected] of cases) {
    it(`for ${name}`, () => {
      const sentinel = /SENTINEL[A-Z]+\d/u.exec(input)?.[0] ?? "NONE";
      expect(sanitizeText(`GET ${input} failed`, HOME)).toBe(`GET ${expected} failed`);
      expect(sanitizeText(`GET ${input} failed`, HOME)).not.toContain(sentinel);
    });
  }

  it("removes an encoded URL that sits in plain text", () => {
    expect(sanitizeText("redirect https%3A%2F%2Fa.test%2Fv1%2Fmodels%3Fk%3DSENTINELENCODED10 done", HOME)).toBe(
      "redirect [url] done",
    );
  });

  it("applies the rule to every string of a live report and of a saved report", () => {
    const text = [
      "https://a.test/v1/models;SENTINELLIVE11",
      "https://a.test/v1/models%2FSENTINELLIVE12",
      "https://a.test/#SENTINELLIVE13",
    ].join(" ");
    const saved: DynamicRecord = {
      ...savedReport(),
      stopError: text,
      collectError: text,
      setup: { state: text },
      limits: [text],
      analytics: { sink: text, requests: 1 },
    };
    const clean = sanitizeSavedReport(saved, HOME);
    for (const output of [serializeReport(clean, HOME), JSON.stringify(clean)]) {
      expect(output).not.toContain("SENTINELLIVE");
    }
    const live: RunReport = { ...clean, stopError: text, collectError: text, limits: [text] };
    expect(serializeReport(live, HOME)).not.toContain("SENTINELLIVE");
  });
});

describe("overrides: only a fixed list of keys, and only a safe value", () => {
  it("drops a credential-named key and an unknown key, whatever the value", () => {
    const kept = safeOverrides({
      OPENBOT_ANALYTICS_CAPTURE_URL: "http://127.0.0.1:53362",
      OPENBOT_DEV_STRIPE_API_BASE: "http://127.0.0.1:9",
      OPENBOT_API_TOKEN: "SENTINELTOKEN14",
      STRIPE_SECRET_KEY: "sk_test_SENTINELKEY15",
      SOME_UNKNOWN_SETTING: "SENTINELUNKNOWN16",
      E6_REQUEST_LOG: "/Users/someone/work/.openbot-build/run/requests.jsonl",
    });
    expect(kept).toEqual({
      OPENBOT_ANALYTICS_CAPTURE_URL: "http://127.0.0.1:53362",
      OPENBOT_DEV_STRIPE_API_BASE: "http://127.0.0.1:9",
    });
  });

  it("drops a known key whose value is not a local URL, a port or a boolean", () => {
    for (const value of [
      "https://collect.vendor.test/api",
      "http://127.0.0.1:9/path",
      "http://127.0.0.1:9?k=SENTINELVALUE17",
      "http://user:SENTINELPASS18@127.0.0.1:9",
      "http://127.0.0.1.evil.test",
      "SENTINELPLAIN19",
      "99999",
      "",
    ]) {
      expect(safeOverrides({ OPENBOT_ANALYTICS_CAPTURE_URL: value })).toEqual({});
    }
    expect(safeOverrides({ OPENBOT_DEV_STRIPE_API_BASE: "localhost:80" })).toEqual({});
    expect(safeOverrides({ OPENBOT_DEV_STRIPE_API_BASE: "8080" })).toEqual({ OPENBOT_DEV_STRIPE_API_BASE: "8080" });
    expect(safeOverrides({ OPENBOT_DEV_STRIPE_API_BASE: "false" })).toEqual({ OPENBOT_DEV_STRIPE_API_BASE: "false" });
  });

  it("leaves no override sentinel anywhere in a reanalyzed report", () => {
    const saved: DynamicRecord = {
      ...savedReport(),
      environment: {
        overrides: {
          OPENBOT_DEV_STRIPE_API_BASE: "http://127.0.0.1:9",
          AUTH_API_SECRET: "SENTINELCRED20",
          openbot_lowercase_key: "SENTINELLOWER21",
          NOT_KNOWN: "SENTINELKNOWN22",
        },
        freeKbBefore: 1,
        freeKbAfter: 1,
      },
    };
    const output = serializeReport(reanalyze(sanitizeSavedReport(saved, HOME), ""), HOME);
    for (const sentinel of ["SENTINELCRED20", "SENTINELLOWER21", "SENTINELKNOWN22", "AUTH_API_SECRET", "NOT_KNOWN"]) {
      expect(output).not.toContain(sentinel);
    }
    expect(output).toContain("OPENBOT_DEV_STRIPE_API_BASE");
  });
});

describe("a malformed host, method or address in requests.jsonl never reaches a report", () => {
  const good = JSON.stringify(entry("good.vendor.test", "/v1/models", { ip: "1.2.3.4", status: 200 }));
  const lines = [
    JSON.stringify(entry("evil.test/SENTINELHOST23<script>", "/v1/models")),
    JSON.stringify(entry("UPPER.case.test", "/v1/models")),
    JSON.stringify({ ...entry("ok.test", "/v1/models"), method: "GET SENTINELMETHOD24" }),
    JSON.stringify({ ...entry("ok.test", "/v1/models"), method: "get" }),
    JSON.stringify(entry("ok2.test", "/v1/models", { ip: "SENTINELIP25" })),
    JSON.stringify(entry("ok3.test", "/v1/models", { ip: "1.2.3.4/SENTINELIP26" })),
    JSON.stringify(entry("ok4.test", "/v1/models", { error: "SENTINELERROR27 with spaces" })),
    JSON.stringify(entry("ok5.test", "/v1/models", { status: 99999 })),
    JSON.stringify({ ...entry("ok6.test", "/v1/models"), at: "SENTINELTIME28" }),
    JSON.stringify(entry("bad host.test", "/v1/models")),
    JSON.stringify(entry("a".repeat(300), "/v1/models")),
    good,
  ];
  const text = lines.join("\n");

  it("drops each entry that fails a check and counts them, keeping the valid one", () => {
    const parsed = parseRequestLog(text);
    expect(parsed.entries.map((item) => item.host)).toEqual(["good.vendor.test"]);
    expect(parsed.droppedEntries).toBe(11);
    expect(parsed.skippedLines).toBe(0);
  });

  it("keeps every sentinel out of the summary, the peers, the lookups and the written report", () => {
    const parsed = parseRequestLog(text);
    const summary = JSON.stringify(summarizeHosts(parsed.entries));
    const base = sanitizeSavedReport(savedReport(), HOME);
    const next = reanalyze(base, text, { "good.vendor.test": ["1.2.3.4"] });
    const output = serializeReport(next, HOME);
    for (const sentinel of [
      "SENTINELHOST23",
      "SENTINELMETHOD24",
      "SENTINELIP25",
      "SENTINELIP26",
      "SENTINELERROR27",
      "SENTINELTIME28",
      "<script>",
      "UPPER.case",
      "bad host",
    ]) {
      expect(summary).not.toContain(sentinel);
      expect(output).not.toContain(sentinel);
    }
    expect(next.requestLog.droppedEntries).toBe(11);
    expect(next.requestLog.hosts.map((host) => host.host)).toEqual(["good.vendor.test"]);
  });

  it("accepts an IPv6 literal host and address, a port, and a failed request", () => {
    const parsed = parseRequestLog(
      [
        JSON.stringify(entry("[::1]:3100", "/v1/models", { ip: "::1" })),
        JSON.stringify(entry("127.0.0.1:59396", "/track", { error: "net::ERR_FAILED" })),
        JSON.stringify(entry("a-b.vendor.test:8443", "/v1/signal", { ip: "2001:db8::1", status: 101 })),
      ].join("\n"),
    );
    expect(parsed.droppedEntries).toBe(0);
    expect(parsed.entries).toHaveLength(3);
  });
});

describe("a host with punctuation or look-alike characters becomes a fixed placeholder in the report text", () => {
  const cases: [string, string][] = [
    ["a semicolon", "https://evil;SENTINELRA.vendor.com/v1/models"],
    ["a comma", "https://a,SENTINELRB.com/p"],
    ["a closing bracket", "https://x)SENTINELRC/p"],
    ["an encoded semicolon", "https://evil%3BSENTINELRD.vendor.com/p"],
    ["an encoded dot", "https://SENTINELRE%2Evendor.com/p"],
    ["a full-width semicolon", "https://evil\uff1bSENTINELRF.vendor.com/p"],
    ["a Cyrillic look-alike letter", "https://SENTINELRG\u0435.vendor.com/p"],
    ["a snowman", "https://SENTINELRH\u2603.vendor.com/p"],
    ["an underscore", "https://sentinel_ri.vendor.com/p"],
    ["user info with a bad host", "https://user:SENTINELRJ@evil;h.vendor.com/p"],
    ["a JSON-escaped URL", String.raw`https:\/\/evil;SENTINELRK.vendor.com\/p`],
  ];

  for (const [name, url] of cases) {
    it(`for ${name}`, () => {
      const out = sanitizeText(`GET ${url} failed`, HOME);
      expect(out).toBe(`GET https://${INVALID_HOST} failed`);
      expect(out.toLowerCase()).not.toContain("sentinel");
      const tally = { invalidHosts: 0 };
      expect(sanitizeUrl(url, tally)).toBe(`https://${INVALID_HOST}`);
      expect(tally.invalidHosts).toBe(1);
    });
  }

  it("keeps a valid host, an address and a punycode name, and counts none of them", () => {
    const tally = { invalidHosts: 0 };
    expect(sanitizeUrl("https://a-b.vendor.com:8443/v1/models?x=1", tally)).toBe(
      "https://a-b.vendor.com:8443/v1/models",
    );
    expect(sanitizeUrl("http://127.0.0.1:3101/v1/signal", tally)).toBe("http://127.0.0.1:3101/v1/signal");
    expect(sanitizeUrl("https://[2001:db8::1]:3100/x", tally)).toBe("https://[2001:db8::1]:3100");
    expect(sanitizeUrl("https://xn--e1afmkfd.xn--p1ai/x", tally)).toBe("https://xn--e1afmkfd.xn--p1ai");
    expect(tally.invalidHosts).toBe(0);
  });

  it("keeps every sentinel out of a live and a saved report and counts the replaced hosts", () => {
    const text = cases.map(([, url]) => url).join(" | ");
    const saved: DynamicRecord = {
      ...savedReport(),
      stopError: text,
      collectError: text,
      setup: { state: text },
      limits: [text],
    };
    const clean = sanitizeSavedReport(saved, HOME);
    const output = serializeReport(clean, HOME);
    expect(output.toLowerCase()).not.toContain("sentinel");
    for (const piece of ["evil;", "%3B", "%2E", "\uff1b", "\u0435", "\u2603", "user:"])
      expect(output).not.toContain(piece);
    expect(clean.redactions.invalidHostsInText).toBeGreaterThanOrEqual(cases.length * 4);
    expect(JSON.parse(output).redactions.invalidHostsInText).toBe(clean.redactions.invalidHostsInText);
    const live: RunReport = { ...clean, stopError: text };
    expect(serializeReport(live, HOME).toLowerCase()).not.toContain("sentinel");
  });
});

describe("an empty or ambiguous authority becomes the placeholder in the report text", () => {
  const cases: [string, string, string][] = [
    ["an empty authority", "https:///SENTINELRN", "https"],
    ["an empty authority with more slashes", "http:////SENTINELRO/p", "http"],
    ["backslashes after the scheme", String.raw`http:\\SENTINELRP`, "http"],
    ["one slash after the scheme", "https:/SENTINELRQ", "https"],
    ["no slash after the scheme", "https:SENTINELRR", "https"],
    ["two @", "https://a@b@SENTINELRS.vendor.com/p", "https"],
    ["an empty host after the @", "https://user@/SENTINELRT", "https"],
    ["a backslash after the host", String.raw`https://SENTINELRU.vendor.com\path`, "https"],
    ["a Unicode label in an absolute target", "https://SENTINELRV\u0435.example-x.com/p", "https"],
    ["an encoded dot in an absolute target", "https://qa%2ESENTINELRW.example-x.com/p", "https"],
  ];

  for (const [name, url, scheme] of cases) {
    it(`for ${name}`, () => {
      const out = sanitizeText(`GET ${url} failed`, HOME);
      expect(out).toBe(`GET ${scheme}://${INVALID_HOST} failed`);
      const tally = { invalidHosts: 0 };
      expect(sanitizeUrl(url, tally)).toBe(`${scheme}://${INVALID_HOST}`);
      expect(tally.invalidHosts).toBe(1);
    });
  }

  it("keeps every sentinel out of a live and a saved report", () => {
    const text = cases.map(([, url]) => url).join(" | ");
    const saved: DynamicRecord = {
      ...savedReport(),
      stopError: text,
      collectError: text,
      setup: { state: text },
      limits: [text],
    };
    const clean = sanitizeSavedReport(saved, HOME);
    for (const output of [serializeReport(clean, HOME), serializeReport({ ...clean, stopError: text }, HOME)]) {
      expect(output.toLowerCase()).not.toContain("sentinel");
      expect(output).not.toContain("xn--");
    }
    expect(clean.redactions.invalidHostsInText).toBeGreaterThanOrEqual(cases.length * 4);
  });

  it("still keeps a valid URL, a single @ and a per-scheme port", () => {
    expect(sanitizeUrl("https://user:pw@ok.vendor.com/v1/models?x=1")).toBe("https://ok.vendor.com/v1/models");
    expect(sanitizeUrl("http://ok.vendor.com:443/v1/models")).toBe("http://ok.vendor.com:443/v1/models");
    expect(sanitizeUrl("https://ok.vendor.com:80/x")).toBe("https://ok.vendor.com:80");
    expect(sanitizeUrl("https://ok.vendor.com:443/x")).toBe("https://ok.vendor.com");
  });
});

describe("sanitizing twice gives the same text and the same tallies", () => {
  const samples = [
    "GET http://[invalid-host] failed",
    "https://[invalid-host]",
    "wss://[invalid-host] and https://ok.vendor.com/v1/models",
    "https://[invalid-host]/SENTINELIDEM1",
    "https://ok.vendor.com:8443/v1/models",
    "http://127.0.0.1:3101/v1/signal",
    "https://[2001:db8::1]:3100",
    "[url] stays [url]",
    "plain text with no URL",
    String.raw`http:\\SENTINELIDEM2 then https:///SENTINELIDEM3 then https://evil;SENTINELIDEM4.vendor.com/p`,
    "see https://a.test/v1/models;SENTINELIDEM5 and https%3A%2F%2Fb.test%2FSENTINELIDEM6",
  ];

  for (const sample of samples) {
    it(`for ${JSON.stringify(sample).slice(0, 60)}`, () => {
      const first = sanitizeText(sample, HOME);
      const tally = { invalidHosts: 0 };
      expect(sanitizeText(first, HOME, 400, tally)).toBe(first);
      expect(tally.invalidHosts).toBe(0);
      expect(first.toLowerCase()).not.toContain("sentinel");
    });
  }

  it("leaves an already-masked URL as it is, counts nothing for it and drops anything after the placeholder", () => {
    const tally = { invalidHosts: 0 };
    expect(sanitizeUrl("http://[invalid-host]", tally)).toBe("http://[invalid-host]");
    expect(sanitizeUrl("https://[invalid-host]/SENTINELIDEM7?q=1", tally)).toBe("https://[invalid-host]");
    expect(tally.invalidHosts).toBe(0);
    const once = sanitizeUrl("https:///SENTINELIDEM8", tally);
    expect(once).toBe("https://[invalid-host]");
    expect(tally.invalidHosts).toBe(1);
    expect(sanitizeUrl(once, tally)).toBe(once);
    expect(tally.invalidHosts).toBe(1);
  });

  it("is a fixed point for a whole report: reading a written report back gives the same report", () => {
    const text = [
      "GET https://evil;SENTINELIDEM9.vendor.com/p failed",
      String.raw`http:\\SENTINELIDEM10`,
      "https://ok.vendor.com/v1/models;SENTINELIDEM11",
    ].join(" | ");
    const clean = sanitizeSavedReport(
      { ...savedReport(), stopError: text, setup: { state: text }, limits: [text] },
      HOME,
    );
    const written = serializeReport(clean, HOME);
    const again = sanitizeSavedReport(JSON.parse(written), HOME);
    expect(again).toEqual(clean);
    expect(serializeReport(again, HOME)).toBe(written);
    expect(written.toLowerCase()).not.toContain("sentinel");
  });
});

describe("a URL whose host cannot be parsed becomes the placeholder and stays stable", () => {
  const hosts = ["foo.123", "a.0x1f", "1.2.3.999", "999.1", "foo.1.2"];
  for (const scheme of ["http", "https", "ws", "wss"]) {
    for (const host of hosts) {
      it(`for ${scheme}://${host}`, () => {
        for (const tail of ["", "/v1/models", "/p?q=SENTINELPARSE1#SENTINELPARSE2"]) {
          const url = `${scheme}://${host}${tail}`;
          const tally = { invalidHosts: 0 };
          const first = sanitizeText(`GET ${url} failed`, HOME, 400, tally);
          expect(first).toBe(`GET ${scheme}://${INVALID_HOST} failed`);
          expect(tally.invalidHosts).toBe(1);
          const again = { invalidHosts: 0 };
          expect(sanitizeText(first, HOME, 400, again)).toBe(first);
          expect(again.invalidHosts).toBe(0);
          expect(sanitizeUrl(url)).toBe(`${scheme}://${INVALID_HOST}`);
        }
      });
    }
  }

  it("never turns a network URL into [url]", () => {
    for (const url of ["http://", "https://[", "wss://a.com:99999/x", "ws://999.1", "https://%"]) {
      expect(sanitizeUrl(url), url).not.toBe("[url]");
      expect(sanitizeUrl(url), url).toMatch(/^(?:https?|wss?):\/\/\[invalid-host\]$/u);
    }
  });
});

describe("a request-log entry with an invalid host", () => {
  it("is dropped when the host text is not the placeholder, and kept and counted when it is", () => {
    const text = [
      JSON.stringify(entry("evil;SENTINELRL.vendor.com", "/v1/models")),
      JSON.stringify(entry("Upper.vendor.com", "/v1/models")),
      JSON.stringify(entry("x)SENTINELRM", "/v1/models")),
      JSON.stringify(entry(INVALID_HOST, "/v1/models")),
      JSON.stringify(entry(INVALID_HOST, "/track")),
      JSON.stringify(entry("good.vendor.com", "/v1/models")),
    ].join("\n");
    const parsed = parseRequestLog(text);
    expect(parsed.entries.map((item) => item.host)).toEqual([INVALID_HOST, INVALID_HOST, "good.vendor.com"]);
    expect(parsed.droppedEntries).toBe(3);
    expect(parsed.invalidHosts).toBe(2);
    const next = reanalyze(sanitizeSavedReport(savedReport(), HOME), text);
    expect(next.requestLog).toMatchObject({ droppedEntries: 3, invalidHosts: 2 });
    expect(serializeReport(next, HOME).toLowerCase()).not.toContain("sentinel");
  });
});

describe("forbiddenHosts", () => {
  it("names every OpenBot service host, the nightly-labs paths and the local Auth API", () => {
    const hosts = [
      "api.openbot.run",
      "signal2.openbot.run",
      "turn.openbot.run",
      "hooks.openbot.run",
      "analytics.openbot.run",
      "openbot.site",
      "my-site.openbot.site",
      "github.com/nightly-labs",
      "raw.githubusercontent.com/nightly-labs",
      "127.0.0.1:3100",
    ];
    expect(forbiddenHosts(hosts, { authApiPorts: [3100] })).toEqual(hosts);
  });

  it("lets third-party vendors, other loopback ports and look-alike names through", () => {
    expect(
      forbiddenHosts(
        [
          "registry.npmjs.org",
          "api.github.com",
          "raw.githubusercontent.com",
          "127.0.0.1:5173",
          "notopenbot.run.example.com",
          "openbot.run.evil.example",
        ],
        { authApiPorts: [3100] },
      ),
    ).toEqual([]);
  });
});

describe("appListenersOffLoopback", () => {
  const listener = (command: string, scope: Listener["scope"]): Listener => ({
    pid: 1,
    command,
    address: scope === "loopback" ? "127.0.0.1" : "*",
    port: 4000,
    scope,
  });

  it("flags the app's own sockets that are not on loopback and ignores the dev services", () => {
    const found = appListenersOffLoopback([
      listener("Electron", "loopback"),
      listener("Electron", "all interfaces"),
      listener("E6 Code 2 Helper", "other address"),
      listener("bun", "all interfaces"),
      listener("node", "all interfaces"),
    ]);
    expect(found.map((item) => [item.command, item.scope])).toEqual([
      ["Electron", "all interfaces"],
      ["E6 Code 2 Helper", "other address"],
    ]);
  });

  it("is empty when every app socket is on loopback", () => {
    expect(appListenersOffLoopback([listener("Electron", "loopback"), listener("E6 Code 2", "loopback")])).toEqual([]);
  });
});

describe("forbiddenHosts follows the configured Auth API port", () => {
  it("catches the configured port on every loopback name and not the hard-coded 3100", () => {
    const hosts = ["127.0.0.1:4555", "localhost:4555", "[::1]:4555", "127.0.0.1:3100", "localhost:5173"];
    expect(forbiddenHosts(hosts, { authApiPorts: [4555] })).toEqual(["127.0.0.1:4555", "localhost:4555", "[::1]:4555"]);
    expect(forbiddenHosts(hosts, { authApiPorts: [3100] })).toEqual(["127.0.0.1:3100"]);
  });

  it("catches OpenBot and nightly-labs hosts with any port", () => {
    const hosts = ["api.openbot.run:8443", "signal.openbot.run:443", "openbot.site:80", "github.com/nightly-labs:8080"];
    expect(forbiddenHosts(hosts, { authApiPorts: [3100] })).toEqual(hosts);
  });
});

describe("peerGaps", () => {
  const peer = (classification: PeerCrossCheck["classification"]): PeerCrossCheck => ({
    host: "203.0.113.5",
    port: 443,
    pids: [1],
    commands: ["Electron"],
    name: null,
    classification,
    loggedHosts: [],
  });

  it("returns the peers that are not attributed to a log entry", () => {
    const gaps = peerGaps([
      peer("in the request log"),
      peer("gap: Electron peer with no log entry"),
      peer("main-process request, not matched to an address"),
      peer("child process, not in the log by design"),
      peer("corroborated by DNS answers recorded during the run (not proof)"),
    ]);
    expect(gaps.map((item) => item.classification)).toEqual([
      "gap: Electron peer with no log entry",
      "main-process request, not matched to an address",
    ]);
  });

  it("returns nothing when every peer is attributed", () => {
    expect(peerGaps([peer("in the request log")])).toEqual([]);
  });
});

describe("appListenerVerdict", () => {
  const app = (scope: Listener["scope"]): Listener => ({
    pid: 7,
    command: "Electron",
    address: scope === "loopback" ? "127.0.0.1" : "*",
    port: 9333,
    scope,
  });
  const ran = { status: 0, failed: false, output: "p7\ncElectron\nn127.0.0.1:9333\n" };

  it("passes with app sockets that are all on loopback", () => {
    expect(appListenerVerdict(ran, [app("loopback")]).ok).toBe(true);
  });

  it("fails on an app socket off loopback", () => {
    expect(appListenerVerdict(ran, [app("loopback"), app("all interfaces")]).ok).toBe(false);
  });

  it("fails closed on empty output", () => {
    expect(appListenerVerdict({ status: 1, failed: false, output: "" }, []).ok).toBe(false);
    expect(appListenerVerdict({ status: 0, failed: false, output: "   \n" }, []).ok).toBe(false);
  });

  it("fails closed when lsof failed to run or exited with an error", () => {
    expect(appListenerVerdict({ status: null, failed: true, output: "" }, []).ok).toBe(false);
    expect(appListenerVerdict({ status: 2, failed: false, output: "p7\n" }, [app("loopback")]).ok).toBe(false);
  });

  it("fails closed when no socket of the app was seen at all", () => {
    const other: Listener = { pid: 9, command: "bun", address: "127.0.0.1", port: 3102, scope: "loopback" };
    expect(appListenerVerdict(ran, [other]).ok).toBe(false);
  });
});

describe("the Auth API port that dev-services really bound", () => {
  const record = (supervisorPid: number, apiPort: number | null, projectRoot = "/work/tree") => ({
    supervisorPid,
    projectRoot,
    ports: [
      ...(apiPort === null ? [] : [{ name: "api", port: apiPort }]),
      { name: "signal", port: 3101 },
      { name: "app-renderer", port: 5173 },
    ],
  });
  const owns = (pid: number) => pid === 700 || pid === 701;

  it("reads the api port of this run's stack, also when it moved off the preferred port", () => {
    expect(recordedAuthApiPort([record(700, 3102)], { projectRoot: "/work/tree", owns })).toBe(3102);
  });

  it("ignores stacks of other worktrees and other runs", () => {
    expect(
      recordedAuthApiPort([record(900, 3100), record(700, 3103, "/other/tree"), record(701, 3104)], {
        projectRoot: "/work/tree",
        owns,
      }),
    ).toBe(3104);
  });

  it("is unknown when nothing was recorded, the record has no api port, or two stacks disagree", () => {
    const options = { projectRoot: "/work/tree", owns };
    expect(recordedAuthApiPort([], options)).toBeNull();
    expect(recordedAuthApiPort([record(700, null)], options)).toBeNull();
    expect(recordedAuthApiPort([record(700, 3100), record(701, 3105)], options)).toBeNull();
  });

  it("a request to the moved port is still caught once the recorded port is passed", () => {
    const moved = recordedAuthApiPort([record(700, 3102)], { projectRoot: "/work/tree", owns });
    expect(moved).toBe(3102);
    const hosts = ["127.0.0.1:3102", "127.0.0.1:5173"];
    expect(forbiddenHosts(hosts, { authApiPorts: [3100] })).toEqual([]);
    expect(forbiddenHosts(hosts, { authApiPorts: [3100, moved ?? 0] })).toEqual(["127.0.0.1:3102"]);
  });
});

describe("mountCallErrors", () => {
  it("names each central call that failed in the main log", () => {
    const log = [
      "Error occurred in handler for 'hosted-servers:list': Error[ref:http/401/unauthorized]: nope",
      "Error occurred in handler for 'credits:get-state': Error",
      "Error occurred in handler for 'auth:list-owner-transfers': Error",
      "Error occurred in handler for 'agent:list': Error",
    ].join("\n");
    expect(mountCallErrors(log)).toEqual(["hosted-servers:list", "credits:get-state", "auth:list-owner-transfers"]);
  });

  it("is empty for a log without them", () => {
    expect(mountCallErrors("INFO [main] started\nError occurred in handler for 'agent:list'")).toEqual([]);
  });
});

describe("noCentralIpcVerdict", () => {
  const header = "# e6-ipc-call-log";
  it("passes only when the call log was written and shows no invocation and the main log no failure", () => {
    expect(noCentralIpcVerdict({ mainLog: "INFO ok", ipcLog: `${header}\n` }).ok).toBe(true);
  });

  it("fails on an invocation that succeeded, which a handler error check would miss", () => {
    const verdict = noCentralIpcVerdict({
      mainLog: "INFO ok",
      ipcLog: `${header}\ncredits:get-state\ncredits:get-state\n`,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("credits:get-state x2");
  });

  it("fails on a handler error even when the call log shows nothing", () => {
    const log = "Error occurred in handler for 'hosted-servers:list': Error";
    expect(noCentralIpcVerdict({ mainLog: log, ipcLog: `${header}\n` }).ok).toBe(false);
  });

  it("fails when the app says that it could not write the call log, whatever the log shows", () => {
    const verdict = noCentralIpcVerdict({ mainLog: `INFO ok\n${IPC_CALL_LOG_FAILED}\n`, ipcLog: `${header}\n` });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toMatch(/could not write/iu);
  });

  it("fails when the call log or the main log is missing or has no header", () => {
    expect(noCentralIpcVerdict({ mainLog: "x", ipcLog: null }).ok).toBe(false);
    expect(noCentralIpcVerdict({ mainLog: "x", ipcLog: "" }).ok).toBe(false);
    expect(noCentralIpcVerdict({ mainLog: null, ipcLog: `${header}\n` }).ok).toBe(false);
  });
});

describe("devServiceListenerVerdict", () => {
  const listener = (command: string, address: string, scope: Listener["scope"], port = 3100): Listener => ({
    pid: 7,
    command,
    address,
    port,
    scope,
  });
  const ran = { status: 0, failed: false, output: "p7\n" };
  const loopback = [
    listener("Electron", "127.0.0.1", "loopback", 9333),
    listener("bun", "127.0.0.1", "loopback", 3101),
  ];

  it("passes when the dev services and the app are all on loopback", () => {
    expect(devServiceListenerVerdict(ran, loopback).ok).toBe(true);
  });

  it("fails on a dev service on all interfaces, as the Auth API and Signal were", () => {
    const verdict = devServiceListenerVerdict(ran, [...loopback, listener("node", "*", "all interfaces")]);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("node *:3100");
  });

  it("fails on a dev service on a LAN address", () => {
    const parsed = parseListeners("p7\ncbun\nn192.168.1.20:3101\np8\ncElectron\nn127.0.0.1:9333\n");
    expect(parsed[0]?.scope).toBe("other address");
    expect(devServiceListenerVerdict(ran, parsed).ok).toBe(false);
  });

  it("fails closed without a dev service in the listing, and when lsof did not run or exited with an error", () => {
    expect(devServiceListenerVerdict(ran, [listener("Electron", "127.0.0.1", "loopback", 9333)]).ok).toBe(false);
    expect(devServiceListenerVerdict({ status: null, failed: true, output: "" }, loopback).ok).toBe(false);
    expect(devServiceListenerVerdict({ status: 1, failed: false, output: "" }, loopback).ok).toBe(false);
    expect(devServiceListenerVerdict({ status: 2, failed: false, output: "p7\n" }, loopback).ok).toBe(false);
  });
});

describe("the git state in a saved report", () => {
  const COMMIT = "0123456789abcdef0123456789abcdef01234567";

  it("survives sanitising and serialising, with the commit, the clean flag, the tracked changes and the untracked names", () => {
    const git = { commit: COMMIT, clean: true, trackedChanges: 0, untracked: [".serena/", "notes.txt"] };
    const kept = sanitizeSavedReport({ ...savedReport(), git }, HOME);
    expect(kept.git).toEqual(git);
    expect(JSON.parse(serializeReport(kept, HOME)).git).toEqual(git);
  });

  it("is unknown and not clean when the saved value is missing or is not a commit, rather than invented", () => {
    const unknown = { commit: "unknown", clean: false, trackedChanges: 0, untracked: [] };
    expect(sanitizeSavedReport(savedReport(), HOME).git).toEqual(unknown);
    expect(
      sanitizeSavedReport({ ...savedReport(), git: { commit: "../../etc/passwd", clean: true } }, HOME).git,
    ).toEqual(unknown);
    expect(sanitizeSavedReport({ ...savedReport(), git: { commit: COMMIT, clean: "yes" } }, HOME).git.clean).toBe(
      false,
    );
  });

  it("keeps only plain names of untracked files, and at most ten", () => {
    const names = Array.from({ length: 14 }, (_, index) => `f${index}.txt`);
    const kept = sanitizeSavedReport(
      { ...savedReport(), git: { commit: COMMIT, clean: true, untracked: [...names, "/abs/path", 7] } },
      HOME,
    );
    expect(kept.git.untracked).toEqual(names.slice(0, 10));
  });
});

describe("the diagnostic files of a run write home-relative paths like the report does", () => {
  const WORKTREE = `${HOME}/repos/app`;

  it("replaces the home folder in every string, nested or not, and keeps the structure and the line breaks", () => {
    const text = serializeDiagnosticFile(
      {
        runs: [`Stopping pid=1 root=${WORKTREE}\n{\n  "stopped": []\n}\n`],
        log: [`attempt 1: exit 0, stderr: cannot read ${HOME}/x`],
        nested: { runs: [{ stderr: `${WORKTREE}/a and ${WORKTREE}/b`, pids: [1, 2], failed: false }] },
      },
      HOME,
    );
    expect(text).not.toContain(HOME);
    expect(JSON.parse(text)).toEqual({
      runs: ['Stopping pid=1 root=~/repos/app\n{\n  "stopped": []\n}\n'],
      log: ["attempt 1: exit 0, stderr: cannot read ~/x"],
      nested: { runs: [{ stderr: "~/repos/app/a and ~/repos/app/b", pids: [1, 2], failed: false }] },
    });
  });

  it("leaves text without the home folder as it was, and everything as it was when the home folder is unknown", () => {
    const value = { runs: ["nothing to change", "/opt/elsewhere/file"] };
    expect(JSON.parse(serializeDiagnosticFile(value, HOME))).toEqual(value);
    const withHome = { runs: [`${HOME}/x`] };
    expect(JSON.parse(serializeDiagnosticFile(withHome, ""))).toEqual(withHome);
  });

  it("is what the e2e writes for dev-stop.json and for listeners.json, so neither carries an absolute worktree path", () => {
    const source = readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
    expect(source).toMatch(/"dev-stop",\s*serializeDiagnosticFile\(/u);
    expect(source).toMatch(/"listeners",\s*serializeDiagnosticFile\(/u);
  });
});

describe("the start time of a request in the log", () => {
  const line = (extra: { startedAt?: string }) =>
    `${JSON.stringify({ at: "2026-01-01T00:00:20.000Z", method: "GET", host: "a.test", initiator: "renderer", via: "chromium", ...extra })}\n`;

  it("is kept when it is a time, and left out when it is not", () => {
    const parsed = parseRequestLog(
      line({ startedAt: "2026-01-01T00:00:05.000Z" }) + line({ startedAt: "yesterday" }) + line({}),
    );
    expect(parsed.entries.map((entry) => entry.startedAt)).toEqual(["2026-01-01T00:00:05.000Z", undefined, undefined]);
  });
});

describe("the attempt and the completion of a Chromium request", () => {
  const SESSION = "6f2b0a1e-3c4d-4e5f-8a9b-0c1d2e3f4a5b";
  const record = (fields: Record<string, string | number>) =>
    `${JSON.stringify({ method: "GET", initiator: "renderer", via: "chromium", session: SESSION, ...fields })}\n`;
  const sent = (id: number, host: string, at: string) => record({ id, host, at, phase: "sent" });
  const done = (id: number, host: string, at: string, status = 200) => record({ id, host, at, status });

  it("are one request: the completion keeps the start time of the attempt", () => {
    const parsed = parseRequestLog(
      sent(1, "a.test", "2026-01-01T00:00:01.000Z") + done(1, "a.test", "2026-01-01T00:00:09.000Z"),
    );
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0]).toMatchObject({
      host: "a.test",
      at: "2026-01-01T00:00:09.000Z",
      startedAt: "2026-01-01T00:00:01.000Z",
      status: 200,
    });
    expect(parsed.entries[0]?.phase).toBeUndefined();
  });

  it("leave a request that never completed as an attempt with no status", () => {
    const parsed = parseRequestLog(
      sent(1, "a.test", "2026-01-01T00:00:01.000Z") +
        sent(2, "remote.example", "2026-01-01T00:00:02.000Z") +
        done(1, "a.test", "2026-01-01T00:00:03.000Z"),
    );
    expect(parsed.entries.map((entry) => [entry.host, entry.status, entry.phase])).toEqual([
      ["a.test", 200, undefined],
      ["remote.example", undefined, "sent"],
    ]);
    expect(summarizeHosts(parsed.entries).map((host) => [host.host, host.requests])).toEqual([
      ["a.test", 1],
      ["remote.example", 1],
    ]);
  });

  it("keep a completion that has no attempt, and count one request per attempt", () => {
    const parsed = parseRequestLog(
      done(5, "failed-early.example", "2026-01-01T00:00:03.000Z") +
        sent(6, "a.test", "2026-01-01T00:00:04.000Z") +
        done(6, "a.test", "2026-01-01T00:00:05.000Z"),
    );
    expect(parsed.entries.map((entry) => entry.host)).toEqual(["failed-early.example", "a.test"]);
  });

  it("join each redirect hop to the completion of its own host", () => {
    const parsed = parseRequestLog(
      sent(3, "first.example", "2026-01-01T00:00:01.000Z") +
        sent(3, "second.example", "2026-01-01T00:00:02.000Z") +
        done(3, "second.example", "2026-01-01T00:00:03.000Z"),
    );
    expect(parsed.entries.map((entry) => [entry.host, entry.phase, entry.status])).toEqual([
      ["first.example", "sent", undefined],
      ["second.example", undefined, 200],
    ]);
  });

  it("do not join across sessions that reuse the same id", () => {
    const other = "11111111-2222-4333-8444-555555555555";
    const parsed = parseRequestLog(
      sent(1, "a.test", "2026-01-01T00:00:01.000Z") +
        `${JSON.stringify({ method: "GET", initiator: "renderer", via: "chromium", session: other, id: 1, host: "a.test", at: "2026-01-01T00:00:02.000Z", status: 200 })}\n`,
    );
    expect(parsed.entries).toHaveLength(2);
  });

  it("reject a phase that is not the attempt marker", () => {
    const parsed = parseRequestLog(record({ id: 1, host: "a.test", at: "2026-01-01T00:00:01.000Z", phase: "done" }));
    expect(parsed.entries).toEqual([]);
  });
});

describe("the request verdicts over attempts", () => {
  const SESSION = "6f2b0a1e-3c4d-4e5f-8a9b-0c1d2e3f4a5b";
  const log = (...records: Record<string, string | number>[]) =>
    records
      .map((fields) =>
        JSON.stringify({ method: "GET", initiator: "renderer", via: "chromium", session: SESSION, ...fields }),
      )
      .join("\n");
  const window = { from: "2026-01-01T00:00:00.000Z", to: "2026-01-01T00:01:00.000Z" };
  const verdict = (text: string) =>
    marketplaceRequestVerdict({ entries: parseRequestLog(text).entries, window, iconHosts: new Set() });

  it("fail the Marketplace verdict for a remote attempt that never completed", () => {
    const text = log(
      { id: 1, host: "localhost:5173", at: "2026-01-01T00:00:01.000Z", phase: "sent" },
      { id: 1, host: "localhost:5173", at: "2026-01-01T00:00:02.000Z", status: 200 },
      { id: 2, host: "images.vendor.example", at: "2026-01-01T00:00:03.000Z", phase: "sent" },
    );
    const result = verdict(text);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("images.vendor.example");
  });

  it("pass it for a local request that completed, one request per attempt", () => {
    const text = log(
      { id: 1, host: "localhost:5173", at: "2026-01-01T00:00:01.000Z", phase: "sent" },
      { id: 1, host: "localhost:5173", at: "2026-01-01T00:00:02.000Z", status: 200 },
    );
    const result = verdict(text);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain("1 request ");
  });

  it("fail the central-contact verdict for an attempt at an OpenBot host that never completed", () => {
    const text = log({ id: 2, host: "api.openbot.run", at: "2026-01-01T00:00:03.000Z", phase: "sent" });
    const hosts = summarizeHosts(parseRequestLog(text).entries).map((host) => host.host);
    expect(hosts).toEqual(["api.openbot.run"]);
    expect(forbiddenHosts(hosts, { authApiPorts: [] })).toEqual(["api.openbot.run"]);
  });
});

describe("the attribution of a joined Chromium request", () => {
  const SESSION = "6f2b0a1e-3c4d-4e5f-8a9b-0c1d2e3f4a5b";
  const record = (fields: Record<string, string | number>) =>
    JSON.stringify({ method: "GET", via: "chromium", session: SESSION, ...fields });
  const window = { from: "2026-01-01T00:00:00.000Z", to: "2026-01-01T00:01:00.000Z" };
  const verdict = (text: string) =>
    marketplaceRequestVerdict({ entries: parseRequestLog(text).entries, window, iconHosts: new Set() });

  it("stays a renderer request when its completion has no window metadata", () => {
    const text = [
      record({
        id: 1,
        host: "images.vendor.example",
        initiator: "renderer",
        at: "2026-01-01T00:00:01.000Z",
        phase: "sent",
      }),
      record({
        id: 1,
        host: "images.vendor.example",
        initiator: "main",
        at: "2026-01-01T00:00:02.000Z",
        error: "net::ERR_ABORTED",
      }),
    ].join("\n");
    const parsed = parseRequestLog(text);
    expect(parsed.entries.map((entry) => entry.initiator)).toEqual(["renderer"]);
    expect(verdict(text).ok).toBe(false);
  });

  it("is a renderer request when only the completion carries the window", () => {
    const text = [
      record({ id: 1, host: "a.test", initiator: "main", at: "2026-01-01T00:00:01.000Z", phase: "sent" }),
      record({ id: 1, host: "a.test", initiator: "renderer", at: "2026-01-01T00:00:02.000Z", status: 200 }),
    ].join("\n");
    expect(parseRequestLog(text).entries.map((entry) => entry.initiator)).toEqual(["renderer"]);
  });

  it("stays a main request when neither event names a window", () => {
    const text = [
      record({ id: 1, host: "a.test", initiator: "main", at: "2026-01-01T00:00:01.000Z", phase: "sent" }),
      record({ id: 1, host: "a.test", initiator: "main", at: "2026-01-01T00:00:02.000Z", status: 200 }),
    ].join("\n");
    expect(parseRequestLog(text).entries.map((entry) => entry.initiator)).toEqual(["main"]);
  });
});

describe("the central-contact verdict over destinations", () => {
  it("fails on a destination that could not be read", () => {
    expect(forbiddenHosts(["a.test", INVALID_HOST], { authApiPorts: [] })).toEqual([INVALID_HOST]);
  });

  it("catches an OpenBot host written with a terminal dot, as it is logged", () => {
    const entry = (url: string) =>
      entryFromChromium({ url, method: "GET", statusCode: 200 }, new Date("2026-01-01T00:00:00Z"));
    const hosts = ["https://api.openbot.run./v1/models", "https://openbot.site./"].map((url) => entry(url)?.host ?? "");
    expect(forbiddenHosts(hosts, { authApiPorts: [] })).toEqual(["api.openbot.run", "openbot.site"]);
  });
});
