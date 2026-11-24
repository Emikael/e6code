// @vitest-environment node

import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalAccountManager } from "./local-account-manager";
import { RemoteServerManager } from "./remote-server-manager";
import { RemoteServerStore } from "./remote-server-store";
import { createHostHarness } from "./test-support/host-service-harness";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-local-child-test", isPackaged: false },
  net: { fetch: () => Promise.reject(new Error("The network must not be used.")) },
  safeStorage: { isEncryptionAvailable: () => false },
}));

const cipher = { encrypt: (value: string) => Buffer.from(value), decrypt: (value: Buffer) => value.toString() };
const LOCAL_MESSAGE = sourceText("error.auth.localOnly");

function messageOf(error: object | string | null): string {
  if (typeof error === "object" && error !== null && "cause" in error && error.cause !== undefined) {
    return messageOf(error.cause);
  }
  return error instanceof Error ? error.message : String(error);
}

describe("a local child server while central services are off", () => {
  let directory = "";
  let stopHost = async () => {};
  let disposeHost = () => {};

  beforeEach(() => {
    directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-local-child-"));
  });

  afterEach(async () => {
    await stopHost();
    disposeHost();
    rmSync(directory, { recursive: true, force: true });
  });

  async function child() {
    const harness = await createHostHarness();
    disposeHost = harness.dispose;
    const status = await Effect.runPromise(harness.host.startLoopbackOnly());
    stopHost = () => Effect.runPromise(harness.host.stop(false)).then(() => undefined);
    const identity = harness.store.getIdentity();
    if (!identity || !status.apiUrl) throw new Error("The child server did not start.");
    return {
      apiUrl: status.apiUrl.replace("localhost", "127.0.0.1"),
      serverId: identity.serverId,
      fingerprint: identity.fingerprint,
      publicKey: identity.publicKey,
    };
  }

  function manager(path: string) {
    const account = new LocalAccountManager();
    return {
      account,
      manager: new RemoteServerManager(
        path,
        cipher,
        { createTeamAuthTicket: (serverId) => account.createTeamAuthTicket(serverId), getEmail: () => "" },
        { appVersion: "0.0.0" },
      ),
    };
  }

  it("attaches, and the desktop can select it, with 0 central calls", async () => {
    const urls: string[] = [];
    const realFetch = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (/^http:\/\/127\.0\.0\.1[:/]/u.test(url)) return realFetch(input, init);
      urls.push(url);
      return Promise.reject(new Error("The network must not be used."));
    });
    const info = await child();
    const { account, manager: target } = manager(join(directory, "servers.json"));
    await Effect.runPromise(target.initialize());
    const summary = await Effect.runPromise(
      target.attachLocalServer({ ...info, username: "owner", password: "a-long-random-password-for-the-test" }),
    );
    expect(summary.id).toBe(info.serverId);
    const selected = await Effect.runPromise(target.select(info.serverId));
    expect(selected.find((server) => server.active)?.id).toBe(info.serverId);
    await Effect.runPromise(target.select(LOCAL_SERVER_ID));
    expect(account.transportCalls).toBe(0);
    expect(urls).toEqual([]);
    fetchSpy.mockRestore();
  });

  it("refuses to attach an address that is not loopback, before any request", async () => {
    const { account, manager: target } = manager(join(directory, "servers.json"));
    await Effect.runPromise(target.initialize());
    const failure = await Effect.runPromise(
      Effect.flip(
        target.attachLocalServer({
          apiUrl: "https://example.com",
          serverId: "remote-host",
          fingerprint: "AAAA-BBBB",
          publicKey: "key",
          username: "owner",
          password: "a-long-random-password-for-the-test",
        }),
      ),
    );
    expect(messageOf(failure)).toBe(LOCAL_MESSAGE);
    expect(account.transportCalls).toBe(0);
  });

  it("still refuses to select a saved remote record", async () => {
    const path = join(directory, "servers.json");
    const saver = new RemoteServerStore({ path, cipher, remoteAccess: true });
    await Effect.runPromise(saver.load());
    await Effect.runPromise(
      saver.adopt({
        id: "saved-server",
        name: "Saved",
        apiUrl: "http://127.0.0.1:9",
        fingerprint: "AAAA-BBBB",
        username: "someone",
        encryptedToken: saver.sealToken("old-token"),
        remoteDesktopAvailable: false,
        role: "member",
      }),
    );
    const { manager: target } = manager(path);
    await Effect.runPromise(target.initialize());
    const failure = await Effect.runPromise(Effect.flip(target.select("saved-server")));
    expect(messageOf(failure)).toBe(sourceText("error.remote.serverNotFound"));
    expect(target.list().map((server) => server.id)).toEqual([LOCAL_SERVER_ID]);
  });
});
