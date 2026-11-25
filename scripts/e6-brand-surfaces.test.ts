import { translateFor } from "@openbot/i18n";
import { describe, expect, it } from "vitest";
import { TRANSLATED_LOCALES } from "../packages/i18n/src/locale";
import {
  BRAND_SCREENS,
  brandScreenVerdict,
  mergeCaptures,
  nameBearingKeys,
  OLD_NAME_SOURCE,
  pageCaptureSource,
} from "./e6-brand-surfaces";

describe("the keys that carry the product name", () => {
  const english = translateFor("en");

  it("are taken from the catalog: plain texts that hold E6 Code and no placeholder", () => {
    const keys = nameBearingKeys(english);
    expect(keys.length).toBeGreaterThan(100);
    expect(keys).toContain("settings.language.description");
    for (const key of keys) expect(english(key), key).toContain("E6 Code");
    for (const key of keys) expect(english(key), key).not.toMatch(/\{\w+\}/u);
  });

  it("are listed for each screen, and carry the name in every one of the 15 locales", () => {
    for (const screen of Object.values(BRAND_SCREENS)) {
      expect(screen.expectedKeys.length).toBeGreaterThan(0);
      for (const locale of TRANSLATED_LOCALES) {
        const t = translateFor(locale);
        for (const key of screen.expectedKeys) expect(t(key), `${locale} ${key}`).toContain("E6 Code");
      }
    }
  });
});

describe("brandScreenVerdict", () => {
  const screen = BRAND_SCREENS.settings;
  const [first] = screen.expectedKeys;
  const good = { readElements: 40, oldNameElements: 0, foundKeys: first ? [first] : [] };

  it("passes when an expected name element is shown and no old name is", () => {
    expect(brandScreenVerdict("settings", good).ok).toBe(true);
  });

  it("fails when an old form of the name is shown, naming the count and never the text", () => {
    const verdict = brandScreenVerdict("settings", { ...good, oldNameElements: 2 });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toMatch(/2/u);
  });

  it("fails when no expected name element is shown, and says which keys were expected", () => {
    const verdict = brandScreenVerdict("settings", { ...good, foundKeys: [] });
    expect(verdict.ok).toBe(false);
    for (const key of screen.expectedKeys) expect(verdict.detail).toContain(key);
  });

  it("fails an empty or unreadable capture", () => {
    expect(brandScreenVerdict("settings", { ...good, readElements: 0 }).ok).toBe(false);
    expect(brandScreenVerdict("settings", null).ok).toBe(false);
  });

  it("does not count found keys that this screen did not expect", () => {
    expect(brandScreenVerdict("settings", { ...good, foundKeys: ["menu.quit"] }).ok).toBe(false);
  });
});

describe("the in-page capture", () => {
  it("uses the same forms as the brand check, so an entity or a dash cannot hide the old name", () => {
    const form = new RegExp(OLD_NAME_SOURCE, "gu");
    for (const shown of ["OpenBot", "Open Bot", "open-bot", "Open‐Bot", "OPENBOT", "OpenBota"])
      expect(shown.normalize("NFKC").match(form), shown).not.toBeNull();
    for (const shown of ["E6 Code", "An open bottle", "Reopen botany"])
      expect(shown.normalize("NFKC").match(form), shown).toBeNull();
  });

  it("returns counts and key names only, never page text", () => {
    const source = pageCaptureSource([["settings.language.description", "E6 Code shows menus."]]);
    expect(source).toContain("readElements");
    expect(source).not.toMatch(/return[^;]*innerText/u);
  });
});

describe("mergeCaptures", () => {
  it("adds the counts, unites the keys, and is unreadable when one read was", () => {
    const merged = mergeCaptures([
      { readElements: 3, oldNameElements: 0, foundKeys: ["a"] },
      { readElements: 4, oldNameElements: 1, foundKeys: ["a", "b"] },
    ]);
    expect(merged).toEqual({ readElements: 7, oldNameElements: 1, foundKeys: ["a", "b"] });
    expect(mergeCaptures([{ readElements: 1, oldNameElements: 0, foundKeys: [] }, null])).toBeNull();
    expect(mergeCaptures([])).toBeNull();
  });
});
