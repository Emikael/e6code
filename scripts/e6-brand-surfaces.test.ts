import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { translateFor } from "@openbot/i18n";
import { describe, expect, it } from "vitest";
import { TRANSLATED_LOCALES } from "../packages/i18n/src/locale";
import {
  APPEARANCE_TAB,
  BRAND_SCREEN_IDS,
  type BrandScreenId,
  type BrandStepId,
  brandClick,
  brandPhase,
  brandProbeSource,
  brandScreenshot,
  brandStepVerdict,
  decodeScreenRead,
  expectedAnchors,
  runBrandStep,
  SETTINGS_OPENER,
} from "./e6-brand-surfaces";

/**
 * T10 (10f): the live brand steps check a short list of static anchors inside a visible screen root. They prove that the
 * running app renders the new catalogs; the static check (`e6-brand-check.ts --final`) proves that nothing is left.
 * The pages here are synthetic, with the app's real classes and ids; the last block keeps those in step with the source.
 */

interface FixtureElement {
  getBoundingClientRect(): { width: number; height: number; top: number; left: number; right: number; bottom: number };
  getAttribute(name: string): string | null;
}
interface FixtureWindow {
  eval(source: string): unknown;
  document: { body: { textContent: string | null }; querySelectorAll(selector: string): ArrayLike<FixtureElement> };
  Element: { prototype: FixtureElement };
  Node: { prototype: object };
}
type FixtureDom = new (html: string, options: { runScripts: "outside-only" }) => { window: FixtureWindow };
const { JSDOM }: { JSDOM: FixtureDom } = createRequire(import.meta.url)("jsdom");

/** A page with a layout: jsdom has none, so an element is 100 by 20 unless it says `data-box="none"`. */
function page(html: string): FixtureWindow {
  const { window } = new JSDOM(html, { runScripts: "outside-only" });
  window.Element.prototype.getBoundingClientRect = function box(this: FixtureElement) {
    const box = this.getAttribute("data-box");
    const [width, height] = box === "none" ? [0, 0] : box === "pixel" ? [1, 1] : [100, 20];
    return { width, height, top: 10, left: 10, right: 10 + width, bottom: 10 + height };
  };
  return window;
}

const english = translateFor("en");

function read(window: FixtureWindow, screen: BrandScreenId, t = english) {
  return decodeScreenRead(window.eval(brandProbeSource(screen, t)));
}

const languageScreen = (t = english) => `<title>E6 Code 2</title><body><main class="account-login-screen">
  <div class="language-wheel-shell"><header class="account-login-brand-lockup"><span class="account-login-wordmark">E6 Code 2</span></header>
  <h1 class="language-wheel-title">${t("account.language.title")}</h1></div></main></body>`;
const nameScreen = (
  t = english,
) => `<title>E6 Code 2</title><body><main class="account-login-screen"><div class="account-login-shell">
  <header class="account-login-brand-lockup"><span class="account-login-wordmark">E6 Code 2</span></header>
  <section class="account-login"><h1 id="local-profile-title">${t("onboarding.profile.title")}</h1></section></div></main></body>`;
const sidebarScreen = (t = english, extra = "") => `<title>E6 Code 2</title><body><aside id="agent-sidebar">
  <button class="sidebar-search-trigger" aria-label="${t("conversation.globalSearch.title")}">Search</button>${extra}</aside></body>`;
/** The Settings page: the shell's description line, and the panel of the selected tab. */
const settingsPage = (heading: string, panel: string) => `<title>E6 Code 2</title><body>
  <section class="settings-modal settings-modal-page"><h2 class="settings-page-heading">${heading}</h2>${panel}</section></body>`;
const generalScreen = (t = english) =>
  settingsPage(t("settings.tab.general.title"), '<div class="settings-modal-tab-panel" data-tab="general"></div>');
const appearanceScreen = (t = english) =>
  settingsPage(
    t("settings.appearance.title"),
    `<div class="settings-modal-tab-panel" data-tab="appearance"><div data-settings-row="settings.interfaceSize.title"><span class="ui-item-description">${t("settings.interfaceSize.description")}</span></div></div>`,
  );

const verdict = (step: BrandStepId, reads: Parameters<typeof brandStepVerdict>[1]) => brandStepVerdict(step, reads);

