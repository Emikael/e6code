import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { vi } from "vitest";
import { HostService } from "../host-service";
import { TeamStore } from "../team-store";

function quiet(methods: ReadonlyMap<string, () => unknown>): ProxyHandler<object> {
  return {
    get: (_target, property) => {
      if (typeof property !== "string" || property === "then") return undefined;
      return methods.get(property) ?? (() => undefined);
    },
  };
}

export function stub<T>(methods: ReadonlyMap<string, () => unknown> = new Map()): T {
  return Object.create(new Proxy({}, quiet(methods)));
}

export const LOCAL_USER = { id: "local-owner", email: "", name: null, avatarUrl: null, analyticsEnabled: false };

export async function createHostHarness(extra: { centralServicesAvailable?: boolean } = {}) {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-host-harness-"));
  const store = new TeamStore(join(directory, "team.json"));
  await Effect.runPromise(store.initialize());
  await Effect.runPromise(store.configure("E6 Code 2", "owner", "a-long-random-password-for-the-test"));
  const central = {
    getSignedInUser: vi.fn(() => LOCAL_USER),
    registerRemoteHost: vi.fn(() => Effect.succeed(undefined)),
    updateRemoteHostLogo: vi.fn(() => Effect.succeed(null)),
    updateRemoteHostAppearance: vi.fn(() => Effect.void),
    createRemoteInvite: vi.fn(() =>
      Effect.succeed({ inviteId: "i", token: "t", expiresAt: 1, permanent: false, useCount: 0 }),
    ),
    listRemoteInvites: vi.fn(() => Effect.succeed([])),
    issueRemoteHostTicket: vi.fn(() => Effect.succeed({ ticket: "t", signalUrl: "wss://x", expiresAt: 1 })),
    redeemCentralTicket: vi.fn(() => Effect.succeed(null)),
    sendTeamInviteEmail: vi.fn(() => Effect.void),
    sendLiveActivityPush: vi.fn(() => Effect.succeed("sent" as const)),
    sendPushNotification: vi.fn(() => Effect.succeed("sent" as const)),
  };
  const pushStoreList = vi.fn(() => []);
  const host = new HostService({
    appVersion: "0.0.0",
    store,
    agents: stub(),
    agentsReady: stub(),
    skills: stub(),
    sidebarLayout: stub(),
    mailbox: stub(),
    browser: stub(),
    pushNotificationStore: stub(new Map([["list", pushStoreList]])),
    ...central,
    ...extra,
  });
  return {
    host,
    store,
    central,
    pushStoreList,
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}
