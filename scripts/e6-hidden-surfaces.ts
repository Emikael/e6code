import type { AppTextKey } from "@openbot/i18n";
import type { StepVerdict } from "./e6-paid-surfaces";

/**
 * T14 (HIDE-1): the surfaces that a hidden feature takes away, as the window shows them. Each verdict compares what
 * the window listed with this file's own literals (not with the policy table), fails on an empty or unreadable
 * capture, and names what is missing or extra. The checks only read, so they run on any profile.
 */

/** Translates a key in the language of the window, which the steps read from the page. */
export type Translate = (key: AppTextKey) => string;

export interface SurfaceSpec {
  readonly id: string;
  readonly titleKey: AppTextKey;
}

/**
 * The sections of the Server Settings modal of the local server while central services are off and the hidden
 * features are hidden: the modal opened from the footer's server menu lists exactly these, in this order. Sites and
 * Experimental (the CRM switch) are gone; the sections of members, roles, audit and desktop are T7's. Updates is not
 * listed either: `ServerSettingsOverlay` gives it only to a remote server (`remoteUpdateServer`), never to the local
 * one this scenario opens; that is unrelated to HIDE-1.
 */
export const SERVER_SETTINGS_SECTIONS: readonly SurfaceSpec[] = [
  { id: "general", titleKey: "server.settings.generalTitle" },
  { id: "providers", titleKey: "server.settings.providersTitle" },
  { id: "personality", titleKey: "server.settings.personalityTitle" },
  { id: "agents", titleKey: "server.settings.agentDefaultsTitle" },
  { id: "memory", titleKey: "server.settings.memoryTitle" },
  { id: "vault", titleKey: "server.settings.vaultTitle" },
  { id: "browser-profiles", titleKey: "browser.profiles.title" },
  { id: "routines", titleKey: "server.settings.routinesTitle" },
  { id: "storage", titleKey: "server.settings.storageTitle" },
  { id: "import", titleKey: "server.settings.importTitle" },
  { id: "transfer", titleKey: "server.settings.transferTitle" },
];

export const HIDDEN_SECTION_TITLE_KEYS: readonly AppTextKey[] = [
  "server.settings.hostedSitesTitle",
  "server.settings.experimentalTitle",
];

/** The pages of the rail and its More menu (the rail's own Agents, Marketplace and Settings buttons are not pages). */
export const RAIL_PAGES: readonly SurfaceSpec[] = [
  { id: "workflows", titleKey: "app.rail.workflows" },
  { id: "tasks", titleKey: "app.rail.tasks" },
  { id: "schedule", titleKey: "app.rail.schedule" },
  { id: "usage", titleKey: "app.rail.usage" },
  { id: "library", titleKey: "app.rail.library" },
  { id: "providers", titleKey: "app.rail.providers" },
];
export const HIDDEN_RAIL_PAGE_KEYS: readonly AppTextKey[] = ["app.rail.crm"];

/** The connector apps of the Marketplace Apps list: GitHub and the four chat apps are gone, the others stay. */
export const CONNECTOR_APPS_SHOWN: readonly AppTextKey[] = [
  "connector.onePassword.title",
  "connector.bitwarden.title",
  "connector.protonPass.title",
];
export const CONNECTOR_APPS_HIDDEN: readonly AppTextKey[] = [
  "connector.github.title",
  "connector.slack.title",
  "connector.discord.title",
  "connector.telegram.title",
  "connector.whatsapp.title",
];

/** The item types of the Vault panel of the local server: no Cards tab. */
export const VAULT_TABS: readonly AppTextKey[] = [
  "vault.filter.all",
  "vault.filter.login",
  "vault.filter.contact",
  "vault.filter.apiKey",
];
export const HIDDEN_VAULT_TAB_KEYS: readonly AppTextKey[] = ["vault.filter.card"];

/** A tab's text without the count that follows its name ("Logins 3"). */
export function tabName(text: string): string {
  return text.trim().replace(/\s+\d+$/u, "");
}

function fail(detail: string): StepVerdict {
  return { ok: false, detail };
}

/** Exactly the expected names, none missing, none extra, none of the forbidden ones, and not an empty capture. */
export function exactSetVerdict(
  label: string,
  listed: readonly string[],
  expected: readonly string[],
  forbidden: readonly string[] = [],
  options: { ordered?: boolean } = {},
): StepVerdict {
  if (listed.length === 0) return fail(`${label}: nothing was read, so nothing can be checked.`);
  const present = forbidden.filter((name) => listed.includes(name));
  if (present.length > 0) return fail(`${label} lists what is hidden: ${present.join(", ")}.`);
  const missing = expected.filter((name) => !listed.includes(name));
  const extra = listed.filter((name) => !expected.includes(name));
  if (missing.length > 0 || extra.length > 0)
    return fail(
      `${label} lists ${listed.length}, expected ${expected.length}. Missing: ${missing.join(", ") || "none"}. Extra: ${extra.join(", ") || "none"}.`,
    );
  if (options.ordered === true && !listed.every((name, index) => name === expected[index]))
    return fail(`${label} lists the expected names in another order: ${listed.join(", ")}.`);
  return { ok: true, detail: `${label} lists exactly the ${expected.length} expected: ${listed.join(", ")}.` };
}

