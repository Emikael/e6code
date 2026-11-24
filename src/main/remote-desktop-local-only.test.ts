// @vitest-environment node

import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverRemoteDesktopRuntime } from "./remote-desktop-runtime-artifact";
import { RemoteScreenGateway, type RemoteScreenGatewayCreateRuntime } from "./remote-screen-gateway";

const { registrations } = vi.hoisted(() => ({
  registrations: new Map<string, (event: unknown, ...arguments_: unknown[]) => unknown>(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle(channel: string, listener: (event: unknown, ...arguments_: unknown[]) => unknown) {
      registrations.set(channel, listener);
    },
  },
}));

import { teamIpcHandlers } from "./ipc/team-handlers";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  registrations.clear();
});

function fakeRuntime(): string {
  const root = mkdtempSync(join(tmpdir(), "e6-fake-runtime-"));
  directories.push(root);
  for (const name of ["sunshine", "web-server", "streamer"]) {
    writeFileSync(join(root, name), "#!/bin/sh\nexit 0\n");
    chmodSync(join(root, name), 0o755);
  }
  return root;
}

const INPUT = {
  isPackaged: false,
  resourcesPath: "/nonexistent",
  sourceRoot: "/nonexistent",
  platform: "linux" as const,
  architecture: "x64",
};

describe("discovering a remote desktop runtime while central services are off", () => {
  it("finds nothing even when the environment names a runtime that exists, and does not read the variable", async () => {
    const root = fakeRuntime();
    let reads = 0;
    const env = new Proxy(
      { OPENBOT_REMOTE_DESKTOP_RUNTIME_PATH: root },
      {
        get: (target, key) => {
          reads += 1;
          return key === "OPENBOT_REMOTE_DESKTOP_RUNTIME_PATH" ? target.OPENBOT_REMOTE_DESKTOP_RUNTIME_PATH : undefined;
        },
      },
    );
    expect(await Effect.runPromise(discoverRemoteDesktopRuntime(INPUT, env))).toBeNull();
    expect(reads).toBe(0);
  });

  it("would find it, which shows the variable is what a build with central services reads", async () => {
    const root = fakeRuntime();
    const found = await Effect.runPromise(
      discoverRemoteDesktopRuntime(INPUT, { OPENBOT_REMOTE_DESKTOP_RUNTIME_PATH: root }, true),
    );
    expect(found?.sunshine).toBe(join(root, "sunshine"));
  });
});

describe("the remote desktop gateway while central services are off, even when it is handed a runtime", () => {
  function gateway(createRuntime: RemoteScreenGatewayCreateRuntime) {
    const root = fakeRuntime();
    mkdirSync(join(root, "state"));
    return new RemoteScreenGateway({
      platform: "darwin",
      unattended: false,
      runtimePaths: {
        sunshine: join(root, "sunshine"),
        moonlightWebServer: join(root, "web-server"),
        moonlightStreamer: join(root, "streamer"),
      },
      runtimeStateDirectory: join(root, "state"),
      getRuntimeCredentials: () => Effect.succeed({ username: "x", password: "y" }),
      getIceServers: () => Effect.succeed([]),
      createRuntime,
    });
  }

  it("refuses a session with the local message and starts no runtime", async () => {
    const spy = vi.fn();
    const createRuntime: RemoteScreenGatewayCreateRuntime = (options) => {
      spy(options);
      throw new Error("The runtime must not be created.");
    };
    const request = {
      serverId: "local",
      memberId: "m1",
      teamSessionId: "s1",
      teamSessionExpiresAt: "2099-01-01T00:00:00.000Z",
      publicHttpBaseUrl: "http://127.0.0.1:1",
    };
    const failure = await Effect.runPromise(Effect.flip(gateway(createRuntime).createSession(request)));
    expect(String(failure.cause instanceof Error ? failure.cause.message : failure.cause)).toMatch(
      /this build|on this computer/iu,
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it("refuses the local test session and the setup check, starting no runtime", async () => {
    const spy = vi.fn();
    const createRuntime: RemoteScreenGatewayCreateRuntime = (options) => {
      spy(options);
      throw new Error("The runtime must not be created.");
    };
    const target = gateway(createRuntime);
    await expect(Effect.runPromise(target.createLocalTestSession())).rejects.toBeDefined();
    const setup = await Effect.runPromise(target.checkSetup());
    expect(setup.service).toBe("unavailable");
    expect(setup.message ?? "").toMatch(/this build|on this computer/iu);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("the remote desktop IPC while central services are off", () => {
  const TRUSTED = { senderFrame: { url: "openbot-app://app/index.html" } };

  function register() {
    const calls = vi.fn();
    const stand =
      (name: string) =>
      (...input: unknown[]) => {
        calls(name, ...input);
        return Effect.void;
      };
    const handlers = teamIpcHandlers(
      Object.create({
        host: Object.create({
          checkRemoteDesktopSetup: stand("host.checkRemoteDesktopSetup"),
          openRemoteDesktopSetup: stand("host.openRemoteDesktopSetup"),
          testLocalRemoteDesktop: stand("host.testLocalRemoteDesktop"),
        }),
        remoteDesktop: Object.create({
          list: () => [],
          connect: stand("remoteDesktop.connect"),
          selectDisplay: stand("remoteDesktop.selectDisplay"),
          disconnect: stand("remoteDesktop.disconnect"),
        }),
        remoteServers: Object.create({
          checkRemoteDesktopSetup: stand("remoteServers.checkRemoteDesktopSetup"),
          testRemoteDesktop: stand("remoteServers.testRemoteDesktop"),
        }),
        ownerTransfers: Object.create({}),
        localServers: null,
        takePendingInvite: () => null,
      }),
    );
    const channels = {
      checkSetup: ["remote-desktop:check-setup", "local"],
      openSetup: ["remote-desktop:open-setup", "screen-recording"],
      test: ["remote-desktop:test", { serverId: "local", sessionId: "s", action: "status" }],
      connect: ["remote-desktop:connect", { serverId: "remote-1" }],
      selectDisplay: ["remote-desktop:select-display", { serverId: "remote-1", displayId: "d" }],
    } as const;
    const group = handlers.remoteDesktop;
    group.checkSetup(channels.checkSetup[0]);
    group.openSetup(channels.openSetup[0]);
    group.test(channels.test[0]);
    group.connect(channels.connect[0]);
    group.selectDisplay(channels.selectDisplay[0]);
    return { calls, channels };
  }

  for (const name of ["checkSetup", "openSetup", "test", "connect", "selectDisplay"] as const) {
    it(`refuses ${name} with the local message before it touches the host or a remote server`, () => {
      const { calls, channels } = register();
      const [channel, payload] = channels[name];
      expect(() => registrations.get(channel)?.(TRUSTED, payload)).toThrow(/this build|on this computer/iu);
      expect(calls).not.toHaveBeenCalled();
    });
  }
});