function onboardingReads(t = english) {
  return [
    { screen: "language" as const, read: read(page(languageScreen(t)), "language", t) },
    { screen: "name" as const, read: read(page(nameScreen(t)), "name", t) },
  ];
}
const sidebarReads = (html: string, t = english) => [
  { screen: "sidebar" as const, read: read(page(html), "sidebar", t) },
];
function settingsReads(t = english, general = generalScreen(t), appearance = appearanceScreen(t)) {
  return [
    { screen: "settings-general" as const, read: read(page(general), "settings-general", t) },
    { screen: "settings-appearance" as const, read: read(page(appearance), "settings-appearance", t) },
  ];
}

describe("the three steps on pages that render the catalogs", () => {
  it("passes each step, in every one of the 15 locales", () => {
    for (const locale of TRANSLATED_LOCALES) {
      const t = translateFor(locale);
      expect(verdict("brand-onboarding", onboardingReads(t)), `${locale} onboarding`).toMatchObject({ ok: true });
      expect(verdict("brand-sidebar", sidebarReads(sidebarScreen(t), t)), `${locale} sidebar`).toMatchObject({
        ok: true,
      });
      expect(verdict("brand-settings", settingsReads(t)), `${locale} settings`).toMatchObject({ ok: true });
    }
  });

  it("expects the installed app's name, E6 Code 2, as the wordmark on both onboarding screens (D1)", () => {
    const wordmarks = (["language", "name"] as const).map(
      (screen) => expectedAnchors(screen, english).find((anchor) => anchor.id.endsWith("wordmark"))?.expected,
    );
    expect(wordmarks).toEqual(["E6 Code 2", "E6 Code 2"]);
    const old = languageScreen().replace(">E6 Code 2</span>", ">E6 Code</span>");
    expect(
      verdict("brand-onboarding", [
        { screen: "language", read: read(page(old), "language") },
        { screen: "name", read: read(page(nameScreen()), "name") },
      ]).ok,
    ).toBe(false);
  });

  it("has a name anchor on every step whose expected text holds E6 Code in all 15 locales", () => {
    const steps: readonly (readonly BrandScreenId[])[] = [
      ["language", "name"],
      ["sidebar"],
      ["settings-general", "settings-appearance"],
    ];
    for (const locale of TRANSLATED_LOCALES)
      for (const screens of steps) {
        const names = screens
          .flatMap((screen) => expectedAnchors(screen, translateFor(locale)))
          .filter((anchor) => anchor.carriesName);
        expect(names.length, `${locale} ${screens.join("+")}`).toBeGreaterThan(0);
        for (const anchor of names) expect(anchor.expected, `${locale} ${anchor.id}`).toContain("E6 Code");
      }
  });
});

