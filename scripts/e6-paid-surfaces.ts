import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import type { AppTextKey } from "@openbot/i18n";

export interface SettingsTabSpec {
  readonly id: string;
  readonly titleKey: AppTextKey;
}

/**
 * The Settings tabs that the window lists while central services are off: exactly these ids, in this order, on every
 * platform. `settings-tabs.test.ts` keeps the list equal to `navItems` filtered by `settingsTabShown`.
 */
export const SETTINGS_TABS_CENTRAL_OFF: readonly SettingsTabSpec[] = [
  { id: "general", titleKey: "settings.tab.general.title" },
  { id: "appearance", titleKey: "settings.appearance.title" },
  { id: "notifications", titleKey: "settings.tab.notifications.title" },
  { id: "voice", titleKey: "settings.tab.voice.title" },
  { id: "keyboard", titleKey: "settings.tab.keyboard.title" },
  { id: "profile", titleKey: "settings.tab.profile.title" },
  { id: "app-behavior", titleKey: "settings.appBehavior.title" },
  { id: "dynamic-island", titleKey: "settings.tab.dynamicIsland.title" },
  { id: "agent-dock", titleKey: "settings.tab.agentDock.title" },
  { id: "computer-use", titleKey: "settings.tab.computerUse.title" },
  { id: "updates", titleKey: "settings.tab.updates.title" },
];

export interface StepVerdict {
  readonly ok: boolean;
  readonly detail: string;
}

/** The tabs that the window lists are exactly the expected titles: none missing, none extra, in order. */
export function settingsTabsVerdict(listed: readonly string[], expected: readonly string[]): StepVerdict {
  const missing = expected.filter((title) => !listed.includes(title));
  const extra = listed.filter((title) => !expected.includes(title));
  if (missing.length > 0 || extra.length > 0) {
    return {
      ok: false,
      detail: `Settings lists ${listed.length} tabs, expected ${expected.length}. Missing: ${missing.join(", ") || "none"}. Extra: ${extra.join(", ") || "none"}.`,
    };
  }
  return listed.every((title, index) => title === expected[index])
    ? { ok: true, detail: `Settings lists exactly the ${expected.length} expected tabs.` }
    : { ok: false, detail: `Settings lists the expected tabs in another order: ${listed.join(", ")}.` };
}

export interface TabCapture {
  /** The tab that was pressed. */
  readonly title: string;
  /** The title of the tab that is selected after the press, or null when none or unreadable. */
  readonly selectedTitle: string | null;
  /** The accessible name of the tab panel on screen, or null when none or unreadable. */
  readonly panelName: string | null;
  /** The text of that panel; null when it could not be read. */
  readonly text: string | null;
}

const MIN_PANEL_TEXT = 20;

/** The pressed tab is the selected one, its panel is on screen, and its text was read and is not empty. */
export function settingsPanelVerdict(capture: TabCapture): StepVerdict {
  const problems: string[] = [];
  if (capture.selectedTitle !== capture.title) {
    problems.push(`the selected tab is ${JSON.stringify(capture.selectedTitle)}`);
  }
  if (capture.panelName !== capture.title) problems.push(`the panel on screen is ${JSON.stringify(capture.panelName)}`);
  if (capture.text === null) problems.push("the panel text could not be read");
  else if (capture.text.trim().length < MIN_PANEL_TEXT) problems.push("the panel text is empty");
  return problems.length === 0
    ? { ok: true, detail: `"${capture.title}" opened its own panel.` }
    : { ok: false, detail: `"${capture.title}": ${problems.join("; ")}.` };
}

/** What an older build left in the window's localStorage, with values the old code wrote and read. */
export function oldPreferences(now: number): readonly (readonly [string, string])[] {
  const day = 86_400_000;
  return [
    // ServerPlanReminder: a record of server id to the time the reminder was shown.
    ["openbot:server-plan-reminders", JSON.stringify({ "e6-old-server": now - 2 * day })],
    // hosted-server-upsell: the four fields of its schema.
    [
      "openbot:hosted-server-upsell:v1:e6-old-account",
      JSON.stringify({
        modalCount: 1,
        modalShownAt: now - 3 * day,
        noticeDismissals: 2,
        noticeHiddenUntil: now + 7 * day,
      }),
    ],
    // storage-card: the level at which an upgrade was offered, "low" or "full".
    ["openbot:server-upgrade-offered:e6-old-server", "low"],
    ["openbot:server-upgrade-offered:e6-old-server-full", "full"],
    // referral.ts: an 8-character code and the time it was saved.
    ["openbot.referral-code.v1", JSON.stringify({ code: "abcdefgh", savedAt: now - day })],
    // promotion-code.ts: the old web checkout's code. The web client is another build, so this proves only that the
    // desktop window ignores a key that a browser session of the same origin could have written.
    ["openbot.promotion-code.v1", JSON.stringify({ code: "E6PROMO", savedAt: now - day })],
  ];
}

