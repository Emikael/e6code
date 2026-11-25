import { describe, expect, it } from "vitest";
import {
  addMenuVerdict,
  languageVerdict,
  oldPreferences,
  oldPreferencesVerdict,
  paidTextVerdict,
  parseKeyValues,
  plantExpression,
  readExpression,
  restoreExpression,
  SETTINGS_TABS_CENTRAL_OFF,
  settingsPanelVerdict,
  settingsTabsVerdict,
} from "./e6-paid-surfaces";

const body = "General settings text long enough to count as a read panel";
const clean = [{ name: "Settings", text: body, creditsAreOffers: true }];
const EXPECTED = ["General", "Appearance", "Updates"];

describe("what the paid-surfaces steps of the e2e run accept", () => {
  it("accepts surfaces with no offer", () => {
    expect(paidTextVerdict(clean, "en-US").ok).toBe(true);
  });

  it("fails a surface that could not be read or is empty", () => {
    expect(paidTextVerdict([{ name: "Settings", text: null, creditsAreOffers: true }], "en").ok).toBe(false);
    expect(paidTextVerdict([{ name: "Settings", text: "  \n ", creditsAreOffers: true }], "en").ok).toBe(false);
    expect(paidTextVerdict([{ name: "Settings", text: "", creditsAreOffers: false }], "pt-BR").ok).toBe(false);
  });

  it("fails an English offer word on an English UI", () => {
    for (const word of [
      "Billing",
      "Pricing",
      "Upgrade your plan",
      "Referral code",
      "Invite friends",
      "Hosted servers",
    ]) {
      const verdict = paidTextVerdict(
        [{ name: "Settings", text: `General ${word} and more`, creditsAreOffers: false }],
        "en",
      );
      expect(verdict.ok, word).toBe(false);
    }
  });

  it("fails credits only where they would be an offer", () => {
    const text = "Pay with Sunra credits";
    expect(paidTextVerdict([{ name: "Add node", text, creditsAreOffers: true }], "en").ok).toBe(false);
    expect(paidTextVerdict([{ name: "Model picker", text, creditsAreOffers: false }], "en").ok).toBe(true);
  });

  it("fails an amount of money or a payment processor in any language", () => {
    for (const text of [
      "Starter $9 a month",
      "Plano R$ 49 por mês",
      "Only 10 € today",
      "Stripe checkout",
      "https://x.test/checkout/abc",
    ]) {
      expect(paidTextVerdict([{ name: "Panel", text, creditsAreOffers: false }], "pt-BR").ok, text).toBe(false);
    }
  });

  it("is English only for the words, and a run in another language fails its language step", () => {
    expect(languageVerdict("en").ok).toBe(true);
    expect(languageVerdict("en-GB").ok).toBe(true);
    const other = languageVerdict("pt-BR");
    expect(other.ok).toBe(false);
    expect(other.detail).toContain("required paid-surface run is English");
  });

  it("fails an Add node menu with another number of nodes or groups", () => {
    const nodes = (count: number) => Array.from({ length: count }, (_, index) => `n${index}`);
    expect(addMenuVerdict(nodes(10), 3).ok).toBe(true);
    expect(addMenuVerdict(nodes(11), 3).ok).toBe(false);
    expect(addMenuVerdict(nodes(10), 4).ok).toBe(false);
  });
});

