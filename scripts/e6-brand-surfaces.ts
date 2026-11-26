import type { AppTextKey } from "@openbot/i18n";
import { Option, Schema } from "effect";
import type { StepVerdict } from "./e6-paid-surfaces";

/**
 * T10 (BRAND-1, 10f): the live proof that the running app renders the new catalogs, on three steps: the first-run
 * onboarding, the main window with its sidebar, and Settings. That no old name is left anywhere is proved by the static
 * check (`e6-brand-check.ts --final`), which reads every catalog and code string; these steps do not search the page.
 *
 * Each screen has one visible root and a short list of static anchors inside it: elements that hold app copy and
 * nothing a person or an agent wrote. An anchor must be the only match of its selector inside the root, shown (it and
 * every ancestor, and not clipped away as screen-reader-only copy is), with a box inside the window, and its text (or its label) must equal the expected value: the catalog
 * value of the window's language, by key, or the installed app's wordmark. The comparison happens in the page, and only
 * booleans and counts leave it. Nothing else on the page is read.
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
  readonly selector: string;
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
        selector: ".language-wheel-shell .account-login-wordmark",
        expected: { wordmark: "E6 Code 2" },
        carriesName: true,
      },
      {
        id: "language title",
        selector: "h1.language-wheel-title",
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
        selector: ".account-login-shell .account-login-wordmark",
        expected: { wordmark: "E6 Code 2" },
        carriesName: true,
      },
      {
        id: "name-step title",
        selector: "h1#local-profile-title",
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
        selector: "button.sidebar-search-trigger",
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
        selector: "h2.settings-page-heading",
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
        selector: '[data-tab="appearance"] [data-settings-row="settings.interfaceSize.title"] .ui-item-description',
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
    selector: anchor.selector,
    attribute: anchor.attribute ?? null,
    expected: "key" in anchor.expected ? t(anchor.expected.key) : anchor.expected.wordmark,
    carriesName: anchor.carriesName,
  }));
}

/**
 * The expression that runs in the page for one screen. It touches the root, the anchors and their ancestors' styles;
 * it reads the text or label of an anchor and of nothing else, and answers with booleans and counts.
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
    const shown = (element) => {
      for (let node = element; node && node.nodeType === 1; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (node.hasAttribute("hidden") || node.hasAttribute("inert") || node.getAttribute("aria-hidden") === "true") return false;
        if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
        if (style.opacity !== "" && Number(style.opacity) === 0) return false;
        // Copy for screen readers only is clipped away or squeezed into one pixel: it is not shown.
        if (/^inset\\((50|100)%/u.test(style.getPropertyValue("clip-path"))) return false;
        if (/^rect\\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\\)$/u.test(style.getPropertyValue("clip"))) return false;
      }
      const box = element.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight;
    };
    const roots = document.querySelectorAll(spec.root);
    const root = roots.length === 1 ? roots[0] : null;
    const anchors = spec.anchors.map((anchor) => {
      const found = root === null ? [] : root.querySelectorAll(anchor.selector);
      if (found.length !== 1 || clean(anchor.expected) === "") return { id: anchor.id, count: found.length, shown: false, matches: false };
      const element = found[0];
      if (!shown(element)) return { id: anchor.id, count: 1, shown: false, matches: false };
      const value = anchor.attribute === null ? element.textContent : element.getAttribute(anchor.attribute);
      return { id: anchor.id, count: 1, shown: true, matches: clean(value) === clean(anchor.expected) };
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

/** The two controls the Settings step clicks, each named by its catalog key. */
export const SETTINGS_OPENER = { role: "button", nameKey: "app.rail.settings" } as const;
export const APPEARANCE_TAB = { role: "tab", nameKey: "settings.appearance.title" } as const;

/** The part of a Playwright page that a brand click uses. */
export interface BrandRolePage {
  getByRole(
    role: "button" | "tab",
    options: { name: string; exact: true },
  ): { count(): Promise<number>; first(): { click(options: { timeout: number }): Promise<unknown> } };
}

/** A brand step's own failure. Its message is built here, from fixed words, a selector or catalog key and a count. */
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

/** The click path of the brand steps. It reads nothing from the page except how many elements its control matched. */
export async function brandClick(
  page: BrandRolePage,
  control: typeof SETTINGS_OPENER | typeof APPEARANCE_TAB,
  t: Translate,
  timeout: number,
): Promise<void> {
  const matches = page.getByRole(control.role, { name: t(control.nameKey), exact: true });
  await brandPhase(
    `the click on the ${control.role} named by ${control.nameKey}`,
    () => matches.first().click({ timeout }),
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
