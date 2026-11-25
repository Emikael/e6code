import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { createServer, get, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { crossCheckPeers, parseRequestLog } from "../../scripts/e6-no-upstream-report";
import { formatEntry, formatHeader, peerOf, type RequestLogEntry, subscribeNodeRequests } from "./request-log";

const NOW = new Date("2026-11-24T10:00:00.000Z");
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const run of cleanups.splice(0)) await run();
});

function logRealRequests(extra: { holdMs?: number } = {}): RequestLogEntry[] {
  const entries: RequestLogEntry[] = [];
  const handlers: [string, (message: unknown) => void][] = [];
  subscribeNodeRequests({
    write: (entry) => entries.push(entry),
    now: () => NOW,
    ...extra,
    sources: {
      subscribe: (channel, handler) => {
        handlers.push([channel, handler]);
        subscribe(channel, handler);
      },
    },
  });
  cleanups.push(() => {
    for (const [channel, handler] of handlers) unsubscribe(channel, handler);
  });
  return entries;
}

async function localServer(): Promise<{ port: number; server: Server }> {
  const server = createServer((_request, response) => response.end("ok"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  cleanups.push(() => new Promise<void>((done) => server.close(() => done())));
  const address = server.address();
  return { port: typeof address === "object" && address !== null ? address.port : 0, server };
}

describe("the remote address of a main-process request", () => {
  it("is logged for a fetch and for a node:http request: the exact address and port, one entry each", async () => {
    const entries = logRealRequests();
    const { port } = await localServer();
    await fetch(`http://127.0.0.1:${port}/fetched?secret=1`);
    await new Promise<void>((done) => {
      get(`http://127.0.0.1:${port}/plain?secret=2`, (response) => {
        response.resume();
        response.on("end", done);
      });
    });
    expect(entries.map((entry) => [entry.via, entry.host, entry.ip, entry.port])).toEqual([
      ["undici", `127.0.0.1:${port}`, "127.0.0.1", port],
      ["node-http", `127.0.0.1:${port}`, "127.0.0.1", port],
    ]);
    expect(JSON.stringify(entries)).not.toContain("secret");
  });

  it("writes only an address and a port: no other field is added", async () => {
    const entries = logRealRequests();
    const { port } = await localServer();
    await fetch(`http://127.0.0.1:${port}/x`);
    expect(Object.keys(entries[0] ?? {}).sort()).toEqual(["at", "host", "initiator", "ip", "method", "port", "via"]);
  });

  it("is counted as an exact match by the cross-check, and survives the written line", async () => {
    const entries = logRealRequests();
    const { port } = await localServer();
    await fetch(`http://127.0.0.1:${port}/x`);
    const text = formatHeader(NOW, 1) + entries.map(formatEntry).join("");
    const parsed = parseRequestLog(text);
    expect(parsed.entries.map((entry) => [entry.ip, entry.port])).toEqual([["127.0.0.1", port]]);
    const [peer] = crossCheckPeers(
      [{ host: "127.0.0.1", port, pids: [1], commands: ["Electron"], name: null }],
      parsed.entries,
    );
    expect(peer?.classification).toBe("in the request log");
  });

  it("does not match a peer at the same address on another port", async () => {
    const entries = logRealRequests();
    const { port } = await localServer();
    await fetch(`http://127.0.0.1:${port}/x`);
    const [peer] = crossCheckPeers(
      [{ host: "127.0.0.1", port: port === 9 ? 10 : 9, pids: [1], commands: ["Electron"], name: null }],
      entries,
    );
    expect(peer?.classification).not.toBe("in the request log");
  });

  it("writes a request that fails to connect without an address, so the attempt is not lost", async () => {
    const entries = logRealRequests();
    const { server, port } = await localServer();
    await new Promise<void>((done) => server.close(() => done()));
    await fetch(`http://127.0.0.1:${port}/gone`).catch(() => undefined);
    expect(entries.map((entry) => [entry.via, entry.host, entry.ip])).toEqual([
      ["undici", `127.0.0.1:${port}`, undefined],
    ]);
  });
});

describe("an entry that waits for its connection", () => {
  function fakeSources() {
    const handlers = new Map<string, (message: unknown) => void>();
    const exits: (() => void)[] = [];
    return {
      handlers,
      exits,
      sources: {
        subscribe: (channel: string, handler: (message: unknown) => void) => void handlers.set(channel, handler),
        onExit: (run: () => void) => void exits.push(run),
      },
    };
  }
  const request = { origin: "https://a.test", method: "GET", path: "/x" };

  it("is written without an address when no connection shows up in time", () => {
    const written: RequestLogEntry[] = [];
    const { handlers, sources } = fakeSources();
    const timers: (() => void)[] = [];
    subscribeNodeRequests({
      write: (entry) => written.push(entry),
      now: () => NOW,
      sources,
      schedule: (run) => {
        timers.push(run);
        return () => undefined;
      },
    });
    handlers.get("undici:request:create")?.({ request });
    expect(written).toEqual([]);
    timers[0]?.();
    expect(written.map((entry) => [entry.host, entry.ip])).toEqual([["a.test", undefined]]);
  });

  it("is written when the process exits", () => {
    const written: RequestLogEntry[] = [];
    const { handlers, exits, sources } = fakeSources();
    subscribeNodeRequests({ write: (entry) => written.push(entry), now: () => NOW, sources });
    handlers.get("undici:request:create")?.({ request });
    expect(written).toEqual([]);
    for (const run of exits) run();
    expect(written.map((entry) => entry.host)).toEqual(["a.test"]);
  });

  it("is written once with the socket's address and port when the headers are sent, and not again", () => {
    const written: RequestLogEntry[] = [];
    const { handlers, exits, sources } = fakeSources();
    subscribeNodeRequests({ write: (entry) => written.push(entry), now: () => NOW, sources });
    handlers.get("undici:request:create")?.({ request });
    handlers.get("undici:client:sendHeaders")?.({ request, socket: { remoteAddress: "104.16.7.34", remotePort: 443 } });
    handlers.get("undici:request:error")?.({ request, error: new Error("late") });
    for (const run of exits) run();
    expect(written.map((entry) => [entry.host, entry.ip, entry.port])).toEqual([["a.test", "104.16.7.34", 443]]);
  });

  it("ignores a socket value that is not an address and a port", () => {
    for (const socket of [
      null,
      {},
      { remoteAddress: "not-an-address", remotePort: 443 },
      { remoteAddress: "1.2.3.4", remotePort: 0 },
      { remoteAddress: "1.2.3.4", remotePort: 70_000 },
      { remoteAddress: "1.2.3.4", remotePort: "443" },
    ]) {
      expect(peerOf(socket), JSON.stringify(socket)).toBeNull();
    }
    expect(peerOf({ remoteAddress: "2606:4700::1111", remotePort: 443 })).toEqual({
      ip: "2606:4700::1111",
      port: 443,
    });
  });
});