describe("the false passes that Reviewer found", () => {
  const shell = '<title>E6 Code 2</title><body><div id="root"></div></body>';

  it("fails a blank shell that only has the window title", () => {
    expect(verdict("brand-sidebar", sidebarReads(shell)).ok).toBe(false);
    expect(verdict("brand-settings", settingsReads(english, shell, shell)).ok).toBe(false);
    expect(
      verdict("brand-onboarding", [
        { screen: "language", read: read(page(shell), "language") },
        { screen: "name", read: read(page(shell), "name") },
      ]).ok,
    ).toBe(false);
  });

  it("fails an anchor that is hidden: by style, attribute, an ancestor, an empty box or opacity", () => {
    const title = english("settings.interfaceSize.description");
    for (const hidden of [
      `<span class="ui-item-description" style="display:none">${title}</span>`,
      `<span class="ui-item-description" style="visibility:hidden">${title}</span>`,
      `<span class="ui-item-description" style="opacity:0">${title}</span>`,
      `<span class="ui-item-description" hidden>${title}</span>`,
      `<span class="ui-item-description" aria-hidden="true">${title}</span>`,
      `<span class="ui-item-description" data-box="none">${title}</span>`,
      `<div style="display:none"><span class="ui-item-description">${title}</span></div>`,
      `<div inert><span class="ui-item-description">${title}</span></div>`,
    ]) {
      const html = appearanceScreen().replace(`<span class="ui-item-description">${title}</span>`, hidden);
      expect(html, hidden).toContain(hidden);
      const result = verdict("brand-settings", settingsReads(english, generalScreen(), html));
      expect(result.ok, hidden).toBe(false);
      expect(result.detail, hidden).toContain("interface-size");
    }
  });

  it("fails an empty member of a merged step, a member that could not be read, and a missing member", () => {
    const [language, name] = onboardingReads();
    if (!language || !name) throw new Error("fixture");
    expect(verdict("brand-onboarding", [language, name]).ok).toBe(true);
    expect(verdict("brand-onboarding", [language, { screen: "name", read: read(page(shell), "name") }]).ok).toBe(false);
    expect(verdict("brand-onboarding", [language, { screen: "name", read: null }]).ok).toBe(false);
    expect(
      verdict("brand-onboarding", [
        language,
        { screen: "name", read: { rootCount: 1, rootVisible: true, anchors: [], windowTitle: null } },
      ]).ok,
    ).toBe(false);
    expect(verdict("brand-onboarding", [language]).ok).toBe(false);
    expect(verdict("brand-onboarding", [language, language]).ok).toBe(false);
    expect(verdict("brand-onboarding", []).ok).toBe(false);
    expect(verdict("brand-sidebar", [language]).ok).toBe(false);
  });

  it("fails copy that is only for screen readers: a 1 px box, or clipped away", () => {
    const title = english("settings.interfaceSize.description");
    for (const hidden of [
      `<span class="ui-item-description" data-box="pixel">${title}</span>`,
      `<span class="ui-item-description" style="clip-path:inset(50%)">${title}</span>`,
      `<div style="clip-path: inset(100%)"><span class="ui-item-description">${title}</span></div>`,
      `<span class="ui-item-description" style="position:absolute;clip:rect(0px, 0px, 0px, 0px)">${title}</span>`,
    ]) {
      const html = appearanceScreen().replace(`<span class="ui-item-description">${title}</span>`, hidden);
      expect(html, hidden).toContain(hidden);
      expect(verdict("brand-settings", settingsReads(english, generalScreen(), html)).ok, hidden).toBe(false);
    }
  });

  it("does not use the page's description line, which the app clips for screen readers only", () => {
    const css = readFileSync(
      join(import.meta.dirname, "../packages/ui/src/features/settings/settings-modal.css"),
      "utf8",
    );
    expect(css).toMatch(/\.settings-page-description \{[^}]*clip-path: inset\(50%\)/u);
    for (const screen of BRAND_SCREEN_IDS)
      for (const anchor of expectedAnchors(screen, english))
        expect(anchor.selector).not.toContain("settings-page-description");
  });

  it("fails Settings when the interface-size row is on any tab but Appearance, where the app renders it", () => {
    expect(verdict("brand-settings", settingsReads(english, generalScreen(), generalScreen())).ok).toBe(false);
    const elsewhere = appearanceScreen().replace('data-tab="appearance"', 'data-tab="general"');
    expect(verdict("brand-settings", settingsReads(english, generalScreen(), elsewhere)).ok).toBe(false);
  });

  it("fails a missing root, even with every anchor on the page, and a second or hidden root", () => {
    const noRoot = sidebarScreen().replace('<aside id="agent-sidebar">', "<div>").replace("</aside>", "</div>");
    expect(verdict("brand-sidebar", sidebarReads(noRoot)).detail).toContain("screen root");
    expect(verdict("brand-sidebar", sidebarReads(noRoot)).ok).toBe(false);
    const twice = sidebarScreen().replace("</body>", '<aside id="agent-sidebar"></aside></body>');
    expect(verdict("brand-sidebar", sidebarReads(twice)).ok).toBe(false);
    const hidden = sidebarScreen().replace(
      '<aside id="agent-sidebar">',
      '<aside id="agent-sidebar" style="display:none">',
    );
    expect(verdict("brand-sidebar", sidebarReads(hidden)).ok).toBe(false);
  });

  it("fails a missing anchor, an anchor that appears twice, and an anchor outside the root", () => {
    const label = english("conversation.globalSearch.title");
    const gone = sidebarScreen().replace('class="sidebar-search-trigger"', 'class="other"');
    expect(verdict("brand-sidebar", sidebarReads(gone)).ok).toBe(false);
    const twice = sidebarScreen(english, `<button class="sidebar-search-trigger" aria-label="${label}"></button>`);
    expect(verdict("brand-sidebar", sidebarReads(twice)).ok).toBe(false);
    const outside = `<title>E6 Code 2</title><body><aside id="agent-sidebar"></aside><button class="sidebar-search-trigger" aria-label="${label}"></button></body>`;
    expect(verdict("brand-sidebar", sidebarReads(outside)).ok).toBe(false);
  });

  it("fails a value that is not the catalog's: the old name, the name split into spans, another locale, another title", () => {
    const description = english("settings.interfaceSize.description");
    for (const shown of [
      description.replace("E6 Code", "OpenBot"),
      description.replace("E6 Code", "<span>Open</span><span>Bot</span>"),
      translateFor("de")("settings.interfaceSize.description"),
      `${description} OpenBot`,
      "",
    ]) {
      const html = appearanceScreen().replace(`>${description}<`, `>${shown}<`);
      expect(html, shown).not.toBe(appearanceScreen());
      expect(verdict("brand-settings", settingsReads(english, generalScreen(), html)).ok, shown).toBe(false);
    }
    const oldTitle = sidebarScreen().replace("<title>E6 Code 2</title>", "<title>OpenBot</title>");
    expect(verdict("brand-sidebar", sidebarReads(oldTitle)).ok).toBe(false);
  });

  it('accepts a lowercase "open bottle" anywhere: no text outside the anchors is judged', () => {
    expect(verdict("brand-sidebar", sidebarReads(sidebarScreen(english, "<p>open bottle, OpenBot</p>"))).ok).toBe(true);
  });
});

