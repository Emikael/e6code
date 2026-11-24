import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

describe("the local profile", () => {
  let directory = "";
  let path = "";

  beforeEach(() => {
    directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-local-profile-"));
    path = join(directory, "local-profile.json");
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it("starts without a name or colour", () => {
    const user = new LocalAccountManager({ profilePath: path }).getSignedInUser();
    expect(user).toMatchObject({ id: "local-owner", email: "", name: null, chatColor: null });
  });

  it("saves a name and a colour, tells listeners, and keeps them for the next launch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("The network must not be used."));
    const first = new LocalAccountManager({ profilePath: path });
    const seen: string[] = [];
    first.on("changed", (state) => seen.push(state.status === "signed_in" ? String(state.user.name) : state.status));
    const named = await Effect.runPromise(first.updateName("Ada Lovelace"));
    expect(named).toMatchObject({ status: "signed_in", user: { name: "Ada Lovelace" } });
    await Effect.runPromise(first.updateChatColor("#3366cc"));
    expect(seen).toEqual(["Ada Lovelace", "Ada Lovelace"]);
    const second = new LocalAccountManager({ profilePath: path });
    expect(second.getSignedInUser()).toMatchObject({ name: "Ada Lovelace", chatColor: "#3366cc", email: "" });
    expect(first.transportCalls).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("clears the colour with null", async () => {
    const manager = new LocalAccountManager({ profilePath: path });
    await Effect.runPromise(manager.updateChatColor("#3366cc"));
    await Effect.runPromise(manager.updateChatColor(null));
    expect(manager.getSignedInUser().chatColor).toBeNull();
  });

  it("refuses a name that is too short or unsafe and writes nothing", async () => {
    const manager = new LocalAccountManager({ profilePath: path });
    await expect(Effect.runPromise(manager.updateName("ab"))).rejects.toBeDefined();
    await expect(Effect.runPromise(manager.updateName("   "))).rejects.toBeDefined();
    expect(manager.getSignedInUser().name).toBeNull();
    expect(() => readFileSync(path, "utf8")).toThrow();
  });

  it("ignores a damaged or hand-edited file", () => {
    writeFileSync(path, JSON.stringify({ name: "x", chatColor: "red" }));
    expect(new LocalAccountManager({ profilePath: path }).getSignedInUser()).toMatchObject({
      name: null,
      chatColor: null,
    });
    writeFileSync(path, "{ not json");
    expect(new LocalAccountManager({ profilePath: path }).getSignedInUser().name).toBeNull();
  });

  it("keeps the file private to the user", async () => {
    await Effect.runPromise(new LocalAccountManager({ profilePath: path }).updateName("Ada Lovelace"));
    const { statSync } = await import("node:fs");
    expect(statSync(path).mode & 0o077).toBe(0);
  });

  it("ignores a profile file over the size cap, even when its name and colour are valid", () => {
    const padded = { name: "Ada Lovelace", chatColor: null, padding: "x".repeat(1024 * 1024) };
    writeFileSync(path, JSON.stringify(padded));
    expect(new LocalAccountManager({ profilePath: path }).getSignedInUser().name).toBeNull();
    const big = JSON.stringify({ name: "Ada Lovelace", chatColor: null }).padEnd(17 * 1024, " ");
    writeFileSync(path, big);
    expect(new LocalAccountManager({ profilePath: path }).getSignedInUser().name).toBeNull();
  });

  it("ignores a profile file with a key other than name and chatColor", () => {
    writeFileSync(path, JSON.stringify({ name: "Ada Lovelace", chatColor: null, extra: true }));
    expect(new LocalAccountManager({ profilePath: path }).getSignedInUser().name).toBeNull();
  });

  it("still reads a normal file of a few bytes", () => {
    writeFileSync(path, JSON.stringify({ name: "Ada Lovelace", chatColor: null }));
    expect(new LocalAccountManager({ profilePath: path }).getSignedInUser().name).toBe("Ada Lovelace");
  });

  it("makes an existing, more open file private on the next save", async () => {
    const { chmodSync, statSync } = await import("node:fs");
    writeFileSync(path, JSON.stringify({ name: "Old Name", chatColor: null }));
    chmodSync(path, 0o644);
    await Effect.runPromise(new LocalAccountManager({ profilePath: path }).updateName("Ada Lovelace"));
    expect(statSync(path).mode & 0o077).toBe(0);
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ name: "Ada Lovelace" });
  });

  it("keeps the old file, the old name and no temp file when the replacement is interrupted", async () => {
    const { readdirSync } = await import("node:fs");
    writeFileSync(path, JSON.stringify({ name: "Old Name", chatColor: null }));
    const manager = new LocalAccountManager({
      profilePath: path,
      replaceFile: () => {
        throw new Error("interrupted");
      },
    });
    await expect(Effect.runPromise(manager.updateName("Ada Lovelace"))).rejects.toBeDefined();
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ name: "Old Name" });
    expect(manager.getSignedInUser().name).toBe("Old Name");
    expect(readdirSync(directory)).toEqual(["local-profile.json"]);
  });
});