describe("the Settings tabs of the e2e run", () => {
  it("lists the 11 tabs of a window without central services, by id and title key", () => {
    expect(SETTINGS_TABS_CENTRAL_OFF.map((tab) => tab.id)).toEqual([
      "general",
      "appearance",
      "notifications",
      "voice",
      "keyboard",
      "profile",
      "app-behavior",
      "dynamic-island",
      "agent-dock",
      "computer-use",
      "updates",
    ]);
  });

  it("fails a list with a missing tab (3 of 11 missing is not a pass), an extra tab, or another order", () => {
    const eleven = SETTINGS_TABS_CENTRAL_OFF.map((tab) => tab.id);
    expect(settingsTabsVerdict(eleven, eleven).ok).toBe(true);
    const missing = settingsTabsVerdict(eleven.slice(0, 8), eleven);
    expect(missing.ok).toBe(false);
    expect(missing.detail).toContain("Missing: agent-dock, computer-use, updates");
    expect(settingsTabsVerdict([...eleven, "billing"], eleven).detail).toContain("Extra: billing");
    expect(settingsTabsVerdict([...eleven].reverse(), eleven).detail).toContain("another order");
    expect(settingsTabsVerdict(EXPECTED, EXPECTED).ok).toBe(true);
  });

  it("fails a press whose tab is not the selected one, whose panel is another one, or whose text is missing or empty", () => {
    const ok = { title: "General", selectedTitle: "General", panelName: "General", text: body };
    expect(settingsPanelVerdict(ok).ok).toBe(true);
    expect(settingsPanelVerdict({ ...ok, selectedTitle: "Voice" }).ok).toBe(false);
    expect(settingsPanelVerdict({ ...ok, selectedTitle: null }).ok).toBe(false);
    expect(settingsPanelVerdict({ ...ok, panelName: "Appearance" }).ok).toBe(false);
    expect(settingsPanelVerdict({ ...ok, panelName: null }).ok).toBe(false);
    expect(settingsPanelVerdict({ ...ok, text: null }).detail).toContain("could not be read");
    expect(settingsPanelVerdict({ ...ok, text: " " }).detail).toContain("empty");
  });
});

describe("the old preferences of the e2e run", () => {
  const now = 1_800_000_000_000;
  const seeded = oldPreferences(now);
  const after = Object.fromEntries(seeded);

  it("seeds the values the old code wrote: times, the four upsell fields, low and full, an 8-character code", () => {
    const map = new Map(seeded);
    expect(Object.keys(JSON.parse(map.get("openbot:hosted-server-upsell:v1:e6-old-account") ?? "{}")).sort()).toEqual([
      "modalCount",
      "modalShownAt",
      "noticeDismissals",
      "noticeHiddenUntil",
    ]);
    expect([
      map.get("openbot:server-upgrade-offered:e6-old-server"),
      map.get("openbot:server-upgrade-offered:e6-old-server-full"),
    ]).toEqual(["low", "full"]);
    expect(JSON.parse(map.get("openbot.referral-code.v1") ?? "{}").code).toMatch(/^[a-hjkmnp-z2-9]{8}$/u);
    expect(map.has("openbot.promotion-code.v1")).toBe(true);
    expect(Object.values(JSON.parse(map.get("openbot:server-plan-reminders") ?? "{}"))).toEqual([now - 2 * 86_400_000]);
  });

  it("passes only when every key has its exact value", () => {
    expect(oldPreferencesVerdict(seeded, after).ok).toBe(true);
  });

  it("fails when a key vanished, a value changed, or the read failed", () => {
    const [firstKey] = seeded[0] ?? [""];
    expect(oldPreferencesVerdict(seeded, { ...after, [firstKey]: null }).detail).toContain("is gone");
    const { [firstKey]: _gone, ...rest } = after;
    expect(oldPreferencesVerdict(seeded, rest).ok).toBe(false);
    expect(oldPreferencesVerdict(seeded, { ...after, [firstKey]: "{}" }).detail).toContain("changed");
    expect(oldPreferencesVerdict(seeded, null).detail).toContain("could not be read");
  });

  it("reads an answer only when it is an object of strings and nulls", () => {
    expect(parseKeyValues('{"a":"1","b":null}')).toEqual({ a: "1", b: null });
    for (const text of ["[]", "null", "3", '{"a":1}', "{", ""]) expect(parseKeyValues(text), text).toBeNull();
  });

  it("plants, reads back and restores what was there before (absent keys are removed again)", () => {
    const store = new Map<string, string>([["openbot.referral-code.v1", "before"]]);
    const window = {
      localStorage: {
        setItem: (key: string, value: string) => store.set(key, value),
        getItem: (key: string) => store.get(key) ?? null,
        removeItem: (key: string) => store.delete(key),
      },
    };
    const run = (expression: string) => new Function("window", `return ${expression}`)(window);
    const previous = parseKeyValues(run(plantExpression(seeded))) ?? {};
    expect(previous["openbot.referral-code.v1"]).toBe("before");
    expect(previous["openbot.promotion-code.v1"]).toBeNull();
    const read = parseKeyValues(run(readExpression(seeded.map(([key]) => key))));
    expect(oldPreferencesVerdict(seeded, read).ok).toBe(true);
    run(restoreExpression(previous));
    expect([...store.entries()]).toEqual([["openbot.referral-code.v1", "before"]]);
  });
});
