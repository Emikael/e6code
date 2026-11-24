import { describe, expect, it } from "vitest";
import type { RequestLogEntry } from "../src/main/request-log";
import {
  countClasses,
  crossCheckPeers,
  parseListeners,
  parseRequestLog,
  type ReanalyzableReport,
  reanalyze,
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

describe("reanalyze", () => {
  it("rebuilds the host table and the peer classes from a request log without touching the rest", () => {
    const report: ReanalyzableReport & { passed: boolean } = {
      passed: true,
      requestLog: {
        path: "/x",
        headerSeen: false,
        entries: 0,
        skippedLines: 0,
        byInitiator: {},
        byVia: {},
        hosts: [],
      },
      lsof: {
        peers: [
          {
            host: "1.2.3.4",
            port: 443,
            pids: [1],
            commands: ["Electron"],
            name: null,
            classification: "gap: Electron peer with no log entry",
            loggedHosts: [],
          },
        ],
        peerClasses: {},
        electronGaps: ["1.2.3.4:443"],
      },
    };
    const text = [
      JSON.stringify({ type: "request-log", marker: "m", startedAt: "2026-11-24T10:00:00.000Z", pid: 1 }),
      JSON.stringify(entry("registry.test", "/pkg", { via: "undici" })),
    ].join("\n");
    const next = reanalyze(report, text);
    expect(next.passed).toBe(true);
    expect(next.requestLog).toMatchObject({ headerSeen: true, entries: 1, byVia: { undici: 1 } });
    expect(next.requestLog.hosts.map((host) => host.host)).toEqual(["registry.test"]);
    expect(next.lsof.peers[0]?.classification).toBe("main-process request, not matched to an address");
    expect(next.lsof.electronGaps).toEqual([]);
  });
});