/** A page expression that writes the entries and answers with the values the keys had before, as JSON. */
export function plantExpression(entries: readonly (readonly [string, string])[]): string {
  return `(() => {
  const previous = {};
  for (const [key, value] of ${JSON.stringify(entries)}) {
    previous[key] = window.localStorage.getItem(key);
    window.localStorage.setItem(key, value);
  }
  return JSON.stringify(previous);
})()`;
}

/** A page expression that answers with the value of each key (null when absent), as JSON. */
export function readExpression(keys: readonly string[]): string {
  return `JSON.stringify(Object.fromEntries(${JSON.stringify(keys)}.map((key) => [key, window.localStorage.getItem(key)])))`;
}

/** A page expression that puts the values back that `plantExpression` answered: absent keys are removed. */
export function restoreExpression(previous: Readonly<Record<string, string | null>>): string {
  return `(() => {
  for (const [key, value] of Object.entries(${JSON.stringify(previous)})) {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  }
  return true;
})()`;
}

/** The answer of `plantExpression` or `readExpression`: an object of strings and nulls, or null when it is not one. */
export function parseKeyValues(text: string): Record<string, string | null> | null {
  try {
    const value = JSON.parse(text);
    if (!isDynamicRecord(value)) return null;
    const entries = Object.entries(value);
    if (!entries.every(([, entry]) => entry === null || typeof entry === "string")) return null;
    return Object.fromEntries(entries.map(([key, entry]) => [key, typeof entry === "string" ? entry : null]));
  } catch {
    return null;
  }
}

/** Each seeded key has exactly the seeded value after the reload; a read that failed is a failure. */
export function oldPreferencesVerdict(
  seeded: readonly (readonly [string, string])[],
  after: Readonly<Record<string, string | null>> | null,
): StepVerdict {
  if (after === null) return { ok: false, detail: "The old preferences could not be read after the reload." };
  const problems = seeded.flatMap(([key, value]) => {
    const found = after[key];
    if (found === undefined || found === null) return [`${key} is gone`];
    return found === value ? [] : [`${key} changed`];
  });
  return problems.length === 0
    ? { ok: true, detail: `All ${seeded.length} seeded keys kept their exact values through the reload.` }
    : { ok: false, detail: `After the reload: ${problems.join("; ")}.` };
}

export interface Surface {
  readonly name: string;
  /** The text that was read; null when the read failed. */
  readonly text: string | null;
  /** The word "credit" is an offer on this surface; on a provider's own picker it can be that provider's own credits. */
  readonly creditsAreOffers: boolean;
}

const ENGLISH_OFFER =
  /\b(billing|pricing|upgrade|upgrades|subscribe|checkout|invoices?|referral|paywall|top[- ]?up|invite friends|buy (?:a|more)|hosted servers?|plans and pricing)\b/iu;
const CREDIT = /\bcredits?\b/iu;
/** Language independent: an amount of money, a payment processor, a checkout address. */
const MONEY = /(?:[$€£¥]|R\$)\s?\d|\d\s?[€£¥]|\bstripe\b|\/checkout\b|\bcheckout\./iu;
const MIN_SURFACE_TEXT = 10;

/** Whether the run is explicitly English: the paid-surface words below are English. */
export function languageVerdict(language: string): StepVerdict {
  return /^en(?:$|-)/iu.test(language)
    ? { ok: true, detail: `The UI language is "${language}": the paid-surface words are judged.` }
    : {
        ok: false,
        detail: `The UI language is "${language}". The required paid-surface run is English: it judges English words; other languages only get the amount and payment-processor checks.`,
      };
}

/** The offers found in what the user could read on each surface; a surface that was not read or is empty fails. */
export function paidTextVerdict(surfaces: readonly Surface[], language: string): StepVerdict {
  const english = languageVerdict(language).ok;
  const hits: string[] = [];
  for (const surface of surfaces) {
    if (surface.text === null || surface.text.trim().length < MIN_SURFACE_TEXT) {
      hits.push(`${surface.name}: the text could not be read or is empty`);
      continue;
    }
    const patterns = [
      MONEY,
      ...(english ? [ENGLISH_OFFER] : []),
      ...(english && surface.creditsAreOffers ? [CREDIT] : []),
    ];
    for (const pattern of patterns) {
      const found = pattern.exec(surface.text);
      if (found) hits.push(`${surface.name}: "${found[0]}"`);
    }
  }
  const scope = english ? "English words and amounts" : "amounts and payment words only";
  return hits.length === 0
    ? { ok: true, detail: `${surfaces.length} surfaces read, no offer found (${scope}).` }
    : { ok: false, detail: `A surface failed: ${hits.join("; ")}.` };
}

/** The Add node menu has the 10 nodes of 3 groups and nothing else. */
export function addMenuVerdict(items: readonly string[], groups: number): StepVerdict {
  return items.length === 10 && groups === 3
    ? { ok: true, detail: "The Add node menu offers 10 nodes in 3 groups." }
    : { ok: false, detail: `The Add node menu offers ${items.length} nodes in ${groups} groups: ${items.join(", ")}.` };
}
