import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SETTINGS_TABS_CENTRAL_OFF } from "../../../../../scripts/e6-paid-surfaces";
import { navItems, settingsNavGroup, settingsRowShown, settingsTabShown } from "./settings-tabs";

const mac = { platform: "darwin", chatWindow: false } as const;
const off = { ...mac, centralServicesUnavailable: true };

describe("settings tabs while central services are off", () => {
  it("hides the mobile connection tab", () => {
    expect(settingsTabShown("mobile-connect", off)).toBe(false);
    expect(settingsTabShown("mobile-connect", mac)).toBe(true);
  });

  it("keeps the profile tab, which becomes the local profile, and the rest", () => {
    for (const tab of ["profile", "general", "appearance", "updates", "notifications"] as const) {
      expect(settingsTabShown(tab, off)).toBe(true);
    }
  });

  it("lists no account tab but the profile when off", () => {
    const shown = navItems.filter(
      (item) => settingsTabShown(item.value, off) && item.group === "settings.sections.group.account",
    );
    expect(shown.map((item) => item.value)).toEqual(["profile"]);
  });

  it("hides the email and sessions rows of the profile search", () => {
    const profile = navItems.find((item) => item.value === "profile");
    for (const row of profile?.rows ?? []) {
      expect(settingsRowShown(row, "darwin", true)).toBe(false);
      expect(settingsRowShown(row, "darwin", false)).toBe(true);
    }
  });
});

describe("the group heading above the profile tab", () => {
  const profile = navItems.find((item) => item.value === "profile");

  it("is Account when central services are on", () => {
    expect(profile && settingsNavGroup(profile, false)).toBe("settings.sections.group.account");
  });

  it("is This computer when they are off, because nothing is an account then", () => {
    expect(profile && settingsNavGroup(profile, true)).toBe("settings.sections.group.thisComputer");
  });

  it("leaves other tabs' groups alone", () => {
    const updates = navItems.find((item) => item.value === "updates");
    expect(updates && settingsNavGroup(updates, true)).toBe(updates?.group);
  });
});

describe("the update row for server members in the settings search", () => {
  it("is not listed while central services are off", () => {
    const updates = navItems.find((item) => item.value === "updates");
    const row = updates?.rows.find((candidate) => candidate.titleKey === "settings.updates.allowRemote.title");
    expect(row).toBeDefined();
    if (row) {
      expect(settingsRowShown(row, "darwin", true)).toBe(false);
      expect(settingsRowShown(row, "darwin", false)).toBe(true);
    }
  });
});

describe("settings have no analytics switch", () => {
  it("lists no analytics row in the search of any tab", () => {
    const keys = navItems.flatMap((item) => item.rows.flatMap((row) => [row.titleKey, row.descriptionKey ?? ""]));
    expect(keys.filter((key) => /analytics/iu.test(key))).toEqual([]);
  });

  it("does not draw an analytics switch, its wording or a product-analytics setting in the General tab", () => {
    const source = readFileSync(join(import.meta.dirname, "SettingsGeneralTab.tsx"), "utf8");
    expect(source).not.toMatch(/analytics/iu);
    expect(source).not.toContain("settings.permissions.title");
  });
});

describe("settings offer nothing that is sold (LIC-1: E6 Code 2 and its features are never sold)", () => {
  const PAID =
    /billing|referral|credit|pricing|paywall|upgrade|purchase|subscription|hosted-?server|storage-?tier|\bplan\b/iu;

  it("has no tab for billing, referral or hosted servers", () => {
    const values: string[] = navItems.map((item) => item.value);
    for (const gone of ["billing", "referral", "hosted-servers"]) expect(values).not.toContain(gone);
  });

  it("names no tab, title, description or searchable row with a plan, credits, a purchase, a referral or a hosted server", () => {
    const keys = navItems.flatMap((item) => [
      item.value,
      item.titleKey,
      item.descriptionKey ?? "",
      ...item.rows.flatMap((row) => [row.titleKey, row.descriptionKey ?? ""]),
    ]);
    expect(keys.filter((key) => PAID.test(key))).toEqual([]);
  });

  it("lists exactly these tabs with central services on", () => {
    const shown = navItems.filter((item) => settingsTabShown(item.value, mac)).map((item) => item.value);
    expect([...shown].sort()).toEqual([
      "agent-dock",
      "app-behavior",
      "appearance",
      "computer-use",
      "dynamic-island",
      "general",
      "keyboard",
      "mobile-connect",
      "notifications",
      "profile",
      "updates",
      "voice",
    ]);
  });

  it("lists exactly the same tabs but the mobile connection one while central services are off", () => {
    const shown = navItems.filter((item) => settingsTabShown(item.value, off)).map((item) => item.value);
    expect([...shown].sort()).toEqual([
      "agent-dock",
      "app-behavior",
      "appearance",
      "computer-use",
      "dynamic-island",
      "general",
      "keyboard",
      "notifications",
      "profile",
      "updates",
      "voice",
    ]);
  });
});

describe("the Settings tabs that the e2e run expects", () => {
  it("are exactly the tabs that a window without central services lists, by id and title, on every platform", () => {
    for (const platform of ["darwin", "win32", "linux"] as const) {
      const listed = navItems
        .filter((item) =>
          settingsTabShown(item.value, { platform, chatWindow: false, centralServicesUnavailable: true }),
        )
        .map((item) => ({ id: item.value, titleKey: item.titleKey }));
      expect(SETTINGS_TABS_CENTRAL_OFF, platform).toEqual(listed);
    }
  });
});
