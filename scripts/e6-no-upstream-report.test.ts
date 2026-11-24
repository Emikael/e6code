import { describe, expect, it } from "vitest";
import type { RequestLogEntry } from "../src/main/request-log";
import { crossCheckPeers, parseListeners, parseRequestLog, summarizeHosts } from "./e6-no-upstream-report";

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
      JSON.stringify(entry("a.test", "/x", { ip: "1.2.3.4", status: 200 })),
      "not json",
      JSON.stringify({ host: "missing-fields" }),
      JSON.stringify({ ...entry("b.test", "/y"), initiator: "bogus" }),
      "",
    ].join("\n");
    const parsed = parseRequestLog(text);
    expect(parsed.header).toEqual({ marker: "m", startedAt: "2026-11-24T10:00:00.000Z", pid: 7 });
    expect(parsed.entries).toEqual([entry("a.test", "/x", { ip: "1.2.3.4", status: 200 })]);
    expect(parsed.skippedLines).toBe(3);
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
  const peer = (host: string, commands: string[]) => ({ host, port: 443, pids: [1], commands, name: null });

  it("joins an Electron peer to the log by remote address and flags the ones it cannot join", () => {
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
