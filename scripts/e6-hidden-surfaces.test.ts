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
  const emptyText = t("vault.emptyNoCards");
  const header = t("server.settings.vaultDescriptionNoCards");
  const read = (panelText: string, over: Partial<Parameters<typeof vaultCopyVerdict>[0]> = {}) => ({
    panelText,
    allCount: 0,
    headerNew: 1,
    headerOld: 0,
    ...over,
  });
  const good = `Saved items ${intro} New item All 0 Logins 0 Contact info 0 API keys 0 ${emptyText}`;

  it("accepts the card-free intro, empty state and Server Settings line", () => {
    expect(vaultCopyVerdict(read(good), t).ok).toBe(true);
  });

  it("accepts the card-free intro of an agent-scoped Vault, which the real server shows", () => {
    const scoped = t("vault.items.scopedDescriptionNoCards");
    expect(vaultCopyVerdict(read(good.replace(intro, scoped)), t).ok).toBe(true);
    expect(vaultCopyVerdict(read(good.replace(intro, t("vault.items.scopedDescription"))), t).ok).toBe(false);
  });

  it("fails when neither card-free intro is shown", () => {
    expect(vaultCopyVerdict(read(good.replace(intro, "Some other text.")), t).ok).toBe(false);
  });

  it("fails on an empty capture", () => {
    expect(vaultCopyVerdict(read(""), t).ok).toBe(false);
  });

  it("fails when the old intro, the old empty state or any card wording is back, each named", () => {
    const oldIntro = t("vault.items.description");
    const oldEmpty = t("vault.empty");
    expect(vaultCopyVerdict(read(good.replace(intro, oldIntro)), t).detail).toContain("card");
    expect(vaultCopyVerdict(read(good.replace(emptyText, oldEmpty)), t).ok).toBe(false);
    expect(vaultCopyVerdict(read(`${good} Add a card`), t).detail).toMatch(/card/iu);
    expect(vaultCopyVerdict(read(good, { headerOld: 1 }), t).ok).toBe(false);
    expect(vaultCopyVerdict(read(good, { headerNew: 0 }), t).ok).toBe(false);
    expect(header).not.toMatch(/\bcards?\b/iu);
  });

  it("requires the card-free empty state only when the Vault holds nothing", () => {
    expect(vaultCopyVerdict(read(good.replace(emptyText, ""), { allCount: 3 }), t).ok).toBe(true);
    expect(vaultCopyVerdict(read(good.replace(emptyText, ""), { allCount: 0 }), t).ok).toBe(false);
    expect(vaultCopyVerdict(read(good.replace(emptyText, ""), { allCount: null }), t).ok).toBe(false);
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