describe("what the probe reads", () => {
  it("reads no agent row, message, input or thread title: only the anchors' own text and label", () => {
    const rows = `<div class="agent-row" aria-label="OpenBot Fan Club" title="OpenBot Fan Club">OpenBot Fan Club</div>
      <div class="sidebar-thread-row"><span class="sidebar-thread-title" title="OpenBot Fan Club thread">OpenBot Fan Club thread</span></div>
      <div data-message-id="1">OpenBot Fan Club message</div><input value="OpenBot Fan Club" placeholder="OpenBot Fan Club"><textarea>OpenBot Fan Club</textarea>`;
    const window = page(sidebarScreen(english, rows));
    const touched = new Set<unknown>();
    for (const property of ["textContent", "innerText", "nodeValue"]) {
      const original = Object.getOwnPropertyDescriptor(window.Node.prototype, property);
      if (!original?.get) continue;
      const get = original.get;
      Object.defineProperty(window.Node.prototype, property, {
        configurable: true,
        get() {
          touched.add(this);
          return get.call(this);
        },
      });
    }
    const getAttribute = window.Element.prototype.getAttribute;
    window.Element.prototype.getAttribute = function spy(this: FixtureElement, name: string) {
      if (["aria-label", "title", "placeholder", "value", "alt"].includes(name)) touched.add(this);
      return getAttribute.call(this, name);
    };
    const result = window.eval(brandProbeSource("sidebar", english));
    const anchors = Array.from(window.document.querySelectorAll("#agent-sidebar .sidebar-search-trigger"));
    expect(anchors).toHaveLength(1);
    expect(touched.size).toBeGreaterThan(0);
    // Compared as booleans: printing a jsdom node in a failed assertion throws inside jsdom itself.
    expect([...touched].map((element) => anchors.some((anchor) => anchor === element))).toEqual(
      [...touched].map(() => true),
    );
    expect(JSON.stringify(result)).not.toContain("Fan Club");
    expect(verdict("brand-sidebar", [{ screen: "sidebar", read: decodeScreenRead(result) }]).ok).toBe(true);
  });

  it("returns booleans and counts only, so no page text can reach the report", () => {
    const result = page(appearanceScreen()).eval(brandProbeSource("settings-appearance", english));
    expect(JSON.stringify(result)).not.toContain("E6 Code");
    for (const screen of BRAND_SCREEN_IDS) {
      expect(brandProbeSource(screen, english)).not.toContain('querySelectorAll("*")');
      expect(brandProbeSource(screen, english)).not.toContain("document.body");
    }
  });

  it("treats an answer of the wrong shape as unreadable", () => {
    for (const value of [null, undefined, "text", {}, { rootCount: "1" }, []])
      expect(decodeScreenRead(value), JSON.stringify(value)).toBeNull();
  });
});

