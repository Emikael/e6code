import type { AppTextKey } from "@openbot/i18n";

/** The titles of the Settings tabs, in the order of `navItems` (a test in the renderer keeps the two equal). */
export const SETTINGS_TAB_TITLE_KEYS: readonly AppTextKey[] = [
  "settings.tab.general.title",
  "settings.appearance.title",
  "settings.tab.notifications.title",
  "settings.tab.voice.title",
  "settings.tab.keyboard.title",
  "settings.tab.profile.title",
  "settings.tab.mobileConnect.title",
  "settings.appBehavior.title",
  "settings.tab.dynamicIsland.title",
  "settings.tab.agentDock.title",
  "settings.tab.computerUse.title",
  "settings.tab.updates.title",
];

/** What an older build left in the window's localStorage. A build without paid features must ignore all of it. */
export const OLD_PREFERENCES: readonly (readonly [string, string])[] = [
  ["openbot:server-plan-reminders", JSON.stringify({ "e6-old-server": 1_700_000_000_000 })],
  ["openbot:hosted-server-upsell:v1:e6-old-account", JSON.stringify({ dismissedAt: 1_700_000_000_000, level: "plan" })],
  ["openbot:server-upgrade-offered:e6-old-server", "plan"],
  ["openbot.referral-code.v1", JSON.stringify({ code: "E6OLDCODE", savedAt: 1_700_000_000_000 })],
];

/** A page expression that writes the old preferences and answers with the number of keys it wrote. */
export const PLANT_OLD_PREFERENCES = `(() => {
  const entries = ${JSON.stringify(OLD_PREFERENCES)};
  for (const [key, value] of entries) window.localStorage.setItem(key, value);
  return entries.filter(([key]) => window.localStorage.getItem(key) !== null).length;
})()`;

/** The old keys that are still in localStorage, as JSON. */
export const READ_OLD_PREFERENCES = `JSON.stringify(${JSON.stringify(OLD_PREFERENCES.map(([key]) => key))}.filter((key) => window.localStorage.getItem(key) !== null))`;

export interface Surface {
  readonly name: string;
  readonly text: string;
  /** The word "credit" is an offer on this surface; on a provider's own picker it can be that provider's own credits. */
  readonly creditsAreOffers: boolean;
}

export interface SurfaceVerdict {
  readonly ok: boolean;
  readonly detail: string;
}

const ENGLISH_OFFER =
  /\b(billing|pricing|upgrade|upgrades|subscribe|checkout|invoices?|referral|paywall|top[- ]?up|invite friends|buy (?:a|more)|hosted servers?|plans and pricing)\b/iu;
const CREDIT = /\bcredits?\b/iu;
/** Language independent: an amount of money, a payment processor, a checkout address. */
const MONEY = /(?:[$€£¥]|R\$)\s?\d|\d\s?[€£¥]|\bstripe\b|\/checkout\b|\bcheckout\./iu;

/** The offers found in what the user could read on each surface. The English words are only judged on an English UI. */
export function paidTextVerdict(surfaces: readonly Surface[], language: string): SurfaceVerdict {
  const english = /^en(?:$|-)/iu.test(language);
  const hits: string[] = [];
  for (const surface of surfaces) {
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
  const scope = english
    ? "English words and amounts"
    : `amounts and payment words only (the words are English; this UI is "${language}")`;
  return hits.length === 0
    ? { ok: true, detail: `${surfaces.length} surfaces read, no offer found (${scope}).` }
    : { ok: false, detail: `An offer is on screen: ${hits.join("; ")}.` };
}

/** The Add node menu has the 10 nodes of 3 groups and nothing else. */
export function addMenuVerdict(items: readonly string[], groups: number): SurfaceVerdict {
  return items.length === 10 && groups === 3
    ? { ok: true, detail: "The Add node menu offers 10 nodes in 3 groups." }
    : { ok: false, detail: `The Add node menu offers ${items.length} nodes in ${groups} groups: ${items.join(", ")}.` };
}
