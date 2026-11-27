import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { translateFor } from "@openbot/i18n";
import { describe, expect, it } from "vitest";
import {
  APPEARANCE_TAB,
  brandClick,
  brandWaitForGone,
  OPEN_MENU,
  runBrandStep,
  SETTINGS_OPENER,
  SPLASH,
} from "./e6-brand-surfaces";

/**
 * T10 (10f): finding a control must not read what people and agents wrote. A role or text lookup does: Playwright
 * computes the accessible names, or reads the text, of unrelated elements across the page. These tests run the selector
 * engine of the installed Playwright on a synthetic page and record every text and name that it reads.
 */

const english = translateFor("en");
const require = createRequire(import.meta.url);

interface FixtureNode {
  readonly nodeType: number;
}
interface FixtureDocument {
  readonly nodeType: number;
}
interface FixtureWindow {
  eval(source: string): unknown;
  document: FixtureDocument;
  Node: { prototype: object };
  CharacterData: { prototype: object };
  Element: {
    prototype: { getAttribute(name: string): string | null; checkVisibility?: () => boolean };
  };
}
type FixtureDom = new (html: string, options: { runScripts: "outside-only" }) => { window: FixtureWindow };
const { JSDOM }: { JSDOM: FixtureDom } = require("jsdom");

interface ParsedSelector {
  readonly parts: readonly unknown[];
}
interface SelectorEngine {
  parseSelector(selector: string): ParsedSelector;
  querySelectorAll(selector: ParsedSelector, root: FixtureDocument): ArrayLike<FixtureNode>;
}

const isSelectorEngine = (value: unknown): value is SelectorEngine =>
  typeof value === "object" && value !== null && "parseSelector" in value && "querySelectorAll" in value;

/** The script that Playwright puts into a page to resolve selectors, taken from the installed playwright-core. */
function injectedScriptSource(): string {
  const bundle = readFileSync(
    join(dirname(require.resolve("playwright-core/package.json")), "lib/coreBundle.js"),
    "utf8",
  ).split("\n");
  const start = bundle.findIndex((line) => line.includes('generated/injectedScriptSource.ts"() {'));
  const literal = bundle
    .slice(start, start + 6)
    .map((line) => /^\s+source\d* = ('.*');$/u.exec(line)?.[1])
    .find((found) => found !== undefined);
  if (start < 0 || literal === undefined)
    throw new Error("The installed playwright-core no longer holds its injected script where this test looks for it.");
  return new Function(`return ${literal};`)();
}

const SOURCE = injectedScriptSource();

/** What a person and an agent wrote, with the same icon outside the rail. */
const USER_CONTENT = `<div class="agent-row" role="button" aria-label="Settings — OpenBot Fan Club" title="Settings — OpenBot Fan Club"><svg class="lucide lucide-settings"></svg><span>Settings — OpenBot Fan Club</span></div>
  <button><span>OpenBot Fan Club thread</span></button>
  <div data-message-id="1"><p>Settings</p><p>${english("app.loading")}</p><p>OpenBot Fan Club</p></div>`;
const CHROME = `<nav class="window-rail"><button class="window-rail-button" aria-label="Settings"><svg class="lucide lucide-settings"></svg></button></nav>
  <div class="settings-page-nav"><button role="tab" class="settings-modal-nav-item" data-key="appearance">Appearance</button></div>`;

/** A page whose lookups run through Playwright's selector engine, with every read of a text or a name recorded. */
function enginePage(html: string) {
  const { window } = new JSDOM(`<body>${html}</body>`, { runScripts: "outside-only" });
  window.Element.prototype.checkVisibility = () => true;
  const options = {
    isUnderTest: false,
    sdkLanguage: "javascript",
    testIdAttributeName: "data-testid",
    stableRafCount: 1,
    browserName: "chromium",
    customEngines: [],
  };
  const engine = window.eval(
    `(() => { const module = {}; ${SOURCE}; return new (module.exports.InjectedScript())(globalThis, ${JSON.stringify(options)}); })()`,
  );
  if (!isSelectorEngine(engine)) throw new Error("The injected script did not build a selector engine.");
  const reads: string[] = [];
  for (const [prototype, properties] of [
    [window.Node.prototype, ["textContent", "nodeValue", "innerText"]],
    [window.CharacterData.prototype, ["data"]],
  ] as const)
    for (const property of properties) {
      const original = Object.getOwnPropertyDescriptor(prototype, property);
      if (!original?.get) continue;
      const get = original.get;
      Object.defineProperty(prototype, property, {
        configurable: true,
        ...(original.set ? { set: original.set } : {}),
        get() {
          reads.push(property);
          return get.call(this);
        },
      });
    }
  const getAttribute = window.Element.prototype.getAttribute;
  window.Element.prototype.getAttribute = function spy(this: object, name: string) {
    if (["aria-label", "title", "alt", "placeholder", "value"].includes(name)) reads.push(name);
    return getAttribute.call(this, name);
  };
  const clicked: string[] = [];
  const locator = (selector: string) => {
    const found = () => engine.querySelectorAll(engine.parseSelector(selector), window.document).length;
    return {
      count: async () => found(),
      first: () => ({
        click: async () => {
          if (found() === 0) throw new Error("no element to click");
          clicked.push(selector);
        },
        waitFor: async () => {
          if (found() > 0) throw new Error("the element is still there");
        },
      }),
    };
  };
  const page = {
    locator,
    getByRole: (role: string, query: { name: string }) =>
      locator(`internal:role=${role}[name=${JSON.stringify(query.name)}s]`),
    getByText: (text: string) => locator(`internal:text=${JSON.stringify(text)}s`),
  };
  return { page, reads, clicked, locator };
}