describe("screenshots", () => {
  it("are taken only on a profile that the run created", async () => {
    const taken: string[] = [];
    const take = async (name: string) => {
      taken.push(name);
      return `/screens/${name}.png`;
    };
    expect(await brandScreenshot(false, "brand-sidebar", take)).toMatch(/skipped/iu);
    expect(taken).toEqual([]);
    expect(await brandScreenshot(true, "brand-sidebar", take)).toContain("/screens/brand-sidebar.png");
    expect(taken).toEqual(["brand-sidebar"]);
  });
});

describe("the selectors are the app's own", () => {
  const source = (file: string) => readFileSync(join(import.meta.dirname, "..", file), "utf8");

  it("finds each root, anchor class, id and wordmark in the component that renders it", () => {
    const wheel = source("packages/ui/src/features/account/LanguageWheel.tsx");
    for (const part of [
      "account-login-screen",
      "language-wheel-shell",
      "account-login-wordmark",
      "language-wheel-title",
    ])
      expect(wheel).toContain(part);
    expect(wheel).toContain('const PRODUCT_NAME = "E6 Code 2";');
    expect(wheel).toContain('t("account.language.title")');
    const name = source("packages/ui/src/features/account/LocalProfileStep.tsx");
    for (const part of ['id="local-profile-title"', "account-login-shell", "account-login-wordmark"])
      expect(name).toContain(part);
    expect(name).toContain('const PRODUCT_NAME = "E6 Code 2";');
    expect(name).toContain('t("onboarding.profile.title")');
    expect(source("packages/ui/src/features/sidebar/SidebarFrame.tsx")).toContain('id="agent-sidebar"');
    const search = source("packages/ui/src/features/sidebar/SidebarSearch.tsx");
    expect(search).toContain("sidebar-search-trigger");
    expect(search).toContain('aria-label={t("conversation.globalSearch.title")}');
    expect(source("src/renderer/index.html")).toContain("<title>E6 Code 2</title>");
    const shell = source("packages/ui/src/features/settings/SettingsDialogShell.tsx");
    for (const part of ["settings-modal settings-modal-page", 'class="settings-page-heading"'])
      expect(shell).toContain(part);
    const general = source("src/renderer/src/features/settings/SettingsGeneralTab.tsx");
    // The interface-size row belongs to the Appearance part of this component, so the step opens that tab to read it.
    expect(general.indexOf('data-settings-row="settings.interfaceSize.title"')).toBeGreaterThan(
      general.indexOf("function AppearanceRows("),
    );
    expect(source("src/renderer/src/features/settings/SettingsModal.tsx")).toContain(
      '<Tabs.Content value="appearance" class="settings-modal-tab-panel" data-tab="appearance">',
    );
    expect(general).toContain('<ItemDescription>{i18n.t("settings.interfaceSize.description")}</ItemDescription>');
    expect(source("packages/ui/src/item.tsx")).toContain("ui-item-description");
    expect(source("src/renderer/src/features/settings/settings-tabs.ts")).toContain(
      'titleKey: "settings.tab.general.title"',
    );
  });

  it("is wired into the e2e: the three steps use these reads, and every brand screenshot goes through the gate", () => {
    const e2e = source("scripts/e6-no-upstream-e2e.ts");
    for (const step of ["brand-onboarding", "brand-sidebar", "brand-settings"])
      expect(e2e).toContain(`brandStepVerdict("${step}"`);
    expect(e2e).not.toContain("pageCaptureSource");
    expect(e2e).toContain("brandScreenshot(context.freshProfile");
    expect(e2e).toContain('readBrandScreen(page, "settings-appearance"');
  });
});

