import type { AppTextKey } from "@openbot/i18n";
import { Option, Schema } from "effect";
import type { StepVerdict } from "./e6-paid-surfaces";

/**
 * T10 (BRAND-1, 10f): the live proof that the running app renders the new catalogs, on three steps: the first-run
 * onboarding, the main window with its sidebar, and Settings. That no old name is left anywhere is proved by the static
 * check (`e6-brand-check.ts --final`), which reads every catalog and code string; these steps do not search the page.
 *
 * Each screen has one visible root and a short list of static anchors inside it: elements that hold app copy and
 * nothing a person or an agent wrote. An anchor must be the only match of its selector inside the root (an anchor that
 * the app renders in two variants has each of them once, and shows exactly one), shown (it and every ancestor, and not
 * clipped away as screen-reader-only copy is), with a box inside the window. The text a person sees in it, without its
 * hidden parts (or its label), must equal the expected value: the catalog value of the window's language, by key, or the
 * installed app's wordmark. The comparison happens in the page, and only booleans and counts leave it. Nothing else on
 * the page is read.
 */

export type Translate = (key: AppTextKey) => string;
export const BRAND_SCREEN_IDS = ["language", "name", "sidebar", "settings-general", "settings-appearance"] as const;
export type BrandScreenId = (typeof BRAND_SCREEN_IDS)[number];
export type BrandStepId = "brand-onboarding" | "brand-sidebar" | "brand-settings";

const STEP_SCREENS: Readonly<Record<BrandStepId, readonly BrandScreenId[]>> = {
  "brand-onboarding": ["language", "name"],
  "brand-sidebar": ["sidebar"],
  "brand-settings": ["settings-general", "settings-appearance"],
};

interface Anchor {
  /** What a failure names: the anchor, never what the page shows. */
  readonly id: string;
  /** One selector, or one for each variant that the app renders of this anchor: exactly one of them is shown. */
  readonly selectors: readonly string[];
  /** The attribute that holds the copy; without it, the element's text. */
  readonly attribute?: "aria-label";
  /** The expected copy: a catalog key, resolved in the window's language, or a fixed wordmark. */
  readonly expected: { readonly key: AppTextKey } | { readonly wordmark: "E6 Code 2" };
  /** Whether this anchor shows the product's name; every step has one that does. */
  readonly carriesName: boolean;
}

interface Screen {
  /** The one element that must be there and shown; every anchor is looked up inside it. */
  readonly root: string;
  readonly anchors: readonly Anchor[];
  /** The window's title: the main window shows the app's own name nowhere inside the page. */
  readonly windowTitle?: "E6 Code 2";
}

export const BRAND_SCREENS: Readonly<Record<BrandScreenId, Screen>> = {
  // LanguageWheel.tsx
  language: {
    root: "main.account-login-screen",
    anchors: [
      {
        id: "language wordmark",
        selectors: [".language-wheel-shell .account-login-wordmark"],
        expected: { wordmark: "E6 Code 2" },
        carriesName: true,
      },
      {
        id: "language title",
        selectors: ["h1.language-wheel-title"],
        expected: { key: "account.language.title" },
        carriesName: false,
      },
    ],
  },
  // LocalProfileStep.tsx
  name: {
    root: "main.account-login-screen",
    anchors: [
      {
        id: "name-step wordmark",
        selectors: [".account-login-shell .account-login-wordmark"],
        expected: { wordmark: "E6 Code 2" },
        carriesName: true,
      },
      {
        id: "name-step title",
        selectors: ["h1#local-profile-title"],
        expected: { key: "onboarding.profile.title" },
        carriesName: false,
      },
    ],
  },
  // SidebarFrame.tsx and SidebarSearch.tsx; the title comes from index.html
  sidebar: {
    root: "aside#agent-sidebar",
    anchors: [
      {
        id: "search label",
        // The full search field, or the button of the compact sidebar; the other one is marked aria-hidden.
        selectors: ["button.sidebar-search-trigger", "button.sidebar-compact-search"],
        attribute: "aria-label",
        expected: { key: "conversation.globalSearch.title" },
        carriesName: true,
      },
    ],
    windowTitle: "E6 Code 2",
  },
  // SettingsDialogShell.tsx: the General tab, which Settings opens on. The app clips the tab's description line for
  // screen readers only, so the visible copy that is checked here is the page heading.
  "settings-general": {
    root: "section.settings-modal.settings-modal-page",
    anchors: [
      {
        id: "General heading",
        selectors: ["h2.settings-page-heading"],
        expected: { key: "settings.tab.general.title" },
        carriesName: false,
      },
    ],
  },
  // SettingsGeneralTab.tsx, AppearanceRows: the interface-size row is on the Appearance tab
  "settings-appearance": {
    root: "section.settings-modal.settings-modal-page",
    anchors: [
      {
        id: "interface-size description",
        selectors: ['[data-tab="appearance"] [data-settings-row="settings.interfaceSize.title"] .ui-item-description'],
        expected: { key: "settings.interfaceSize.description" },
        carriesName: true,
      },
    ],
  },
};

