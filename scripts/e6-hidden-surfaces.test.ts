import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translateFor } from "@openbot/i18n";
import { describe, expect, it } from "vitest";
import {
  CONNECTOR_APPS_HIDDEN,
  CONNECTOR_APPS_SHOWN,
  exactSetVerdict,
  HIDDEN_RAIL_PAGE_KEYS,
  HIDDEN_SECTION_TITLE_KEYS,
  HIDDEN_VAULT_TAB_KEYS,
  marketplaceAppsVerdict,
  RAIL_PAGES,
  railVerdict,
  SERVER_SETTINGS_SECTIONS,
  serverSettingsVerdict,
  type Translate,
  tabName,
  VAULT_COPY_SELECTORS,
  VAULT_TABS,
  vaultCopyVerdict,
  vaultTabsVerdict,
} from "./e6-hidden-surfaces";

const t: Translate = (key) => translateFor("en")(key);
const names = (keys: readonly Parameters<Translate>[0][]) => keys.map(t);

describe("the expected sets are real texts of the window", () => {
  it("every key of every list has an English text, and the hidden ones differ from the shown ones", () => {
    for (const key of [
      ...SERVER_SETTINGS_SECTIONS.map((section) => section.titleKey),
      ...HIDDEN_SECTION_TITLE_KEYS,
      ...RAIL_PAGES.map((page) => page.titleKey),
      ...HIDDEN_RAIL_PAGE_KEYS,
      ...CONNECTOR_APPS_SHOWN,
      ...CONNECTOR_APPS_HIDDEN,
      ...VAULT_TABS,
      ...HIDDEN_VAULT_TAB_KEYS,
    ])
      expect(t(key).length, key).toBeGreaterThan(0);
    const shown = new Set(names([...SERVER_SETTINGS_SECTIONS.map((section) => section.titleKey), ...VAULT_TABS]));
    for (const hidden of names([...HIDDEN_SECTION_TITLE_KEYS, ...HIDDEN_VAULT_TAB_KEYS]))
      expect(shown.has(hidden), hidden).toBe(false);
  });

  it("the Server Settings expectation is the modal's section list minus T7's central sections and the hidden ones", () => {
    const source = readFileSync(
      join(import.meta.dirname, "../src/renderer/src/features/servers/ServerSettingsModal.tsx"),
      "utf8",
    );
    const central = /CENTRAL_ONLY_SECTIONS[^=]*= new Set\(\[([^\]]*)\]/u.exec(source)?.[1] ?? "";
    expect(central.replaceAll(/["\s]/gu, "").split(",")).toEqual(["members", "roles", "audit", "desktop", "sites"]);
    const nav = [...source.matchAll(/\{ value: "([a-z-]+)", icon: [A-Za-z0-9]+/gu)].map((match) => match[1]);
    // "updates" is only offered for a remote server (ServerSettingsOverlay: remoteUpdateServer), never the local one.
    const expectedIds = nav.filter(
      (id) => !["members", "roles", "audit", "desktop", "sites", "experimental", "updates"].includes(id ?? ""),
    );
    expect(SERVER_SETTINGS_SECTIONS.map((section) => section.id).sort()).toEqual([...expectedIds].sort());
  });
});

describe("vaultCopyVerdict: the Vault's intro and empty state while cards are hidden", () => {
  const intro = t("vault.items.descriptionNoCards");
  const scopedIntro = t("vault.items.scopedDescriptionNoCards");
  const emptyText = t("vault.emptyNoCards");
  const read = (over: Partial<Parameters<typeof vaultCopyVerdict>[0]> = {}) => ({
    intro: [intro],
    empty: [emptyText],
    allCount: 0,
    headerNew: 1,
    headerOld: 0,
    ...over,
  });

  it("accepts the card-free intro, empty state and Server Settings line, scoped or not", () => {
    expect(vaultCopyVerdict(read(), t).ok).toBe(true);
    expect(vaultCopyVerdict(read({ intro: [scopedIntro] }), t).ok).toBe(true);
  });

  it("fails when an element was not found, each named, with an empty capture failing too", () => {
    expect(vaultCopyVerdict(read({ intro: [] }), t).detail).toContain("intro element was not found");
    expect(vaultCopyVerdict(read({ empty: [] }), t).detail).toContain("no empty-state row");
    expect(vaultCopyVerdict(read({ intro: [], empty: [], allCount: null, headerNew: 0 }), t).ok).toBe(false);
    expect(vaultCopyVerdict(read({ intro: [intro, intro] }), t).ok).toBe(false);
  });

  it("fails when the old intro, the old empty state or card wording is back, naming the element and the word class", () => {
    for (const old of [t("vault.items.description"), t("vault.items.scopedDescription")]) {
      const verdict = vaultCopyVerdict(read({ intro: [old] }), t);
      expect(verdict.ok).toBe(false);
      expect(verdict.detail).toContain("intro");
      expect(verdict.detail).toContain("word class card");
    }
    const emptyVerdict = vaultCopyVerdict(read({ empty: [t("vault.empty")] }), t);
    expect(emptyVerdict.ok).toBe(false);
    expect(emptyVerdict.detail).toContain("empty-state row");
    expect(vaultCopyVerdict(read({ intro: [`${intro} Add a card.`] }), t).ok).toBe(false);
    expect(vaultCopyVerdict(read({ headerOld: 1 }), t).ok).toBe(false);
    expect(vaultCopyVerdict(read({ headerNew: 0 }), t).ok).toBe(false);
  });

  it("never puts the text it read into a diagnostic", () => {
    const secret = "Library card renewal for ada@example.test";
    for (const bad of [
      read({ intro: [secret] }),
      read({ intro: [`${intro} ${secret}`] }),
      read({ empty: [secret] }),
      read({ intro: [t("vault.items.description")], empty: [secret] }),
    ]) {
      const verdict = vaultCopyVerdict(bad, t);
      expect(verdict.ok).toBe(false);
      expect(verdict.detail).not.toContain("Library");
      expect(verdict.detail).not.toContain("ada@example");
      expect(verdict.detail).not.toContain(intro);
    }
  });

  it("requires the card-free empty state only when the Vault holds nothing", () => {
    expect(vaultCopyVerdict(read({ empty: [], allCount: 3 }), t).ok).toBe(true);
    expect(vaultCopyVerdict(read({ empty: [], allCount: 0 }), t).ok).toBe(false);
    expect(vaultCopyVerdict(read({ allCount: null }), t).ok).toBe(false);
  });

  it("selects the two markers only, never a shared row class", () => {
    expect(VAULT_COPY_SELECTORS.intro).toContain('data-vault-copy="intro"');
    expect(VAULT_COPY_SELECTORS.empty).toContain('data-vault-copy="empty"');
    for (const shared of ["settings-modal-row", "integrations-hub-row", "vault-icon", "server-settings-empty-row"])
      expect(Object.values(VAULT_COPY_SELECTORS).join(" ")).not.toContain(shared);
  });
});

describe("exactSetVerdict", () => {
  it("fails on an empty capture, a missing name, an extra name, a forbidden name and a wrong order", () => {
    expect(exactSetVerdict("L", [], ["a"]).ok).toBe(false);
    expect(exactSetVerdict("L", ["a"], ["a", "b"]).detail).toContain("Missing: b");
    expect(exactSetVerdict("L", ["a", "b", "c"], ["a", "b"]).detail).toContain("Extra: c");
    expect(exactSetVerdict("L", ["a", "x"], ["a"], ["x"]).detail).toContain("lists what is hidden: x");
    expect(exactSetVerdict("L", ["b", "a"], ["a", "b"], [], { ordered: true }).ok).toBe(false);
    expect(exactSetVerdict("L", ["b", "a"], ["a", "b"]).ok).toBe(true);
  });
});

describe("the four verdicts", () => {
  it("accept exactly the expected listing, red first: each fails as soon as a hidden entry is back", () => {
    const sections = names(SERVER_SETTINGS_SECTIONS.map((section) => section.titleKey));
    expect(
      serverSettingsVerdict(
        sections.map((title, index) => `${title}${index === 0 ? " 3" : ""}`),
        t,
      ).ok,
    ).toBe(true);
    expect(serverSettingsVerdict([...sections, t("server.settings.hostedSitesTitle")], t).ok).toBe(false);
    expect(serverSettingsVerdict([...sections, t("server.settings.experimentalTitle")], t).ok).toBe(false);

    const rail = names(RAIL_PAGES.map((page) => page.titleKey));
    expect(railVerdict([...rail, "Agents", "More", "Marketplace"], t).ok).toBe(true);
    expect(railVerdict([...rail, t("app.rail.crm")], t).ok).toBe(false);
    expect(railVerdict(rail.slice(1), t).ok).toBe(false);

    const apps = names(CONNECTOR_APPS_SHOWN);
    expect(marketplaceAppsVerdict([...apps, "Notion", "Linear"], t).ok).toBe(true);
    for (const hidden of names(CONNECTOR_APPS_HIDDEN))
      expect(marketplaceAppsVerdict([...apps, hidden], t).ok, hidden).toBe(false);
    expect(marketplaceAppsVerdict([], t).ok).toBe(false);

    const tabs = names(VAULT_TABS);
    expect(
      vaultTabsVerdict(
        tabs.map((tab) => `${tab} 2`),
        t,
      ).ok,
    ).toBe(true);
    expect(vaultTabsVerdict([...tabs, `${t("vault.filter.card")} 1`], t).ok).toBe(false);
    expect(vaultTabsVerdict([], t).ok).toBe(false);
  });

  it("strip a count from a tab name", () => {
    expect(tabName(" Logins 12 ")).toBe("Logins");
    expect(tabName("Contact info")).toBe("Contact info");
  });
});
