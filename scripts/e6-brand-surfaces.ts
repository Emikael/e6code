import type { AppTextKey } from "@openbot/i18n";
import { appTranslation } from "../packages/i18n/src/app-catalogs";
import type { StepVerdict } from "./e6-paid-surfaces";

/**
 * T10 (BRAND-1, 10f): what the window shows of the product name on three screens: the first-run onboarding, the main
 * window with its sidebar and rail, and Settings. Each screen is read in the page and only counts and key names leave
 * it, never text: the number of elements read, the number that show an old form of the name (the same forms as the
 * brand check), and which of the catalog's name-bearing keys are on screen. A screen passes when something was read, no
 * old form is shown, and at least one of its expected name keys is shown, in whatever language the window is in.
 */

export type Translate = (key: AppTextKey) => string;
export type BrandScreenId = "onboarding" | "sidebar" | "settings";

export interface BrandScreen {
  readonly id: BrandScreenId;
  /** Catalog keys whose text carries the name; at least one must be on screen. */
  readonly expectedKeys: readonly AppTextKey[];
}

/**
 * The expected keys of each screen, pinned from live runs (English fresh profile). Every key holds "E6 Code" in all 15
 * locales and has no placeholder, so the exact text can be looked up on the page in any language.
 */
export const BRAND_SCREENS: Readonly<Record<BrandScreenId, BrandScreen>> = {
  // The logo's and the window's name ("E6 Code 2"), found on the language, name and workspace screens of a fresh profile.
  onboarding: { id: "onboarding", expectedKeys: ["menu.trayTooltip"] },
  // The main window: the name in the search field's label, and the window's name.
  sidebar: { id: "sidebar", expectedKeys: ["conversation.globalSearch.title", "menu.trayTooltip"] },
  // Settings, General tab: the tab's description and the interface size description.
  settings: {
    id: "settings",
    expectedKeys: ["settings.tab.general.description", "settings.interfaceSize.description"],
  },
};

const NAME = "E6 Code";
const PLACEHOLDER = /\{\w+\}/u;

/** The catalog keys whose English text holds the name and no placeholder (a text that can be matched exactly). */
export function nameBearingKeys(t: Translate): AppTextKey[] {
  const english = appTranslation("en") ?? {};
  const keys: AppTextKey[] = [];
  for (const key of Object.keys(english)) {
    if (!isAppTextKey(key)) continue;
    const text = t(key);
    if (text.includes(NAME) && !PLACEHOLDER.test(text)) keys.push(key);
  }
  return keys;
}

function isAppTextKey(key: string): key is AppTextKey {
  return Object.hasOwn(appTranslation("en") ?? {}, key);
}

/** The same forms as `e6-brand-check.ts`, as a regular expression source for the page (after NFKC). */
const SEP = String.raw`[\s_\p{Pd}­​-‍⁠]`;
export const OLD_NAME_SOURCE = [
  "[Oo][Pp][Ee][Nn][Bb][Oo][Tt]",
  `[Oo][Pp][Ee][Nn]${SEP}+[Bb][Oo][Tt](?!\\p{L})`,
  `Open${SEP}+Bot`,
  `OPEN${SEP}+BOT`,
].join("|");

/**
 * Elements that hold what a person wrote or what an agent said, never app copy: they are not read. A message, a
 * composer, an agent's name and a conversation title can all hold any word.
 */
export const USER_CONTENT_SELECTOR = [
  "[data-message-id]",
  "[contenteditable]",
  "textarea",
  "input",
  ".markdown",
  ".agent-name",
  "[data-user-content]",
].join(", ");

/** The expression that runs in the page for one screen: counts and key names only. */
export function pageCaptureSource(pairs: readonly (readonly [AppTextKey | string, string])[]): string {
  return `(() => {
    const pairs = ${JSON.stringify(pairs)};
    const old = new RegExp(${JSON.stringify(OLD_NAME_SOURCE)}, "iu");
    const skip = ${JSON.stringify(USER_CONTENT_SELECTOR)};
    const clean = (text) => text.replace(/\\s+/gu, " ").trim();
    const shown = new Set();
    let readElements = 0;
    let oldNameElements = 0;
    const take = (value) => {
      if (typeof value !== "string") return;
      const text = clean(value);
      if (text === "") return;
      shown.add(text);
      if (old.test(text.normalize("NFKC"))) oldNameElements += 1;
    };
    take(document.title);
    for (const element of document.body.querySelectorAll("*")) {
      if (element.closest(skip)) continue;
      readElements += 1;
      for (const node of element.childNodes) if (node.nodeType === 3) take(node.textContent);
      for (const name of ["aria-label", "title", "alt", "placeholder"]) take(element.getAttribute(name));
    }
    const foundKeys = pairs.filter(([, text]) => shown.has(clean(text))).map(([key]) => key);
    return { readElements, oldNameElements, foundKeys };
  })()`;
}

export interface BrandCapture {
  readonly readElements: number;
  readonly oldNameElements: number;
  readonly foundKeys: readonly string[];
}

export function brandScreenVerdict(id: BrandScreenId, capture: BrandCapture | null): StepVerdict {
  const screen = BRAND_SCREENS[id];
  if (capture === null) return { ok: false, detail: `The ${id} screen could not be read.` };
  if (capture.readElements === 0) return { ok: false, detail: `The ${id} screen was empty: nothing was read.` };
  if (capture.oldNameElements > 0)
    return {
      ok: false,
      detail: `The ${id} screen shows an old form of the name in ${capture.oldNameElements} elements (of ${capture.readElements} read).`,
    };
  const expected = screen.expectedKeys.filter((key) => capture.foundKeys.includes(key));
  if (expected.length === 0)
    return {
      ok: false,
      detail: `The ${id} screen shows none of its expected name keys: ${screen.expectedKeys.join(", ")} (read ${capture.readElements} elements; name keys found: ${capture.foundKeys.join(", ") || "none"}).`,
    };
  return {
    ok: true,
    detail: `The ${id} screen shows ${expected.join(", ")}, and no old form of the name (read ${capture.readElements} elements).`,
  };
}

/** Several reads of one screen (its steps) as one: the sums, and every key found; one unreadable read makes it unreadable. */
export function mergeCaptures(captures: readonly (BrandCapture | null)[]): BrandCapture | null {
  if (captures.length === 0 || captures.some((capture) => capture === null)) return null;
  const read = captures.flatMap((capture) => (capture === null ? [] : [capture]));
  return {
    readElements: read.reduce((sum, capture) => sum + capture.readElements, 0),
    oldNameElements: read.reduce((sum, capture) => sum + capture.oldNameElements, 0),
    foundKeys: [...new Set(read.flatMap((capture) => capture.foundKeys))],
  };
}
