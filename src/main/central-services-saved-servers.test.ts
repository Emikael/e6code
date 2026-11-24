// @vitest-environment node

import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalAccountManager } from "./local-account-manager";
import { RemoteServerManager } from "./remote-server-manager";
import { RemoteServerStore } from "./remote-server-store";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-saved-servers-test", isPackaged: false },
  net: { fetch: () => Promise.reject(new Error("The network must not be used.")) },
  safeStorage: { isEncryptionAvailable: () => false },
}));

const cipher = { encrypt: (value: string) => Buffer.from(value), decrypt: (value: Buffer) => value.toString() };

describe("a saved direct-HTTP server while central services are off", () => {
  let directory = "";
  let path = "";
  let listener: Server;
  let requests: string[] = [];
  let apiUrl = "";

  beforeEach(async () => {
    directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-saved-servers-"));
    path = join(directory, "servers.json");
    requests = [];
    listener = createServer((request, response) => {
      requests.push(`${request.method} ${request.url}`);
      response.writeHead(500).end();
    });
    await new Promise<void>((done) => listener.listen(0, "127.0.0.1", done));
    const address = listener.address();
    apiUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
    const saver = new RemoteServerStore({ path, cipher, remoteAccess: true });
    await Effect.runPromise(saver.load());
    await Effect.runPromise(
      saver.adopt({
        id: "saved-server",
        name: "A saved server",
        apiUrl,
        fingerprint: "AAAA-BBBB",
        username: "someone",
        encryptedToken: saver.sealToken("old-token"),
        remoteDesktopAvailable: false,
        role: "member",
      }),
    );
  });

  afterEach(async () => {
    await new Promise<void>((done) => listener.close(() => done()));
    rmSync(directory, { recursive: true, force: true });
  });

  it("is a real fixture: the saved file holds the server and makes it the active selection", () => {
    const saved = JSON.parse(readFileSync(path, "utf8"));
    expect(saved.activeServerId).toBe("saved-server");
    expect(saved.servers.map((server: { id: string }) => server.id)).toEqual(["saved-server"]);
  });

  it("puts the selection back on the local server and hides the saved one", async () => {
    const store = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(store.load());
    expect(store.activeServerId).toBe(LOCAL_SERVER_ID);
    expect(store.servers).toEqual([]);
    expect(store.find("saved-server")).toBeNull();
    expect(store.has("saved-server")).toBe(false);
  });

  it("keeps the saved record on disk, also after the store writes", async () => {
    const store = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(store.load());
    await Effect.runPromise(store.persist());
    const saved = JSON.parse(readFileSync(path, "utf8"));
    expect(saved.servers.map((server: { id: string }) => server.id)).toEqual(["saved-server"]);
    expect(saved.activeServerId).toBe(LOCAL_SERVER_ID);
  });

  it("with the test seam on, shows the saved server and keeps it active", async () => {
    const store = new RemoteServerStore({ path, cipher, remoteAccess: true });
    await Effect.runPromise(store.load());
    expect(store.activeServerId).toBe("saved-server");
    expect(store.find("saved-server")?.apiUrl).toBe(apiUrl);
  });

  it("shows a server attached this session, such as a verified loopback server on this computer", async () => {
    const store = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(store.load());
    await Effect.runPromise(
      store.attachLocal({
        id: "saved-server",
        name: "This computer",
        apiUrl,
        fingerprint: "AAAA-BBBB",
        username: "owner",
        encryptedToken: store.sealToken("fresh-token"),
        remoteDesktopAvailable: false,
        role: "owner",
      }),
    );
    expect(store.find("saved-server")?.username).toBe("owner");
    expect(store.activeServerId).toBe(LOCAL_SERVER_ID);
  });

  function manager(extra: { remoteAccessAvailable?: boolean }) {
    const account = new LocalAccountManager();
    return new RemoteServerManager(
      path,
      cipher,
      { createTeamAuthTicket: (serverId) => account.createTeamAuthTicket(serverId), getEmail: () => "" },
      { appVersion: "0.0.0", ...extra },
    );
  }

  it("starts and runs the manager with 0 requests and the local server active", async () => {
    const target = manager({});
    await Effect.runPromise(target.initialize());
    target.connectActiveServer();
    await Effect.runPromise(target.startEventConnections());
    await Effect.runPromise(target.wake());
    await Effect.runPromise(target.setAppFocused(true));
    await Effect.runPromise(target.select(LOCAL_SERVER_ID));
    const request = await Effect.runPromise(
      Effect.flip(target.request("saved-server", "/v1/compatibility", (value) => value)),
    );
    expect(request).toBeDefined();
    expect(target.list().map((server) => server.id)).toEqual([LOCAL_SERVER_ID]);
    expect(target.list().every((server) => server.active === (server.id === LOCAL_SERVER_ID))).toBe(true);
    await Effect.runPromise(target.awaitHostDirectory());
    expect(requests).toEqual([]);
  });

  it("with the test seam on, the same saved server is contacted", async () => {
    const target = manager({ remoteAccessAvailable: true });
    await Effect.runPromise(target.initialize());
    await Effect.runPromise(target.startEventConnections());
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0), { timeout: 5_000 });
    await Effect.runPromise(target.stop?.() ?? Effect.void);
  });
});
