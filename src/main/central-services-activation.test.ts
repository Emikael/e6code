// @vitest-environment node

import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shouldAutoStartHost } from "./development-profile";
import { LocalAccountManager } from "./local-account-manager";
import { RemoteServerManager } from "./remote-server-manager";
import { SignalIngress, type SignalIngressOptions } from "./signal-ingress";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-activation-test", isPackaged: false, getVersion: () => "0.0.0" },
  net: { fetch: () => Promise.reject(new Error("The network must not be used.")) },
  safeStorage: { isEncryptionAvailable: () => false },
}));

const LOCAL_MESSAGE = sourceText("error.auth.localOnly");

function messageOf(error: object | string | null): string {
  if (typeof error === "object" && error !== null && "cause" in error && error.cause !== undefined) {
    return messageOf(error.cause);
  }
  return error instanceof Error ? error.message : String(error);
}

describe("saved host start on launch", () => {
  const saved = { configured: true, enabledOnLaunch: true };

  it("never starts while central services are off", () => {
    expect(shouldAutoStartHost(saved)).toBe(false);
    expect(shouldAutoStartHost({ ...saved, remoteRole: "host" })).toBe(false);
  });

  it("with the test seam on, starts for a saved host that is enabled", () => {
    expect(shouldAutoStartHost({ ...saved, centralServicesAvailable: true })).toBe(true);
    expect(shouldAutoStartHost({ ...saved, centralServicesAvailable: true, remoteRole: "client" })).toBe(false);
    expect(shouldAutoStartHost({ configured: true, enabledOnLaunch: false, centralServicesAvailable: true })).toBe(
      false,
    );
  });
});

describe("saved relay holders", () => {
  function ingress(extra: { centralServicesAvailable?: boolean }) {
    const calls = {
      signedIn: 0,
      hostId: 0,
      issueTicket: 0,
      issueSlackRoute: 0,
      issueWebhookRoute: 0,
      issueGitHubRoute: 0,
    };
    const unavailable = () => Effect.die(new Error("No route may be issued."));
    const options: SignalIngressOptions = {
      hostId: () => {
        calls.hostId += 1;
        return "host-1";
      },
      signedIn: () => {
        calls.signedIn += 1;
        return true;
      },
      issueTicket: () => {
        calls.issueTicket += 1;
        return unavailable();
      },
      issueSlackRoute: () => {
        calls.issueSlackRoute += 1;
        return unavailable();
      },
      issueDiscordRoute: unavailable,
      issueWebhookRoute: () => {
        calls.issueWebhookRoute += 1;
        return unavailable();
      },
      issueGitHubRoute: () => {
        calls.issueGitHubRoute += 1;
        return unavailable();
      },
      ...extra,
    };
    return { calls, instance: new SignalIngress(options) };
  }

  afterEach(() => vi.useRealTimers());

  it("do not open the socket, ask for a ticket or a route, or retry, for any holder kind, and after a reconnect", async () => {
    vi.useFakeTimers();
    const { calls, instance } = ingress({});
    const releases = [instance.acquire("slack"), instance.acquireWebhooks(), instance.acquireGitHub()];
    instance.reconnect();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(calls).toEqual({
      signedIn: 0,
      hostId: 0,
      issueTicket: 0,
      issueSlackRoute: 0,
      issueWebhookRoute: 0,
      issueGitHubRoute: 0,
    });
    for (const release of releases) release();
    await Effect.runPromise(instance.dispose());
  });

  it("with the test seam on, the same holder asks for a ticket", async () => {
    const { calls, instance } = ingress({ centralServicesAvailable: true });
    const release = instance.acquire("slack");
    await vi.waitFor(() => expect(calls.issueTicket).toBeGreaterThan(0));
    release();
    await Effect.runPromise(instance.dispose());
  });
});

