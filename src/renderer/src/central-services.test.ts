import type { AppInfo, CentralAuthUser } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import {
  centralServicesOff,
  gateAccount,
  LOCAL_ACCOUNT_FALLBACK,
  localProfileStepShown,
  splashWaitsForAccount,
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
    expect(centralServicesOff(null)).toBe(false);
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
