import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { EventEmitter } from "node:events";
import { createServer, get, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { crossCheckPeers, parseRequestLog } from "../../scripts/e6-no-upstream-report";
import {
  formatEntry,
  formatHeader,
  formatPeer,
  type PeerRecord,
  peerOf,
  type RequestLogEntry,
  subscribeNodeRequests,
} from "./request-log";

const NOW = new Date("2026-11-24T10:00:00.000Z");
const SESSION_A = "11111111-1111-4111-8111-111111111111";
const SESSION_B = "22222222-2222-4222-8222-222222222222";
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const run of cleanups.splice(0)) await run();
});

interface Written {
  entries: RequestLogEntry[];
  peers: PeerRecord[];
  /** Every write, in order: "entry:<host>" or "peer:<id>". */
  order: string[];
}

function sinks(): { written: Written; write: (entry: RequestLogEntry) => void; writePeer: (peer: PeerRecord) => void } {
  const written: Written = { entries: [], peers: [], order: [] };
  return {
    written,
    write: (entry) => {
      written.entries.push(entry);
      written.order.push(`entry:${entry.host}`);
    },
    writePeer: (peer) => {
      written.peers.push(peer);
      written.order.push(`peer:${peer.id}`);
    },
  };
}

function logRealRequests(session?: string): Written {
  const { written, write, writePeer } = sinks();
  const handlers: [string, (message: unknown) => void][] = [];
  subscribeNodeRequests({
    write,
    writePeer,
    now: () => NOW,
    ...(session === undefined ? {} : { session }),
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
  return written;
}

async function localServer(): Promise<{ port: number; server: Server }> {
  const server = createServer((_request, response) => response.end("ok"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  cleanups.push(() => new Promise<void>((done) => server.close(() => done())));
  const address = server.address();
  return { port: typeof address === "object" && address !== null ? address.port : 0, server };
}

describe("the remote address of a main-process request, real fetch and node:http", () => {
  it("is logged as a peer record with the entry's id: exact address and port, the entry written before it", async () => {
    const written = logRealRequests();
    const { port } = await localServer();
    await fetch(`http://127.0.0.1:${port}/fetched?secret=1`);
    await new Promise<void>((done) => {
      get(`http://127.0.0.1:${port}/plain?secret=2`, (response) => {
        response.resume();
        response.on("end", done);
      });
    });
    expect(written.entries.map((entry) => [entry.via, entry.host, entry.ip, entry.port])).toEqual([
      ["undici", `127.0.0.1:${port}`, undefined, undefined],
      ["node-http", `127.0.0.1:${port}`, undefined, undefined],
    ]);
    expect(written.peers.map((peer) => [peer.ip, peer.port])).toEqual([
      ["127.0.0.1", port],
      ["127.0.0.1", port],
    ]);
    for (const [index, entry] of written.entries.entries()) {
      expect(written.peers[index]?.id).toBe(entry.id);
      expect(written.order.indexOf(`entry:${entry.host}`), "the entry comes first").toBeLessThan(
        written.order.indexOf(`peer:${entry.id}`),
      );
    }
    expect(new Set(written.entries.map((entry) => entry.id)).size).toBe(2);
    expect(JSON.stringify([written.entries, written.peers])).not.toContain("secret");
  });

  it("writes a request that fails to connect once, with no peer record", async () => {
    const written = logRealRequests();
    const { server, port } = await localServer();
    await new Promise<void>((done) => server.close(() => done()));
    await fetch(`http://127.0.0.1:${port}/gone`).catch(() => undefined);
    expect(written.entries.map((entry) => [entry.via, entry.host])).toEqual([["undici", `127.0.0.1:${port}`]]);
    expect(written.peers).toEqual([]);
  });

  it("writes only an id, an address and a port in a peer record", async () => {
    const written = logRealRequests();
    const { port } = await localServer();
    await fetch(`http://127.0.0.1:${port}/x`);
    expect(Object.keys(written.peers[0] ?? {}).sort()).toEqual(["id", "ip", "port", "session", "type"]);
    expect(written.peers[0]?.type).toBe("peer");
  });
});

describe("the attempt is durable before any connection exists", () => {
  function fakeSources() {
    const handlers = new Map<string, (message: unknown) => void>();
    return {
      handlers,
      sources: {
        subscribe: (channel: string, handler: (message: unknown) => void) => void handlers.set(channel, handler),
      },
    };
  }
  const request = { origin: "https://a.test", method: "GET", path: "/x" };

  it("writes the redacted entry at creation, with no timer, no exit hook and nothing held back", () => {
    const { written, write, writePeer } = sinks();
    const { handlers, sources } = fakeSources();
    subscribeNodeRequests({ write, writePeer, now: () => NOW, sources });
    handlers.get("undici:request:create")?.({ request });
    expect(written.entries.map((entry) => entry.host)).toEqual(["a.test"]);
    expect(written.peers).toEqual([]);
  });

  it("writes the peer once, when the headers are sent, under the entry's id", () => {
    const { written, write, writePeer } = sinks();
    const { handlers, sources } = fakeSources();
    subscribeNodeRequests({ write, writePeer, now: () => NOW, sources });
    handlers.get("undici:request:create")?.({ request });
    const id = written.entries[0]?.id;
    handlers.get("undici:client:sendHeaders")?.({ request, socket: { remoteAddress: "104.16.7.34", remotePort: 443 } });
    handlers.get("undici:client:sendHeaders")?.({ request, socket: { remoteAddress: "104.16.7.35", remotePort: 443 } });
    expect(written.peers).toEqual([
      { type: "peer", session: written.entries[0]?.session, id, ip: "104.16.7.34", port: 443 },
    ]);
  });

  it("writes no peer for a socket value that is not an address and a port", () => {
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
    expect(peerOf({ remoteAddress: "2606:4700::1111", remotePort: 443 })).toEqual({ ip: "2606:4700::1111", port: 443 });
  });
});

describe("the observer does not change what the application sees", () => {
  it("leaves an error on a node:http request unhandled, so it still surfaces, with the observer attached", () => {
    const { write, writePeer } = sinks();
    const handlers = new Map<string, (message: unknown) => void>();
    subscribeNodeRequests({
      write,
      writePeer,
      now: () => NOW,
      sources: { subscribe: (channel, handler) => void handlers.set(channel, handler) },
    });
    const request = Object.assign(new EventEmitter(), { protocol: "http:", host: "a.test", method: "GET", path: "/x" });
    handlers.get("http.client.request.start")?.({ request });
    expect(() => request.emit("error", new Error("connection refused"))).toThrow("connection refused");
    expect(request.listenerCount("error")).toBe(0);
  });

  it("adds no listener for an error, close or timeout to a request it observes", () => {
    const { write, writePeer } = sinks();
    const handlers = new Map<string, (message: unknown) => void>();
    subscribeNodeRequests({
      write,
      writePeer,
      now: () => NOW,
      sources: { subscribe: (channel, handler) => void handlers.set(channel, handler) },
    });
    const request = Object.assign(new EventEmitter(), { protocol: "http:", host: "a.test", method: "GET", path: "/x" });
    handlers.get("http.client.request.start")?.({ request });
    expect(request.eventNames().filter((name) => name !== "socket")).toEqual([]);
  });
});

describe("the report joins a peer to its entry by id", () => {
  it("gives the entry its address and port, and counts the peer as an exact match", () => {
    const entry: RequestLogEntry = {
      at: NOW.toISOString(),
      method: "GET",
      host: "registry.npmjs.org",
      initiator: "main",
      via: "undici",
      session: SESSION_A,
      id: 7,
    };
    const text =
      formatHeader(NOW, 1) +
      formatEntry(entry) +
      formatPeer({ type: "peer", session: SESSION_A, id: 7, ip: "104.16.7.34", port: 443 });
    const parsed = parseRequestLog(text);
    expect(parsed.entries.map((item) => [item.host, item.ip, item.port])).toEqual([
      ["registry.npmjs.org", "104.16.7.34", 443],
    ]);
    expect(parsed.skippedLines).toBe(0);
    const [peer] = crossCheckPeers(
      [{ host: "104.16.7.34", port: 443, pids: [1], commands: ["Electron"], name: null }],
      parsed.entries,
    );
    expect(peer?.classification).toBe("in the request log");
  });

  it("ignores a peer whose entry is not in the log, and a peer that is not valid, without counting an entry", () => {
    const entry: RequestLogEntry = {
      at: NOW.toISOString(),
      method: "GET",
      host: "a.test",
      initiator: "main",
      via: "undici",
      session: SESSION_A,
      id: 1,
    };
    const text =
      formatHeader(NOW, 1) +
      formatEntry(entry) +
      formatPeer({ type: "peer", session: SESSION_A, id: 99, ip: "1.2.3.4", port: 443 }) +
      `${JSON.stringify({ type: "peer", session: SESSION_A, id: 1, ip: "not-an-address", port: 443 })}\n` +
      `${JSON.stringify({ type: "peer", session: SESSION_A, id: 1, ip: "1.2.3.4", port: 0 })}\n`;
    const parsed = parseRequestLog(text);
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0]?.ip).toBeUndefined();
    expect(parsed.skippedLines).toBe(2);
  });

  it("does not let a peer overwrite an address that the entry already has, as a Chromium entry does", () => {
    const entry: RequestLogEntry = {
      at: NOW.toISOString(),
      method: "GET",
      host: "a.test",
      initiator: "renderer",
      via: "chromium",
      ip: "9.9.9.9",
      session: SESSION_A,
      id: 1,
    };
    const parsed = parseRequestLog(
      formatEntry(entry) + formatPeer({ type: "peer", session: SESSION_A, id: 1, ip: "1.2.3.4", port: 443 }),
    );
    expect(parsed.entries[0]?.ip).toBe("9.9.9.9");
  });
});

describe("two producers that write to one log file, as the app and a local child server do", () => {
  const entry = (session: string, host: string): RequestLogEntry => ({
    at: NOW.toISOString(),
    method: "GET",
    host,
    initiator: "main",
    via: "undici",
    session,
    id: 1,
  });

  it("do not cross-match when both number their requests from 1", () => {
    const text =
      formatHeader(NOW, 100) +
      formatHeader(NOW, 200) +
      formatEntry(entry(SESSION_A, "parent.test")) +
      formatEntry(entry(SESSION_B, "child.test")) +
      formatPeer({ type: "peer", session: SESSION_B, id: 1, ip: "10.0.0.2", port: 443 }) +
      formatPeer({ type: "peer", session: SESSION_A, id: 1, ip: "10.0.0.1", port: 443 });
    const byHost = new Map(parseRequestLog(text).entries.map((item) => [item.host, [item.ip, item.port]]));
    expect(byHost.get("parent.test")).toEqual(["10.0.0.1", 443]);
    expect(byHost.get("child.test")).toEqual(["10.0.0.2", 443]);
  });

  it("leave an entry without an address when only the other producer's peer has its id", () => {
    const text =
      formatEntry(entry(SESSION_A, "parent.test")) +
      formatPeer({ type: "peer", session: SESSION_B, id: 1, ip: "10.0.0.2", port: 443 });
    expect(parseRequestLog(text).entries[0]?.ip).toBeUndefined();
  });

  it("never join a peer or an entry that has no session, nor a session that is not a plain id", () => {
    const bare = { ...entry(SESSION_A, "a.test") };
    delete bare.session;
    const noSession = formatEntry(bare) + `${JSON.stringify({ type: "peer", id: 1, ip: "1.2.3.4", port: 443 })}\n`;
    const parsedNoSession = parseRequestLog(noSession);
    expect(parsedNoSession.entries[0]?.ip).toBeUndefined();
    expect(parsedNoSession.skippedLines).toBe(1);
    const odd = `${JSON.stringify({ ...entry(SESSION_A, "b.test"), session: "../../etc/passwd" })}\n`;
    const parsedOdd = parseRequestLog(odd);
    expect(parsedOdd.entries).toEqual([]);
    expect(parsedOdd.droppedEntries).toBe(1);
  });

  it("each real subscription has its own session, which the entries and peers of that producer carry", async () => {
    const first = logRealRequests(SESSION_A);
    const { port } = await localServer();
    await fetch(`http://127.0.0.1:${port}/x`);
    expect(first.entries.every((item) => item.session === SESSION_A)).toBe(true);
    expect(first.peers.every((item) => item.session === SESSION_A)).toBe(true);
    const generated = logRealRequests();
    await fetch(`http://127.0.0.1:${port}/y`);
    expect(generated.entries[0]?.session).toMatch(/^[0-9a-f-]{36}$/u);
    expect(generated.entries[0]?.session).not.toBe(SESSION_A);
  });
});

class FakeSocket extends EventEmitter {
  remoteAddress: string | undefined;
  remotePort: number | undefined;
}

class FakeRequest extends EventEmitter {
  protocol = "https:";
  host = "a.test";
  method = "GET";
  path = "/x";
  socket: FakeSocket | undefined;
}

describe("a node:http request that fails before it has a socket is still an attempt", () => {
  it("is logged when it is destroyed right after it is created, with no peer", async () => {
    const written = logRealRequests();
    const { port } = await localServer();
    const request = get(`http://127.0.0.1:${port}/pre-send?secret=3`);
    request.on("error", () => undefined);
    request.destroy();
    await vi.waitFor(() => expect(request.destroyed).toBe(true));
    expect(written.entries.map((item) => [item.via, item.host, item.method])).toEqual([
      ["node-http", `127.0.0.1:${port}`, "GET"],
    ]);
    expect(written.peers).toEqual([]);
    expect(JSON.stringify(written.entries)).not.toContain("secret");
  });

  it("is logged when its abort signal has already fired", async () => {
    const written = logRealRequests();
    const { port } = await localServer();
    const request = get(`http://127.0.0.1:${port}/aborted`, { signal: AbortSignal.abort() });
    request.on("error", () => undefined);
    await vi.waitFor(() => expect(request.destroyed).toBe(true));
    expect(written.entries.map((item) => item.host)).toEqual([`127.0.0.1:${port}`]);
  });

  it("is written once when both the created and the start event arrive for it", () => {
    const { written, write, writePeer } = sinks();
    const handlers = new Map<string, (message: unknown) => void>();
    subscribeNodeRequests({
      write,
      writePeer,
      now: () => NOW,
      sources: { subscribe: (channel, handler) => void handlers.set(channel, handler) },
    });
    const request = Object.assign(new EventEmitter(), { protocol: "http:", host: "a.test", method: "GET", path: "/x" });
    handlers.get("http.client.request.created")?.({ request });
    handlers.get("http.client.request.start")?.({ request });
    expect(written.entries.map((item) => item.host)).toEqual(["a.test"]);
  });

  it("is one attempt and one peer when a connected socket is already there before the start event, as with a reused connection", () => {
    const { written, write, writePeer } = sinks();
    const handlers = new Map<string, (message: unknown) => void>();
    subscribeNodeRequests({
      write,
      writePeer,
      now: () => NOW,
      sources: { subscribe: (channel, handler) => void handlers.set(channel, handler) },
    });
    const socket = new FakeSocket();
    socket.remoteAddress = "104.16.7.34";
    socket.remotePort = 443;
    const request = new FakeRequest();
    handlers.get("http.client.request.created")?.({ request });
    request.socket = socket;
    request.emit("socket", socket);
    handlers.get("http.client.request.start")?.({ request });
    request.emit("socket", socket);
    expect(written.entries.map((item) => item.host)).toEqual(["a.test"]);
    expect(written.peers.map((peer) => [peer.id, peer.ip, peer.port])).toEqual([
      [written.entries[0]?.id, "104.16.7.34", 443],
    ]);
  });

  it("is one attempt and one peer for a real request, whichever order the two events come in", async () => {
    const written = logRealRequests();
    const { port } = await localServer();
    await new Promise<void>((done) => {
      get(`http://127.0.0.1:${port}/once`, (response) => {
        response.resume();
        response.on("end", done);
      });
    });
    await new Promise<void>((done) => {
      get(`http://127.0.0.1:${port}/twice`, (response) => {
        response.resume();
        response.on("end", done);
      });
    });
    expect(written.entries.filter((item) => item.via === "node-http")).toHaveLength(2);
    expect(written.peers).toHaveLength(2);
    expect(new Set(written.peers.map((peer) => peer.id)).size).toBe(2);
  });

  it("subscribes at creation, and the start event stays as a fallback", () => {
    const channels: string[] = [];
    const { write, writePeer } = sinks();
    subscribeNodeRequests({ write, writePeer, sources: { subscribe: (channel) => void channels.push(channel) } });
    expect(channels).toContain("http.client.request.created");
    expect(channels).toContain("http.client.request.start");
  });
});
