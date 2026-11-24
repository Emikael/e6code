import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCAL_ACCOUNT_ID, LocalAccountManager } from "./local-account-manager";

const LOCAL_MESSAGE = sourceText("error.auth.localOnly");

function messageOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "cause" in error && error.cause !== undefined) {
    return messageOf(error.cause);
  }
  return error instanceof Error ? error.message : String(error);
}

async function failureOf(effect: Effect.Effect<unknown, unknown>): Promise<string> {
  return messageOf(await Effect.runPromise(Effect.flip(Effect.catchDefect(effect, (defect) => Effect.fail(defect)))));
}

describe("the local account", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  let manager: LocalAccountManager;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("The network must not be used."));
    manager = new LocalAccountManager();
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("is always signed in as one fixed local user with no email", () => {
    const state = manager.getState();
    expect(state).toEqual({
      status: "signed_in",
      user: { id: LOCAL_ACCOUNT_ID, email: "", name: null, avatarUrl: null, analyticsEnabled: false, chatColor: null },
    });
    expect(LOCAL_ACCOUNT_ID).toBe("local-owner");
    expect(LOCAL_ACCOUNT_ID).not.toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/iu);
    expect(manager.getSignedInUser().id).toBe("local-owner");
    expect(manager.hasSession()).toBe(false);
    expect(manager.canPersistSession()).toBe(false);
  });

  it("starts, retries and refreshes without a request, and stays signed in", async () => {
    await expect(Effect.runPromise(manager.initialize())).resolves.toMatchObject({ status: "signed_in" });
    await expect(Effect.runPromise(manager.retry())).resolves.toMatchObject({ status: "signed_in" });
    await expect(Effect.runPromise(manager.refreshProfile())).resolves.toMatchObject({ status: "signed_in" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("has no central credential and no central URL", () => {
    expect(manager.hostSiteCredential("host-1")).toBeNull();
    manager.useHostCredential("host-1", "machine-token");
    expect(manager.hostSiteCredential("host-1")).toBeNull();
    expect(() => manager.resolveApiUrl("/v1/me")).toThrow(LOCAL_MESSAGE);
    expect(() => manager.resolveApiUrl("/")).toThrow(LOCAL_MESSAGE);
  });

  const probes: ReadonlyArray<readonly [string, (manager: LocalAccountManager) => Effect.Effect<unknown, unknown>]> = [
    ["requestEmailCode", (m) => m.requestEmailCode("someone@example.com")],
    ["verifyEmailCode", (m) => m.verifyEmailCode("challenge", "123456")],
    ["openCompanySignIn", (m) => m.openCompanySignIn()],
    ["logout", (m) => m.logout()],
    ["updateName", (m) => m.updateName("Someone")],
    ["updateAnalytics", (m) => m.updateAnalytics(true, 0)],
    ["listAccountSessions", (m) => m.listAccountSessions()],
    ["listRemoteHosts", (m) => m.listRemoteHosts()],
    ["issueRemoteHostTicket", (m) => m.issueRemoteHostTicket("host-1")],
    ["issueSlackRoute", (m) => m.issueSlackRoute("host-1")],
    ["issueWebhookRoute", (m) => m.issueWebhookRoute("host-1")],
    ["verifyRemoteSessionTicket", (m) => m.verifyRemoteSessionTicket("ticket")],
    ["redeemTeamAuthTicket", (m) => m.redeemTeamAuthTicket("ticket", "server-1")],
    ["requestAuthorized", (m) => m.requestAuthorized("/v1/feedback/similar", { method: "POST" }, (value) => value)],
    ["downloadAuthorized", (m) => m.downloadAuthorized("/v1/skills/1/content")],
    ["downloadRemoteHostLogo", (m) => m.downloadRemoteHostLogo("host-1", "1")],
    ["previewRemoteInvite", (m) => m.previewRemoteInvite("token")],
    ["redeemHostedServerClaim", (m) => m.redeemHostedServerClaim("claim")],
    ["createTeamAuthTicket", (m) => m.createTeamAuthTicket("server-1")],
    ["startRemoteSession", (m) => m.startRemoteSession("host-1")],
    ["issueRemoteSessionTicket", (m) => m.issueRemoteSessionTicket("session-1", "key")],
    ["endRemoteSession", (m) => m.endRemoteSession("session-1")],
    ["listRemoteInvites", (m) => m.listRemoteInvites("host-1")],
    ["acceptRemoteInvite", (m) => m.acceptRemoteInvite("token")],
    ["revokeRemoteInvite", (m) => m.revokeRemoteInvite("invite-1")],
    ["listRemoteMembers", (m) => m.listRemoteMembers("host-1")],
  ];

  for (const [name, call] of probes) {
    it(`${name} fails locally with the local message and makes no request`, async () => {
      await expect(failureOf(call(manager))).resolves.toBe(LOCAL_MESSAGE);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(manager.transportCalls).toBe(0);
    });
  }

  it("redeemServerClaim keeps its issue shape, carries the local message and makes no transport call", async () => {
    const issue = await Effect.runPromise(manager.redeemServerClaim("claim"));
    expect(issue?.message).toBe(LOCAL_MESSAGE);
    expect(manager.transportCalls).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("says in plain words that accounts and online services are not available", () => {
    expect(LOCAL_MESSAGE).toMatch(/not available/iu);
    expect(LOCAL_MESSAGE).not.toMatch(/sign in/iu);
  });
});