describe("saved servers and the remote directory", () => {
  let directory = "";

  beforeEach(() => {
    directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-remote-manager-"));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function manager(extra: { remoteAccessAvailable?: boolean }) {
    const account = new LocalAccountManager();
    return new RemoteServerManager(
      join(directory, "servers.bin"),
      { encrypt: (value) => Buffer.from(value), decrypt: (value) => value.toString() },
      { createTeamAuthTicket: (serverId) => account.createTeamAuthTicket(serverId), getEmail: () => "" },
      { appVersion: "0.0.0", ...extra },
    );
  }

  const refused: ReadonlyArray<
    readonly [string, (target: RemoteServerManager) => Effect.Effect<unknown, object | string>]
  > = [
    ["join", (m) => m.join({ inviteUrl: "e6code2://join?server=x" })],
    ["previewInvite", (m) => m.previewInvite({ inviteUrl: "e6code2://join?server=x" })],
    ["login", (m) => m.login({ serverId: "server-1" })],
    ["retryConnection", (m) => m.retryConnection("server-1")],
  ];

  for (const [name, call] of refused) {
    it(`${name} is refused with the local message`, async () => {
      const failure = await Effect.runPromise(Effect.flip(call(manager({}))));
      expect(messageOf(failure)).toBe(LOCAL_MESSAGE);
    });
  }

  it("select of an unknown or saved remote server is refused as not found", async () => {
    const failure = await Effect.runPromise(Effect.flip(manager({}).select("server-1")));
    expect(messageOf(failure)).toBe(sourceText("error.remote.serverNotFound"));
  });

  it("keeps the local server selectable and starts no remote connection", async () => {
    const target = manager({});
    await Effect.runPromise(target.initialize());
    await expect(Effect.runPromise(target.select("local"))).resolves.toBeDefined();
    target.connectActiveServer();
    await Effect.runPromise(target.startEventConnections());
    await Effect.runPromise(target.wake());
    expect(target.list().every((server) => server.id === "local")).toBe(true);
  });

  it("with the test seam on, a remote call is no longer refused as local-only", async () => {
    const failure = await Effect.runPromise(
      Effect.flip(manager({ remoteAccessAvailable: true }).login({ serverId: "x" })),
    );
    expect(messageOf(failure)).not.toBe(LOCAL_MESSAGE);
  });
});

describe("the sites in the application that start central activity", () => {
  const root = join(import.meta.dirname);
  const read = (file: string) => readFileSync(join(root, file), "utf8");

  it("builds the local account manager and nothing else while central services are off", () => {
    const source = read("account-service-access.ts");
    expect(source).toMatch(/if \(!CENTRAL_SERVICES_AVAILABLE\) \{\s+return new LocalAccountManager\(/u);
  });

  it("never asks the local account for the API address while the application starts", () => {
    const lines = read("application-services.ts")
      .split("\n")
      .filter((line) => line.includes("centralAuth.resolveApiUrl("));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/=>|CENTRAL_SERVICES_AVAILABLE/u);
  });

  it("has no minimum-version check at all: the module is gone and nothing builds or starts it", () => {
    expect(existsSync(join(root, "required-update.ts"))).toBe(false);
    expect(read("application-services.ts")).not.toMatch(/RequiredUpdate|required-update/u);
    expect(read("index.ts")).not.toMatch(/RequiredUpdate|required-update/u);
  });

  it("does not refresh the profile, and builds the analytics transport and failure reports only when on", () => {
    const source = read("application-services.ts");
    expect(source).toMatch(/if \(!\(CENTRAL_SERVICES_AVAILABLE && profileRefreshActive\)\) return;/u);
    expect(source).toMatch(/const analyticsEnabled =\s+ANALYTICS_AVAILABLE &&\s+CENTRAL_SERVICES_AVAILABLE &&/u);
    expect(source).toMatch(/trackingEnabled: CENTRAL_SERVICES_AVAILABLE && analyticsPreference\.enabled/u);
  });

  it("does not start the container setup page, which binds every interface", () => {
    expect(read("application-services.ts")).toMatch(/setupPagePort !== null && !CENTRAL_SERVICES_AVAILABLE/u);
  });

  it("refuses the hosted and server modes before anything else uses them", () => {
    const source = read("index.ts");
    expect(source).toMatch(/if \(!CENTRAL_SERVICES_AVAILABLE && \(hostedServer \|\| serverMode\)\)/u);
    expect(source).toMatch(
      /CENTRAL_SERVICES_AVAILABLE &&\s+!app\.isPackaged &&\s+\(process\.env\.OPENBOT_DEV_REMOTE_ROLE/u,
    );
  });

  it("starts no active-server connection, directory refresh, directory watch or host signal renewal", () => {
    const source = read("index.ts");
    expect(source).toMatch(/CENTRAL_SERVICES_AVAILABLE && built\.centralAuth\.getState\(\)\.status === "signed_in"/u);
    expect(source).toMatch(
      /const publishOnLaunch = \(\) => \{\s+if \(!CENTRAL_SERVICES_AVAILABLE\) \{\s+void runCauseEffect\(provisionLocalHost\(/u,
    );
    expect(source).toMatch(/!CENTRAL_SERVICES_AVAILABLE \|\|\s+generation !== centralAuthGeneration/u);
    expect(source).toMatch(/CENTRAL_SERVICES_AVAILABLE &&\s+isAppWindow\(BrowserWindow\.getFocusedWindow\(\)\)/u);
    expect(source).toMatch(/const renewHostSignal = \(\) => \{\s+if \(!CENTRAL_SERVICES_AVAILABLE\) return;/u);
  });

  it("sends no analytics from the renderer, and no capture URL from the main process", () => {
    expect(read("index.ts")).toMatch(
      /ANALYTICS_AVAILABLE && CENTRAL_SERVICES_AVAILABLE && !app\.isPackaged\s*\? readAnalyticsCaptureUrl/u,
    );
    expect(readFileSync(join(root, "..", "renderer", "src", "analytics.ts"), "utf8")).toMatch(
      /!ANALYTICS_AVAILABLE \|\| appInfo\.centralServicesUnavailable === true\) return null/u,
    );
  });
});
