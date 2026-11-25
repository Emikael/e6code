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

/** The connector apps of the Marketplace Apps list: the four chat apps are gone, the others stay. */
export const CONNECTOR_APPS_SHOWN: readonly AppTextKey[] = [
  "connector.github.title",
  "connector.onePassword.title",
  "connector.bitwarden.title",
  "connector.protonPass.title",
];
export const CONNECTOR_APPS_HIDDEN: readonly AppTextKey[] = [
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