const attempt = (run: () => Promise<void>) =>
  runBrandStep("brand-settings", async () => {
    await run();
    return { ok: true, detail: "done" };
  });

describe("finding the brand steps' controls reads no text and no name", () => {
  it("sees the reads of a role and a text lookup on this page (the control for the cases below)", async () => {
    for (const lookUp of [
      (page: ReturnType<typeof enginePage>["page"]) => page.getByRole("button", { name: "Settings" }),
      (page: ReturnType<typeof enginePage>["page"]) => page.getByText("Settings"),
    ]) {
      const { page, reads } = enginePage(`${USER_CONTENT}${CHROME}`);
      await lookUp(page).count();
      expect(reads.length).toBeGreaterThan(0);
    }
  });

  it("opens Settings and the Appearance tab without reading the agent row or the message", async () => {
    const { page, reads, clicked } = enginePage(`${USER_CONTENT}${CHROME}`);
    await brandClick(page, SETTINGS_OPENER, 1);
    await brandClick(page, APPEARANCE_TAB, 1);
    expect(clicked).toEqual([SETTINGS_OPENER, APPEARANCE_TAB]);
    // One each: the agent row's gear icon, outside the rail, is not matched.
    expect(await page.locator(SETTINGS_OPENER).count()).toBe(1);
    expect(await page.locator(APPEARANCE_TAB).count()).toBe(1);
    expect(reads).toEqual([]);
  });

  it("reads nothing when the opener is not there, and says which selector matched nothing", async () => {
    const { page, reads, clicked } = enginePage(USER_CONTENT);
    expect(await attempt(() => brandClick(page, SETTINGS_OPENER, 1))).toEqual({
      ok: false,
      detail: `brand-settings could not run: the click on ${SETTINGS_OPENER} failed (it matched 0 elements).`,
    });
    expect(clicked).toEqual([]);
    expect(reads).toEqual([]);
  });

  it("waits for the splash and the menu by their elements, with the splash's words in a message", async () => {
    const gone = enginePage(`${USER_CONTENT}${CHROME}`);
    await brandWaitForGone(gone.page, SPLASH, 1);
    await brandWaitForGone(gone.page, OPEN_MENU, 1);
    expect(gone.reads).toEqual([]);

    const there = enginePage(`${USER_CONTENT}<main class="app-loading"><span>${english("app.loading")}</span></main>`);
    expect(await attempt(() => brandWaitForGone(there.page, SPLASH, 1))).toEqual({
      ok: false,
      detail: "brand-settings could not run: the wait for main.app-loading to leave failed (it matched 1 element).",
    });
    expect(there.reads).toEqual([]);
  });

  it("uses no role or text lookup in the brand module, the brand steps or the splash wait", () => {
    const source = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8");
    const lookups = /\.getBy[A-Za-z]+\(/gu;
    expect(source("e6-brand-surfaces.ts").match(lookups) ?? []).toEqual([]);
    const e2e = source("e6-no-upstream-e2e.ts");
    const block = (from: string, to: string) => {
      const start = e2e.indexOf(from);
      const end = e2e.indexOf(to, start);
      expect(start, from).toBeGreaterThan(-1);
      expect(end, to).toBeGreaterThan(start);
      return e2e.slice(start, end);
    };
    for (const part of [
      block('runBrandStep("brand-sidebar"', 'step("brand-settings"'),
      block("async function readBrandScreen(", "async function clickLabel("),
    ])
      expect(part.match(lookups) ?? []).toEqual([]);
  });
});
