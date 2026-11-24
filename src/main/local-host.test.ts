// @vitest-environment node

import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCAL_HOST_OWNER_USERNAME, provisionLocalHost } from "./local-host";
import { isRemoteEntryRoute } from "./team-api-remote-routes";
import { TeamStore } from "./team-store";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-local-host-test", isPackaged: false },
  safeStorage: { isEncryptionAvailable: () => false },
}));

const LOCAL_MESSAGE = sourceText("error.auth.localOnly");

describe("local host provisioning", () => {
  let directory = "";

  beforeEach(() => {
    directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-local-host-"));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  async function openStore(): Promise<TeamStore> {
    const store = new TeamStore(join(directory, "team.json"));
    await Effect.runPromise(store.initialize());
    return store;
  }

  function host() {
    const started: string[] = [];
    return {
      started,
      host: {
        startLoopbackOnly: () =>
          Effect.sync(() => {
            started.push("started");
            return { apiUrl: "http://localhost:4000" };
          }),
      },
    };
  }

  it("creates an owner with a per-install password and no account, then starts on loopback only", async () => {
    const store = await openStore();
    const { host: fake, started } = host();
    await Effect.runPromise(provisionLocalHost({ store, host: fake, serverName: "E6 Code 2" }));
    expect(store.configured).toBe(true);
    expect(started).toEqual(["started"]);
    expect(store.getOwnerMemberId()).not.toBeNull();
    expect(store.getOwnerEmail()).toBeNull();
    expect(store.getOwnerAnalyticsIdentity()).toBeNull();
    expect(store.getIdentity()?.serverName).toBe("E6 Code 2");
  });

  it("keeps the same identity and owner on a second launch, and does not configure again", async () => {
    const first = await openStore();
    await Effect.runPromise(provisionLocalHost({ store: first, host: host().host, serverName: "E6 Code 2" }));
    const identity = first.getIdentity();
    const owner = first.getOwnerMemberId();
    const second = await openStore();
    const { host: fake, started } = host();
    await Effect.runPromise(provisionLocalHost({ store: second, host: fake, serverName: "Another name" }));
    expect(second.getIdentity()?.serverId).toBe(identity?.serverId);
    expect(second.getOwnerMemberId()).toBe(owner);
    expect(second.getIdentity()?.serverName).toBe("E6 Code 2");
    expect(started).toEqual(["started"]);
  });

  it("gives the owner a password nobody has been shown: a login with a guessed one fails", async () => {
    const store = await openStore();
    await Effect.runPromise(provisionLocalHost({ store, host: host().host, serverName: "E6 Code 2" }));
    for (const guess of ["owner", "password", "", LOCAL_HOST_OWNER_USERNAME]) {
      await expect(Effect.runPromise(store.login(LOCAL_HOST_OWNER_USERNAME, guess))).rejects.toBeDefined();
    }
  });

  it("writes nothing but the team file in the profile folder", async () => {
    const store = await openStore();
    await Effect.runPromise(provisionLocalHost({ store, host: host().host, serverName: "E6 Code 2" }));
    expect(readdirSync(directory).every((name) => name.startsWith("team.json"))).toBe(true);
  });
});

describe("what a local-only host answers to remote entry points", () => {
  it("names the invitation, join and central ticket routes and nothing a local owner needs", () => {
    expect(isRemoteEntryRoute("POST", TEAM_API_ROUTES.join.invitationPreview)).toBe(true);
    expect(isRemoteEntryRoute("POST", TEAM_API_ROUTES.join.server)).toBe(true);
    expect(isRemoteEntryRoute("POST", TEAM_API_ROUTES.join.account)).toBe(true);
    expect(isRemoteEntryRoute("POST", TEAM_API_ROUTES.auth.account)).toBe(true);
    expect(isRemoteEntryRoute("POST", TEAM_API_ROUTES.auth.login)).toBe(false);
    expect(isRemoteEntryRoute("GET", TEAM_API_ROUTES.identity)).toBe(false);
    expect(isRemoteEntryRoute("GET", TEAM_API_ROUTES.compatibility)).toBe(false);
    expect(isRemoteEntryRoute("GET", TEAM_API_ROUTES.me)).toBe(false);
  });

  it("is applied by the Team API before any of those routes runs, and strips the remote options", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(join(import.meta.dirname, "team-api-server.ts"), "utf8");
    expect(source).toMatch(/!this\.#remoteEntryPoints && isRemoteEntryRoute\(method, url\.pathname\)/u);
    expect(source).toMatch(/remoteScreen, createInvite, redeemCentralTicket/u);
    const host = readFileSync(join(import.meta.dirname, "host-service.ts"), "utf8");
    expect(host).toMatch(/remoteEntryPoints: this\.#centralServices/u);
  });
});

describe("remote sessions on the team store", () => {
  let directory = "";

  beforeEach(() => {
    directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-remote-session-"));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const session = { sessionId: "s", membershipId: "m", userId: "u", role: "member" as const };

  it("are not minted while central services are off", async () => {
    const store = new TeamStore(join(directory, "team.json"));
    await Effect.runPromise(store.initialize());
    await Effect.runPromise(store.configure("E6 Code 2", "owner", "a-long-random-password-for-the-test"));
    expect(() => store.openRemoteSession(session)).toThrow(LOCAL_MESSAGE);
  });

  it("are minted with the test seam on", async () => {
    const store = new TeamStore(join(directory, "team.json"), null, { centralServicesAvailable: true });
    await Effect.runPromise(store.initialize());
    await Effect.runPromise(store.configure("E6 Code 2", "owner", "a-long-random-password-for-the-test"));
    expect(store.openRemoteSession(session).member.id).toBe("m");
  });
});
