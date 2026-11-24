import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AppInfo, CentralAuthUser } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import {
  accountServersFor,
  centralServicesOff,
  gateAccount,
  LOCAL_ACCOUNT_FALLBACK,
  localOnboardingStep,
  localProfileStepShown,
  splashReady,
  splashWaitsForAccount,
  workspaceShown,
} from "./central-services";

const appInfo = (extra: { centralServicesUnavailable?: boolean }): AppInfo => ({
  name: "E6 Code 2",
  version: "0.0.0",
  platform: "darwin",
  variant: "dev",
  ...extra,
});

const user: CentralAuthUser = { id: "local-owner", email: "", name: "Ada", avatarUrl: null };

describe("centralServicesOff", () => {
  it("is on only when the app says central services are unavailable", () => {
    expect(centralServicesOff(appInfo({ centralServicesUnavailable: true }))).toBe(true);
    expect(centralServicesOff(appInfo({}))).toBe(false);
  });
});

describe("gateAccount", () => {
  it("never shows a login: with central services off it is the signed-in user, else the local fallback", () => {
    expect(gateAccount(true, user, null)).toEqual(user);
    expect(gateAccount(true, null, null)).toEqual(LOCAL_ACCOUNT_FALLBACK);
    expect(gateAccount(true, null, user)).toEqual(LOCAL_ACCOUNT_FALLBACK);
  });

  it("keeps the sign-in gate when central services are on", () => {
    expect(gateAccount(false, user, null)).toBeNull();
    expect(gateAccount(false, null, user)).toEqual(user);
    expect(gateAccount(false, null, null)).toBeNull();
  });

  it("the fallback is the fixed local user", () => {
    expect(LOCAL_ACCOUNT_FALLBACK).toMatchObject({ id: "local-owner", email: "", name: null });
  });
});

describe("splashWaitsForAccount", () => {
  it("does not wait for the account when central services are off, whatever its state", () => {
    expect(splashWaitsForAccount(true, "loading")).toBe(false);
    expect(splashWaitsForAccount(true, "error")).toBe(false);
  });

  it("waits while the account is loading when central services are on", () => {
    expect(splashWaitsForAccount(false, "loading")).toBe(true);
    expect(splashWaitsForAccount(false, "signed_in")).toBe(false);
  });
});

describe("localProfileStepShown", () => {
  const base = { off: true, setupCompleted: false, name: null };

  it("asks for a name once, on a fresh profile", () => {
    expect(localProfileStepShown(base)).toBe(true);
  });

  it("does not ask when a name exists, when setup is done, or when central services are on", () => {
    expect(localProfileStepShown({ ...base, name: "Ada" })).toBe(false);
    expect(localProfileStepShown({ ...base, setupCompleted: true })).toBe(false);
    expect(localProfileStepShown({ ...base, off: false })).toBe(false);
  });
});

describe("localOnboardingStep", () => {
  const base = { off: true, setupCompleted: false, languageDone: false, name: null };

  it("shows the language step first, then the name step, then nothing", () => {
    expect(localOnboardingStep(base)).toBe("language");
    expect(localOnboardingStep({ ...base, languageDone: true })).toBe("name");
    expect(localOnboardingStep({ ...base, languageDone: true, name: "Ada" })).toBeNull();
  });

  it("skips both for a profile whose setup is done, and when central services are on", () => {
    expect(localOnboardingStep({ ...base, setupCompleted: true })).toBeNull();
    expect(localOnboardingStep({ ...base, off: false })).toBeNull();
  });

  it("asks for the language even when a name is already saved, because the language was never chosen", () => {
    expect(localOnboardingStep({ ...base, name: "Ada" })).toBe("language");
  });
});

describe("workspaceShown", () => {
  const base = { account: true, onboarding: null, setupCompleted: false, hasContent: false } as const;

  it("does not count the workspace as shown while onboarding is on screen, so the splash does not wait for it", () => {
    expect(workspaceShown({ ...base, onboarding: "language" })).toBe(false);
    expect(workspaceShown({ ...base, onboarding: "name" })).toBe(false);
    expect(workspaceShown(base)).toBe(true);
  });

  it("keeps the old rule once onboarding is over", () => {
    expect(workspaceShown({ ...base, hasContent: true })).toBe(false);
    expect(workspaceShown({ ...base, hasContent: true, setupCompleted: true })).toBe(true);
    expect(workspaceShown({ ...base, account: false })).toBe(false);
  });
});

describe("splashReady", () => {
  const base = {
    started: true,
    waitsForAccount: false,
    workspaceShown: false,
    workspaceReady: false,
    updateRequired: false,
  };

  it("is ready on a fresh profile that is still in onboarding, with no workspace mounted", () => {
    expect(splashReady(base)).toBe(true);
  });

  it("still waits for a workspace that should be on screen", () => {
    expect(splashReady({ ...base, workspaceShown: true })).toBe(false);
    expect(splashReady({ ...base, workspaceShown: true, workspaceReady: true })).toBe(true);
    expect(splashReady({ ...base, workspaceShown: true, updateRequired: true })).toBe(true);
    expect(splashReady({ ...base, started: false })).toBe(false);
    expect(splashReady({ ...base, waitsForAccount: true })).toBe(false);
  });
});

describe("central services before the app info is known", () => {
  it("count as off, so nothing central is fetched while the answer is unknown", () => {
    expect(centralServicesOff(null)).toBe(true);
  });
});

describe("accountServersFor", () => {
  const servers = [
    { id: "local", kind: "local" },
    { id: "child", kind: "remote", thisComputer: true },
    { id: "far", kind: "remote" },
  ] as const;

  it("lists the account's remote servers when central services are on, and none when they are off", () => {
    expect(accountServersFor(false, servers).map((server) => server.id)).toEqual(["far"]);
    expect(accountServersFor(true, servers)).toEqual([]);
  });

  it("is computed once, outside the JSX props of AppView, because a ternary there creates a memo inside an effect", () => {
    const source = readFileSync(join(import.meta.dirname, "AppView.tsx"), "utf8");
    expect(source).not.toMatch(/existingServers=\{centralOff\(\)/u);
    expect(source).toMatch(/accountServersFor\(centralOff\(\), servers\(\)\)/u);
  });
});