describe("brand step failures hold no page text (privacy)", () => {
  const e2e = () => readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
  const fanClub = '<body><div class="agent-row" aria-label="OpenBot Fan Club">OpenBot Fan Club</div></body>';

  /** A reused profile's page on which no control can be clicked, with the error text that browser automation gives. */
  function unclickable(window: FixtureWindow, asked: unknown[] = []) {
    return {
      getByRole(role: string, options: { name: string; exact: true }) {
        asked.push([role, options]);
        const matches = () => window.document.querySelectorAll(`button[aria-label="${options.name}"]`);
        return {
          count: async () => matches().length,
          first: () => ({
            click: async () => {
              throw new Error(
                `locator.click: Timeout exceeded. Call log: resolved to ${window.document.body.textContent}`,
              );
            },
          }),
        };
      },
    };
  }

  it("fails the Settings opener with the step, the control's catalog key and a count, and no page text", async () => {
    const asked: unknown[] = [];
    const window = page(fanClub);
    const result = await runBrandStep("brand-settings", async () => {
      await brandClick(unclickable(window, asked), SETTINGS_OPENER, english, 1);
      return { ok: true, detail: "not reached" };
    });
    expect(result).toEqual({
      ok: false,
      detail:
        "brand-settings could not run: the click on the button named by app.rail.settings failed (it matched 0 elements).",
    });
    expect(asked).toEqual([["button", { name: english("app.rail.settings"), exact: true }]]);
  });

  it("counts what the opener matched, and says so when even the count fails", async () => {
    const window = page(
      fanClub.replace("</body>", `<button aria-label="${english("app.rail.settings")}"></button></body>`),
    );
    const opener = unclickable(window);
    const run = (source: Parameters<typeof brandClick>[0]) =>
      runBrandStep("brand-settings", async () => {
        await brandClick(source, SETTINGS_OPENER, english, 1);
        return { ok: true, detail: "not reached" };
      });
    expect((await run(opener)).detail).toContain("(it matched 1 element)");
    const noCount = {
      getByRole: (role: "button" | "tab", options: { name: string; exact: true }) => ({
        ...opener.getByRole(role, options),
        count: async (): Promise<number> => {
          throw new Error("OpenBot Fan Club");
        },
      }),
    };
    expect((await run(noCount)).detail).toBe(
      "brand-settings could not run: the click on the button named by app.rail.settings failed (it matched an unknown number of elements).",
    );
  });

  it("names the Appearance tab by its key when that click fails", async () => {
    const result = await runBrandStep("brand-settings", async () => {
      await brandClick(unclickable(page(fanClub)), APPEARANCE_TAB, english, 1);
      return { ok: true, detail: "not reached" };
    });
    expect(result.detail).toBe(
      "brand-settings could not run: the click on the tab named by settings.appearance.title failed (it matched 0 elements).",
    );
  });

  it("names a failed wait by its fixed target and count, never by the error", async () => {
    const leak = async (): Promise<never> => {
      throw new Error('locator.waitFor: resolved to <div role="menu">OpenBot Fan Club</div>');
    };
    const result = await runBrandStep("brand-sidebar", async () => {
      await brandPhase('the wait for [role="menu"] to leave', leak, async () => 1);
      return { ok: true, detail: "not reached" };
    });
    expect(result).toEqual({
      ok: false,
      detail: 'brand-sidebar could not run: the wait for [role="menu"] to leave failed (it matched 1 element).',
    });
    const uncounted = await runBrandStep("brand-sidebar", async () => {
      await brandPhase("the screen to settle", leak);
      return { ok: true, detail: "not reached" };
    });
    expect(uncounted.detail).toBe("brand-sidebar could not run: the screen to settle failed.");
  });

  it("keeps the text of any other error out of the report, and passes a verdict through", async () => {
    const result = await runBrandStep("brand-sidebar", async () => {
      throw new Error("OpenBot Fan Club");
    });
    expect(result).toEqual({
      ok: false,
      detail: "brand-sidebar could not run: an unexpected error, whose text is not reported.",
    });
    expect(await runBrandStep("brand-sidebar", async () => ({ ok: true, detail: "Shown." }))).toEqual({
      ok: true,
      detail: "Shown.",
    });
  });

  it("never puts an error's own text in a brand step, nor opens a brand screen with the shared helper", () => {
    const source = e2e();
    // A browser automation error quotes the elements it resolved, and the shared click helper reads the page body.
    expect(source.match(/step\(\s*"brand-[a-z]+",[^;]*errorText[^;]*;/gu) ?? []).toEqual([]);
    const start = source.indexOf('runBrandStep("brand-sidebar"');
    const end = source.indexOf('step("brand-settings"');
    expect(start, "the sidebar step runs inside runBrandStep").toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(source.indexOf('runBrandStep("brand-settings"'));
    const brandBlock = source.slice(start, end);
    expect(brandBlock.match(/clickByName|clickLabel|openRailPage|errorText|SCREEN_PROBE|\.click\(/gu) ?? []).toEqual(
      [],
    );
    expect(brandBlock).toContain("brandClick(page, SETTINGS_OPENER");
    expect(brandBlock).toContain("brandClick(page, APPEARANCE_TAB");
  });
});
