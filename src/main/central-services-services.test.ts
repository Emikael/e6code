// @vitest-environment node

import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BillingDesktopService } from "./billing-service";
import { CreditsDesktopService } from "./credits-service";
import { feedbackSender } from "./feedback";
import { HostedServerDesktopService } from "./hosted-server-service";
import { HostedSiteDesktopService } from "./hosted-site-service";
import { LicenseDesktopService } from "./license-service";
import { LocalAccountManager } from "./local-account-manager";
import { ReferralDesktopService } from "./referral-service";
import { SkillMarketplaceService } from "./skill-marketplace-service";

vi.mock("electron", () => ({
  net: { fetch: () => Promise.reject(new Error("The network must not be used.")) },
  app: { getPath: () => "/tmp/e6-services-test", isPackaged: false },
}));

const LOCAL_MESSAGE = sourceText("error.auth.localOnly");

function messageOf(error: object | string | null): string {
  if (typeof error === "object" && error !== null && "cause" in error && error.cause !== undefined) {
    return messageOf(error.cause);
  }
  return error instanceof Error ? error.message : String(error);
}

describe("central-only services reject on their own", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  const opened: string[] = [];
  const open = (url: string) => {
    opened.push(url);
    return Promise.resolve();
  };

  beforeEach(() => {
    opened.length = 0;
    fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("The network must not be used."));
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  const account = () => new LocalAccountManager();

  const calls: ReadonlyArray<readonly [string, () => Effect.Effect<unknown, object | string>]> = [
    ["billing", () => new BillingDesktopService(account(), open).getState()],
    ["credits", () => new CreditsDesktopService(account(), open).getState()],
    ["license", () => new LicenseDesktopService(account(), open).getState()],
    ["referral", () => new ReferralDesktopService(account(), open).getState({ filter: "all", page: 0 })],
    ["hosted servers", () => new HostedServerDesktopService(account(), open).list()],
    ["hosted sites", () => new HostedSiteDesktopService(account()).list()],
    ["skill marketplace", () => new SkillMarketplaceService(account(), () => []).list()],
    ["skill marketplace, my submissions", () => new SkillMarketplaceService(account(), () => []).listMine()],
  ];

  for (const [name, call] of calls) {
    it(`${name} fails with the local message, makes no request and opens no link`, async () => {
      const failure = await Effect.runPromise(Effect.flip(call()));
      expect(messageOf(failure)).toBe(LOCAL_MESSAGE);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(opened).toEqual([]);
    });
  }

  it("feedback is signed out: nothing is sent, found or withdrawn", async () => {
    const feedback = feedbackSender(account());
    expect(feedback.signedIn()).toBe(false);
    await expect(Effect.runPromise(feedback.similar("A title"))).resolves.toEqual([]);
    await expect(Effect.runPromise(feedback.withdraw(1))).resolves.toEqual({ status: "signedOut" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