/** The anchors of a screen with the copy each must show in the window's language. */
export function expectedAnchors(screen: BrandScreenId, t: Translate) {
  return BRAND_SCREENS[screen].anchors.map((anchor) => ({
    id: anchor.id,
    selectors: anchor.selectors,
    attribute: anchor.attribute ?? null,
    expected: "key" in anchor.expected ? t(anchor.expected.key) : anchor.expected.wordmark,
    carriesName: anchor.carriesName,
  }));
}

/**
 * The expression that runs in the page for one screen. It touches the root, the anchors, what is inside them and their
 * ancestors' styles; it reads the text or label of the shown anchor and of nothing else, and answers with booleans and
 * counts. The text is gathered node by node, leaving out hidden parts: `textContent` counts them, and `innerText`
 * applies the page's text transforms.
 */
export function brandProbeSource(screen: BrandScreenId, t: Translate): string {
  const spec = {
    root: BRAND_SCREENS[screen].root,
    windowTitle: BRAND_SCREENS[screen].windowTitle ?? null,
    anchors: expectedAnchors(screen, t),
  };
  return `(() => {
    const spec = ${JSON.stringify(spec)};
    const clean = (text) => String(text ?? "").replace(/\\s+/gu, " ").trim();
    const concealed = (element) => {
      const style = getComputedStyle(element);
      if (element.hasAttribute("hidden") || element.hasAttribute("inert") || element.getAttribute("aria-hidden") === "true") return true;
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return true;
      if (style.opacity !== "" && Number(style.opacity) === 0) return true;
      // Copy for screen readers only is clipped away or squeezed into one pixel: it is not shown.
      if (/^inset\\((50|100)%/u.test(style.getPropertyValue("clip-path"))) return true;
      return /^rect\\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\\)$/u.test(style.getPropertyValue("clip"));
    };
    const boxed = (element) => {
      const box = element.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight;
    };
    const shown = (element) => {
      for (let node = element; node && node.nodeType === 1; node = node.parentElement) if (concealed(node)) return false;
      return boxed(element);
    };
    // The copy a person sees in a shown anchor. An element with "display: contents" has no box of its own.
    const seenText = (element) =>
      Array.from(element.childNodes, (node) => {
        if (node.nodeType === 3) return node.nodeValue;
        if (node.nodeType !== 1 || concealed(node)) return "";
        return getComputedStyle(node).display === "contents" || boxed(node) ? seenText(node) : "";
      }).join("");
    const roots = document.querySelectorAll(spec.root);
    const root = roots.length === 1 ? roots[0] : null;
    const anchors = spec.anchors.map((anchor) => {
      const answer = (count, visible, matches) => ({ id: anchor.id, count, shown: visible, matches });
      const variants = anchor.selectors.map((selector) => (root === null ? [] : Array.from(root.querySelectorAll(selector))));
      // The app renders each variant once.
      const wrong = variants.find((found) => found.length !== 1);
      if (wrong !== undefined) return answer(wrong.length, false, false);
      const visible = variants.map((found) => found[0]).filter(shown);
      if (visible.length > 1) return answer(visible.length, false, false);
      const element = visible[0];
      if (element === undefined || clean(anchor.expected) === "") return answer(1, false, false);
      const value = anchor.attribute === null ? seenText(element) : element.getAttribute(anchor.attribute);
      return answer(1, true, clean(value) === clean(anchor.expected));
    });
    return {
      rootCount: roots.length,
      rootVisible: root !== null && shown(root),
      anchors,
      windowTitle: spec.windowTitle === null ? null : document.title === spec.windowTitle,
    };
  })()`;
}

