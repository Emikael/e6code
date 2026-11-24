// @vitest-environment node

import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LocalAccountManager } from "./local-account-manager";

const { registrations, fetchCalls } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    registrations: new Map<
      string,
      (event: object, payload?: string | object) => Promise<object | string | undefined>
    >(),
    fetchCalls: calls,
  };
});

vi.mock("electron", () => ({
  ipcMain: {
    handle(
      channel: string,
      listener: (event: object, payload?: string | object) => Promise<object | string | undefined>,
    ) {
      registrations.set(channel, listener);
    },
  },
  net: {
    fetch: (input: unknown) => {
      fetchCalls.push(String(input));
      return Promise.reject(new Error("The network must not be used."));
    },
  },
}));

import { type AccountIpcDependencies, accountIpcHandlers } from "./ipc/account-handlers";

const TRUSTED = { senderFrame: { url: "openbot-app://app/index.html" }, sender: { id: 1 } };
const LOCAL_MESSAGE = sourceText("error.auth.localOnly");

function register() {
  const calls = { configure: 0, start: 0, refreshRegistration: 0, refreshServers: 0 };
  const manager = new LocalAccountManager();
  const { auth } = accountIpcHandlers({
    centralAuth: manager,
    refreshServers: () => {
      calls.refreshServers += 1;
    },
    host: {
      configure: () =>
        Effect.sync(() => {
          calls.configure += 1;
          throw new Error("The host must not be configured for a sign-in path.");
        }),
      getStatus: vi.fn<AccountIpcDependencies["host"]["getStatus"]>(),
      start: () =>
        Effect.sync(() => {
          calls.start += 1;
          throw new Error("The host must not start for a sign-in path.");
        }),
      getMobileConnectHost: () => null,
      refreshRegistration: () =>
        Effect.sync(() => {
          calls.refreshRegistration += 1;
        }),
    },
  });
  for (const [name, bind] of Object.entries(auth)) bind(`auth:${name}`);
  return calls;
}

function messageOf(error: object | string | null): string {
  if (typeof error === "object" && error !== null && "cause" in error && error.cause !== undefined) {
    return messageOf(error.cause);
  }
  return error instanceof Error ? error.message : String(error);
}

function invoke(name: string, payload?: string | object): Promise<object | string | undefined> {
  const listener = registrations.get(`auth:${name}`);
  if (!listener) throw new Error(`auth:${name} is not registered.`);
  return Promise.resolve().then(() => listener(TRUSTED, payload));
}

describe("the account IPC while central services are off", () => {
  beforeEach(() => {
    registrations.clear();
    fetchCalls.length = 0;
  });

  it("answers the state with the local user and lets the caller retry", async () => {
    register();
    await expect(invoke("getState")).resolves.toMatchObject({ status: "signed_in", user: { id: "local-owner" } });
    await expect(invoke("retry")).resolves.toMatchObject({ status: "signed_in" });
  });

  const rejected: ReadonlyArray<readonly [string, string | object | undefined]> = [
    ["requestEmailCode", "someone@example.com"],
    ["verifyEmailCode", { challengeId: "challenge", code: "123456" }],
    ["logout", undefined],
    ["openCompanySignIn", undefined],
    ["listAccountSessions", undefined],
    ["revokeAccountSession", "session-1"],
    ["listMobileConnectedDevices", undefined],
    ["revokeMobileConnectedDevice", "session-1"],
    ["revokeMobileConnectLink", undefined],
    ["listOwnerTransfers", undefined],
    ["acceptOwnerTransfer", "transfer-1"],
    ["declineOwnerTransfer", "transfer-1"],
    ["createMobileConnect", undefined],
    ["createMobileConnectLink", undefined],
    ["cancelMobileConnect", undefined],
  ];

  for (const [name, payload] of rejected) {
    it(`auth:${name} rejects with the local message and makes no request`, async () => {
      register();
      const failure = await invoke(name, payload).then(
        () => null,
        (error: object | string) => error,
      );
      expect(messageOf(failure)).toBe(LOCAL_MESSAGE);
      expect(fetchCalls).toEqual([]);
    });
  }

  it("saves a local name and colour without any request", async () => {
    register();
    await expect(invoke("updateName", "Ada Lovelace")).resolves.toMatchObject({ user: { name: "Ada Lovelace" } });
    await expect(invoke("updateChatColor", "#3366cc")).resolves.toMatchObject({ user: { chatColor: "#3366cc" } });
    expect(fetchCalls).toEqual([]);
  });

  it("never configures or starts the host for mobile connect", async () => {
    const calls = register();
    for (const name of ["createMobileConnect", "createMobileConnectLink"]) {
      const failure = await invoke(name).then(
        () => null,
        (error: object | string) => error,
      );
      expect(messageOf(failure)).toBe(LOCAL_MESSAGE);
    }
    expect(calls).toEqual({ configure: 0, start: 0, refreshRegistration: 0, refreshServers: 0 });
  });
});
