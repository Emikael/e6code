import { describe, expect, it } from "vitest";
import {
  addMenuVerdict,
  OLD_PREFERENCES,
  PLANT_OLD_PREFERENCES,
  paidTextVerdict,
  READ_OLD_PREFERENCES,
} from "./e6-paid-surfaces";

const clean = [
  { name: "Settings", text: "General Appearance Notifications Voice Keyboard Profile Updates", creditsAreOffers: true },
];

describe("what the paid-surfaces step of the e2e run accepts", () => {
  it("accepts surfaces with no offer", () => {
    expect(paidTextVerdict(clean, "en-US").ok).toBe(true);
  });

  it("fails an English offer word on an English UI, one per surface and word", () => {
    for (const word of [
      "Billing",
      "Pricing",
      "Upgrade your plan",
      "Referral code",
      "Invite friends",
      "Hosted servers",
    ]) {
      const verdict = paidTextVerdict([{ name: "Settings", text: `General ${word}`, creditsAreOffers: false }], "en");
      expect(verdict.ok, word).toBe(false);
    }
  });

  it("fails credits only where they would be an offer", () => {
    const text = "Pay with Sunra credits";
    expect(paidTextVerdict([{ name: "Add node", text, creditsAreOffers: true }], "en").ok).toBe(false);
    expect(paidTextVerdict([{ name: "Model picker", text, creditsAreOffers: false }], "en").ok).toBe(true);
  });

  it("fails an amount of money or a payment processor in any language", () => {
    for (const text of ["Starter $9", "Plano R$ 49", "10 €", "Stripe", "https://x.test/checkout/abc"]) {
      expect(paidTextVerdict([{ name: "Panel", text, creditsAreOffers: false }], "pt-BR").ok, text).toBe(false);
    }
  });

  it("does not judge English words on another language, and says so", () => {
    const verdict = paidTextVerdict([{ name: "Panel", text: "Billing", creditsAreOffers: true }], "pt-BR");
    expect(verdict.ok).toBe(true);
    expect(verdict.detail).toContain("this UI is");
  });

  it("fails an Add node menu with another number of nodes or groups", () => {
    expect(
      addMenuVerdict(
        Array.from({ length: 10 }, (_, index) => `n${index}`),
        3,
      ).ok,
    ).toBe(true);
    expect(
      addMenuVerdict(
        Array.from({ length: 11 }, (_, index) => `n${index}`),
        3,
      ).ok,
    ).toBe(false);
    expect(
      addMenuVerdict(
        Array.from({ length: 10 }, (_, index) => `n${index}`),
        4,
      ).ok,
    ).toBe(false);
  });

  it("plants one key per old preference of the removed screens, and reads them back", () => {
    const store = new Map<string, string>();
    const window = {
      localStorage: {
        setItem: (key: string, value: string) => store.set(key, value),
        getItem: (key: string) => store.get(key) ?? null,
      },
    };
    const run = (expression: string) => new Function("window", `return ${expression}`)(window);
    expect(run(PLANT_OLD_PREFERENCES)).toBe(OLD_PREFERENCES.length);
    expect(JSON.parse(run(READ_OLD_PREFERENCES))).toEqual(OLD_PREFERENCES.map(([key]) => key));
    expect(OLD_PREFERENCES.map(([key]) => key)).toEqual([
      "openbot:server-plan-reminders",
      "openbot:hosted-server-upsell:v1:e6-old-account",
      "openbot:server-upgrade-offered:e6-old-server",
      "openbot.referral-code.v1",
    ]);
  });
});