const ScreenReadSchema = Schema.Struct({
  rootCount: Schema.Number,
  rootVisible: Schema.Boolean,
  anchors: Schema.Array(
    Schema.Struct({ id: Schema.String, count: Schema.Number, shown: Schema.Boolean, matches: Schema.Boolean }),
  ),
  windowTitle: Schema.NullOr(Schema.Boolean),
});
export type ScreenRead = typeof ScreenReadSchema.Type;

const decodeRead = Schema.decodeUnknownOption(ScreenReadSchema);

/** What the page answered, or `null` when it is not a screen read. */
export function decodeScreenRead(value: unknown): ScreenRead | null {
  return Option.getOrNull(decodeRead(value));
}

export interface StepRead {
  readonly screen: BrandScreenId;
  readonly read: ScreenRead | null;
}

const wanted = (expected: Anchor["expected"]): string =>
  "key" in expected ? `the catalog value of ${expected.key}` : `the wordmark "${expected.wordmark}"`;

/** What is wrong with one screen; nothing when its root, every anchor and (where it has one) the title are right. */
function screenFailures({ screen, read }: StepRead): string[] {
  if (read === null) return [`the ${screen} screen could not be read`];
  if (read.rootCount !== 1) return [`the ${screen} screen root was found ${read.rootCount} times, not once`];
  if (!read.rootVisible) return [`the ${screen} screen root is not visible`];
  const failures: string[] = [];
  for (const anchor of BRAND_SCREENS[screen].anchors) {
    const answer = read.anchors.find((candidate) => candidate.id === anchor.id);
    if (answer === undefined || answer.count !== 1)
      failures.push(`the ${anchor.id} was found ${answer?.count ?? 0} times in its root, not once`);
    else if (!answer.shown) failures.push(`the ${anchor.id} is hidden or has no box in the window`);
    else if (!answer.matches) failures.push(`the ${anchor.id} does not show ${wanted(anchor.expected)}`);
  }
  const title = BRAND_SCREENS[screen].windowTitle;
  if (title !== undefined && read.windowTitle !== true) failures.push(`the window title is not "${title}"`);
  return failures;
}

/** A step passes when each of its screens was read once and is right; no read, a missing one or an empty one fails. */
export function brandStepVerdict(step: BrandStepId, reads: readonly StepRead[]): StepVerdict {
  const expected = STEP_SCREENS[step];
  const failures: string[] = [];
  for (const screen of expected) {
    const count = reads.filter((read) => read.screen === screen).length;
    if (count !== 1) failures.push(`the ${screen} screen was read ${count} times, not once`);
  }
  for (const read of reads) {
    if (expected.includes(read.screen)) failures.push(...screenFailures(read));
    else failures.push(`the ${read.screen} screen does not belong to this step`);
  }
  if (failures.length > 0) return { ok: false, detail: `${failures.join("; ")}.` };
  const anchors = expected.flatMap((screen) => BRAND_SCREENS[screen].anchors.map((anchor) => anchor.id));
  return { ok: true, detail: `Shown with the expected text: ${anchors.join(", ")}.` };
}