export function serverSettingsVerdict(listed: readonly string[], t: Translate): StepVerdict {
  return exactSetVerdict(
    "Server Settings",
    listed.map(tabName),
    SERVER_SETTINGS_SECTIONS.map((section) => t(section.titleKey)),
    HIDDEN_SECTION_TITLE_KEYS.map(t),
    { ordered: true },
  );
}

/** `names` are the rail's buttons and the More menu's items together; only the page names are compared. */
export function railVerdict(names: readonly string[], t: Translate): StepVerdict {
  const pages = [...RAIL_PAGES.map((page) => t(page.titleKey)), ...HIDDEN_RAIL_PAGE_KEYS.map(t)];
  const listed = [...new Set(names.map((name) => name.trim()).filter((name) => pages.includes(name)))];
  return exactSetVerdict(
    "The rail and the More menu",
    listed,
    RAIL_PAGES.map((page) => t(page.titleKey)),
    HIDDEN_RAIL_PAGE_KEYS.map(t),
  );
}

/** `names` are the app rows of the Apps list; only the eight connector apps are compared (the plugin list is long). */
export function marketplaceAppsVerdict(names: readonly string[], t: Translate): StepVerdict {
  const connectors = [...CONNECTOR_APPS_SHOWN, ...CONNECTOR_APPS_HIDDEN].map(t);
  if (names.length === 0) return fail("The Marketplace Apps list: nothing was read, so nothing can be checked.");
  const listed = [...new Set(names.map((name) => name.trim()).filter((name) => connectors.includes(name)))];
  return exactSetVerdict(
    "The Marketplace Apps list",
    listed,
    CONNECTOR_APPS_SHOWN.map(t),
    CONNECTOR_APPS_HIDDEN.map(t),
  );
}

export function vaultTabsVerdict(listed: readonly string[], t: Translate): StepVerdict {
  return exactSetVerdict("The Vault panel", listed.map(tabName), VAULT_TABS.map(t), HIDDEN_VAULT_TAB_KEYS.map(t), {
    ordered: true,
  });
}

/**
 * The only elements of the Vault that the copy check reads: the intro under "Saved items" and the static empty-state
 * copy, each with its own `data-vault-copy` marker. Both hold app text from the message catalog. Never read: the item
 * rows (labels, usernames, notes) and the no-match row, which shows the user's own search; neither has a marker, and
 * the shared row class is not selected.
 */
export const VAULT_COPY_SELECTORS = {
  intro: '[data-tab="vault"] [data-vault-copy="intro"]',
  empty: '[data-tab="vault"] [data-vault-copy="empty"]',
} as const;

/** What the step read of the Vault: the text of the intro and of the empty-state rows, and two counts. */
export interface VaultCopyRead {
  /** The text of each intro element (one is expected). */
  readonly intro: readonly string[];
  /** The text of each empty-state row. */
  readonly empty: readonly string[];
  /** The count on the All tab; null when it could not be read. */
  readonly allCount: number | null;
  /** How many times the card-free Server Settings line is on the page. */
  readonly headerNew: number;
  /** How many times the old line, which names cards, is on the page. */
  readonly headerOld: number;
}

const CARD_WORDING = /\bcards?\b/iu;

/**
 * While cards are hidden, the Vault's intro, its empty state and the Server Settings line must not name them. The
 * run is in English (`paid-language` fails otherwise). The expected texts are required exactly, so a panel that shows
 * nothing cannot pass. A diagnostic names the element and the word class only, never the text that was read.
 */
export function vaultCopyVerdict(read: VaultCopyRead, t: Translate): StepVerdict {
  const problems: string[] = [];
  const cardFree = [t("vault.items.descriptionNoCards"), t("vault.items.scopedDescriptionNoCards")];
  const old = [t("vault.items.description"), t("vault.items.scopedDescription")];
  const intro = read.intro.map((text) => text.trim());
  if (intro.length === 0) problems.push("the intro element was not found");
  else if (intro.length > 1) problems.push(`${intro.length} intro elements were found, expected one`);
  else if (old.includes(intro[0] ?? "")) problems.push("the intro is the old text, which names cards");
  else if (!cardFree.includes(intro[0] ?? "")) problems.push("the intro is not the expected card-free text");
  if (intro.some((text) => CARD_WORDING.test(text))) problems.push("the intro contains the word class card");
  const empty = read.empty.map((text) => text.trim());
  if (read.allCount === null) problems.push("the count of the All tab could not be read");
  else if (read.allCount === 0 && empty.length === 0) problems.push("no empty-state row was found for an empty Vault");
  if (read.allCount === 0 && empty.some((text) => text !== t("vault.emptyNoCards")))
    problems.push("an empty-state row is not the expected card-free text");
  if (empty.includes(t("vault.empty"))) problems.push("an empty-state row is the old text, which names cards");
  if (empty.some((text) => CARD_WORDING.test(text))) problems.push("an empty-state row contains the word class card");
  if (read.headerNew < 1) problems.push("the card-free Server Settings line is not shown");
  if (read.headerOld > 0) problems.push("the old Server Settings line, which names cards, is shown");
  if (problems.length > 0) return fail(`The Vault text still names cards or is missing: ${problems.join("; ")}.`);
  return {
    ok: true,
    detail: "The Vault intro, its empty state and the Server Settings line say nothing about cards.",
  };
}