/**
 * What the brand steps look for outside their screens, all of it fixed markup of the app. A selector is matched on
 * markup alone. A role or text lookup is not used: to match one, Playwright reads the names or the text of elements
 * across the page, agent rows and messages among them.
 */
/** PageRail.tsx: the rail's button with the gear icon, whose label may also carry a notice. */
export const SETTINGS_OPENER = "nav.window-rail button.window-rail-button:has(> svg.lucide-settings)";
/** SettingsModal.tsx: the tab list marks each tab with its value. */
export const APPEARANCE_TAB = '.settings-page-nav button.settings-modal-nav-item[data-key="appearance"]';
/** AppLoadingScreen.tsx, the startup splash. */
export const SPLASH = "main.app-loading";
export const OPEN_MENU = '[role="menu"]';

/** The part of a Playwright page that the brand steps use to click and to wait. */
export interface BrandCssPage {
  locator(selector: string): {
    count(): Promise<number>;
    first(): {
      click(options: { timeout: number }): Promise<unknown>;
      waitFor(options: { state: "detached"; timeout: number }): Promise<unknown>;
    };
  };
}

/** A brand step's own failure. Its message is built here, from fixed words, a selector and a count. */
class BrandStepFailure extends Error {}

/**
 * Runs one named part of a brand step. What it throws is dropped, because a browser automation error quotes the elements
 * it resolved, and on a reused profile those hold what a person or an agent wrote.
 */
export async function brandPhase<T>(target: string, run: () => Promise<T>, count?: () => Promise<number>): Promise<T> {
  try {
    return await run();
  } catch {
    if (count === undefined) throw new BrandStepFailure(`${target} failed`);
    const found = await count().catch(() => null);
    const matched = found === null ? "an unknown number of elements" : `${found} element${found === 1 ? "" : "s"}`;
    throw new BrandStepFailure(`${target} failed (it matched ${matched})`);
  }
}

/** The click path of the brand steps. It reads nothing from the page except how many elements its selector matched. */
export async function brandClick(
  page: BrandCssPage,
  selector: typeof SETTINGS_OPENER | typeof APPEARANCE_TAB,
  timeout: number,
): Promise<void> {
  const matches = page.locator(selector);
  await brandPhase(
    `the click on ${selector}`,
    () => matches.first().click({ timeout }),
    () => matches.count(),
  );
}

/** Waits until nothing matches the selector. */
export async function brandWaitForGone(
  page: BrandCssPage,
  selector: typeof SPLASH | typeof OPEN_MENU,
  timeout: number,
): Promise<void> {
  const matches = page.locator(selector);
  await brandPhase(
    `the wait for ${selector} to leave`,
    () => matches.first().waitFor({ state: "detached", timeout }),
    () => matches.count(),
  );
}

/** Runs a brand step. Whatever goes wrong inside it, the detail holds the step's name and fixed diagnostics only. */
export async function runBrandStep(step: BrandStepId, body: () => Promise<StepVerdict>): Promise<StepVerdict> {
  try {
    return await body();
  } catch (error) {
    const reason =
      error instanceof BrandStepFailure ? error.message : "an unexpected error, whose text is not reported";
    return { ok: false, detail: `${step} could not run: ${reason}.` };
  }
}

/**
 * A whole-window screenshot holds whatever the profile holds, so one is taken only on a profile that this run created
 * (`--fresh-profile`, or the release gate's own profile). Answers with what to write in the step's detail.
 */
export async function brandScreenshot(
  freshProfile: boolean,
  name: string,
  take: (name: string) => Promise<string>,
): Promise<string> {
  if (!freshProfile) return "Screenshot skipped: this run did not create the profile.";
  return `Screenshot: ${await take(name)}.`;
}
