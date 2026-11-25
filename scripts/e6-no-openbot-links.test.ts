import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type LinkHit, lineAllowedBy, scanForOpenBotLinks, sourceFilesUnder } from "./e6-openbot-links";

/**
 * No user-reachable OpenBot website, community, social or upstream-repository link in the app (SVC-1, T8). The scan
 * reads the source of `src/` and of every workspace package that the desktop app bundles (ui, contracts, team-client,
 * logging, telemetry, brand, user-errors, whatsapp and every language of the messages), and fails on a hit that is
 * not allowed below.
 *
 * Each exemption names its file and the exact text that is allowed there, with the number of lines it may match, and
 * says why it cannot reach the user or start a request in this build. A line is allowed only when nothing but that
 * text carries an OpenBot link: a second link added to an exempt line fails, like any other link in the same file, and
 * so does an exemption that no longer matches anything.
 */

const ROOT = join(import.meta.dirname, "..");
const SCANNED = [
  "src",
  "packages/brand",
  "packages/contracts/src",
  "packages/i18n/src",
  "packages/logging/src",
  "packages/team-client/src",
  "packages/telemetry/src",
  "packages/ui/src",
  "packages/user-errors",
  "packages/whatsapp/src",
];

interface Exact {
  readonly file: string;
  /**
   * The complete link tokens that this line may carry (see `linkTokens`): a whole host with its sub-domains, or a whole
   * address. A longer host, a new sub-domain, a path or a further link is a different token and fails.
   */
  readonly tokens: readonly string[];
  /** How many lines of the file match; a further one fails. */
  readonly count?: number;
  /** A message of the English catalog: its translations carry the same link, so each of the languages must match too. */
  readonly perLocale?: boolean;
  readonly reason: string;
}

interface Folder {
  /** Everything under this folder. */
  readonly prefix: string;
  readonly reason: string;
}

const CENTRAL = "central-only: not offered while central services are off (CENTRAL_SERVICES_AVAILABLE is false).";

const EXACT: readonly Exact[] = [
  {
    file: "src/main/account-service-access.ts",
    tokens: ["https://api.openbot.run"],
    reason: `The account service address, read only behind CENTRAL_SERVICES_AVAILABLE (false in this build).`,
  },
  {
    file: "src/main/routine-feed-ics.ts",
    tokens: ["@routines.openbot.run"],
    reason: "The domain part of a calendar event UID: an identifier, not a link. Changing it would duplicate events.",
  },
  {
    file: "src/main/host-release-service.ts",
    tokens: ["https://github.com/nightly-labs/openbot/releases/latest/download/"],
    reason: "The Linux host release check, stopped by UPDATES_AVAILABLE = false (T6): it never requests the feed.",
  },
  {
    file: "src/main/request-log.ts",
    tokens: ["/nightly-labs/openbot/main/provider-runtime-blocklist.json"],
    reason:
      "A route label of the dev-only request log. The blocklist has been bundled since T6 and is not fetched; the label only lets a log line be recognised.",
  },
  {
    file: "src/backend/agent/hosted-site-coordinator.ts",
    tokens: ["openbot.site"],
    count: 2,
    reason: `Hosted sites are a ${CENTRAL}`,
  },
  {
    file: "src/backend/agent/hosted-site-events.ts",
    tokens: ["openbot.site"],
    reason: "Reads a stored hosted-site event; the chat link to it is removed while central services are off (tested).",
  },
  {
    file: "src/backend/agent/openbot-tool-router.ts",
    tokens: [
      "https://github.com/nightly-labs/openbot/issues/new/choose",
      "https://github.com/nightly-labs/openbot/discussions",
    ],
    count: 4,
    reason: `The text of the send_feedback and withdraw_feedback tools, which are ${CENTRAL}`,
  },
  {
    file: "src/backend/agent/tool-guidance.ts",
    tokens: [
      "https://github.com/nightly-labs/openbot/security/advisories/new",
      "https://github.com/nightly-labs/openbot/discussions",
    ],
    reason: `Guidance for the send_feedback tool, which is ${CENTRAL}`,
  },
  {
    file: "src/backend/mcp-oauth-provider.ts",
    tokens: ["openbot.run", "openbot.site"],
    reason:
      "The list of hosts that MCP sign-in refuses before any request: a policy that blocks OpenBot's sites, not a link to them.",
  },
  {
    file: "packages/contracts/src/marketplace-links.ts",
    tokens: ["https://openbot.run"],
    reason:
      "Builds and reads links of OpenBot's marketplace. Its Agents and Skills tabs, which copy them, are hidden while central services are off; the app page's Copy link is removed.",
  },
  {
    file: "packages/contracts/src/agent-template-links.ts",
    tokens: ["https://openbot.run"],
    reason: "Share links of published agents: publishing goes through the central marketplace API (rejected).",
  },
  {
    file: "packages/contracts/src/plugin-links.ts",
    tokens: ["https://openbot.run"],
    reason: "Reads a plugin link from a deep link; nothing in the app builds or copies one any more.",
  },
  {
    file: "packages/contracts/src/invite-links.ts",
    tokens: ["https://openbot.run"],
    reason: "Invite links of OpenBot's service: invites are refused while central services are off.",
  },
  {
    file: "packages/contracts/src/invite-links.ts",
    tokens: ["https://api.openbot.run"],
    reason: "The control-plane address of the account service, used only behind central services.",
  },
  {
    file: "packages/contracts/src/ipc-conversation-events.ts",
    tokens: ["openbot.site"],
    count: 2,
    reason: "Validates the host name of a stored hosted-site event; no link is made from it while central is off.",
  },
  {
    file: "packages/contracts/src/feedback.ts",
    tokens: ["https://github.com/nightly-labs/openbot/issues/new?template"],
    reason: `The bug report form of the upstream repository, used only by the feedback tools, which are ${CENTRAL}`,
  },
  {
    file: "packages/contracts/src/feedback.ts",
    tokens: ["nightly-labs/openbot"],
    reason: `The repository that feedback issues were filed in, used only by the feedback tools, which are ${CENTRAL}`,
  },
  {
    file: "packages/contracts/src/hosted-servers.ts",
    tokens: ["https://raw.githubusercontent.com/nightly-labs/openbot/main/scripts/install-server.sh"],
    reason:
      "The install command of a hosted or claimed server needs a server claim from the account service (create_server_install_command is central-only).",
  },
  {
    file: "packages/team-client/src/remote-directory.ts",
    tokens: ["https://openbot.run"],
    reason: "Compares an invite origin with OpenBot's; no invite is accepted while central services are off.",
  },
  {
    file: "packages/team-client/src/remote-directory.ts",
    tokens: ["https://api.openbot.run"],
    reason: "Compares an invite origin with OpenBot's; no invite is accepted while central services are off.",
  },
  {
    file: "packages/team-client/src/ice-diagnostics.ts",
    tokens: ["openbot.run"],
    reason: "Classifies a host name in a connection diagnostic: a name test, not a link.",
  },
  {
    file: "packages/logging/src/identifiers.ts",
    tokens: ["openbot.run"],
    reason: "Classifies a host name for log redaction: a name test, not a link.",
  },
  {
    file: "packages/i18n/src/messages/en/error/update.ts",
    tokens: ["openbot.run/download"],
    perLocale: true,
    reason: "An update verification error: updates are off (UPDATES_AVAILABLE is false), so no update is verified.",
  },
  {
    file: "packages/i18n/src/messages/en/server.ts",
    tokens: ["openbot.site"],
    perLocale: true,
    reason: "The Sites section of server settings is in CENTRAL_ONLY_SECTIONS: hidden while central services are off.",
  },
  {
    file: "packages/i18n/src/messages/en/server.ts",
    tokens: ["github.com/nightly-labs/openbot/releases"],
    perLocale: true,
    reason: "A host self-update message: host updates are off (UPDATES_AVAILABLE is false).",
  },
  {
    file: "packages/i18n/src/messages/en/mobile/server.ts",
    tokens: ["github.com/nightly-labs/openbot/releases"],
    perLocale: true,
    reason: "A host self-update message of the mobile app, which E6 release 1 does not ship.",
  },
  {
    file: "packages/i18n/src/messages/en/onboarding.ts",
    tokens: ["https://openbot.run/join"],
    perLocale: true,
    reason:
      "The placeholder of the invitation step, which is shown only when an invite link is pending (central only).",
  },
  {
    file: "packages/i18n/src/messages/en/sitePage.ts",
    tokens: ["openbot.site", "openbot.site-adres", "openbot.site-Adresse"], // the Dutch and German compounds
    perLocale: true,
    reason: "A line of the abuse report page of the account service's own site, which E6 does not run.",
  },
];

const FOLDERS: readonly Folder[] = [
  {
    prefix: "src/renderer/src/features/updates/whats-new",
    reason:
      "Bundled release notes of OpenBot's history. Nothing shows them in this build (the What's new dialog and help news are not mounted); T12 replaces them with E6's notes.",
  },
  {
    prefix: "src/renderer/src/preview/",
    reason: "Fixtures of the browser preview and its mock services, which the application windows do not load.",
  },
  { prefix: "src/renderer/stories/", reason: "Storybook fixtures: never part of the application." },
];

const LOCALE_CODES = readdirSync(join(ROOT, "packages/i18n/src/messages"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

/**
 * The locales whose catalogs no longer name an OpenBot address (T10, BRAND-1). Each stage adds the locales it renames;
 * when all 15 are listed, the catalog exemptions above are removed.
 */
const CLEAN_LOCALES: readonly string[] = [
  "en",
  "es",
  "fr",
  "it",
  "pt",
  "ru",
  "ja",
  "zh",
  "pl",
  "ar",
  "de",
  "he",
  "ko",
  "nl",
  "tr",
];

/** A message of any language stands for the same message of the English catalog. */
function catalogFile(file: string): string {
  return file.replace(/^packages\/i18n\/src\/messages\/[a-z]{2}\//u, "packages/i18n/src/messages/en/");
}

function matches(entry: Exact, hit: LinkHit): boolean {
  const file = entry.perLocale === true ? catalogFile(hit.file) : hit.file;
  return file === entry.file && lineAllowedBy(hit.text, entry.tokens);
}

function allowed(hit: LinkHit): boolean {
  if (FOLDERS.some((folder) => hit.file.startsWith(folder.prefix))) return true;
  return EXACT.some((entry) => matches(entry, hit));
}

describe("no user-reachable OpenBot link in the application", () => {
  const hits = scanForOpenBotLinks(ROOT, SCANNED);

  it("finds nothing that is not allowed, in a file that has an allowed link too", () => {
    const loose = hits.filter((hit) => !allowed(hit));
    expect(loose.map((hit) => `${hit.file}:${hit.line} [${hit.kinds.join()}]: ${hit.text.slice(0, 120)}`)).toEqual([]);
  });

  it("matches every exemption on exactly the number of lines it names, and none on fewer or more", () => {
    for (const entry of EXACT) {
      // A message is checked in every language on its own: an extra line in one language cannot hide a missing one in another.
      const files =
        entry.perLocale === true
          ? LOCALE_CODES.map((code) => ({ code, file: entry.file.replace("/messages/en/", `/messages/${code}/`) }))
          : [{ code: null, file: entry.file }];
      for (const { code, file } of files) {
        const matched = hits.filter((hit) => hit.file === file && matches(entry, hit));
        // A locale that has been renamed (T10, BRAND-1) has no such address left: it must match nothing.
        // The website-only sitePage keys are excluded from the rename (Q4) in every locale but English.
        const renamed =
          code !== null && CLEAN_LOCALES.includes(code) && (code === "en" || !file.endsWith("/sitePage.ts"));
        const expected = renamed ? 0 : (entry.count ?? 1);
        expect(matched.length, `${file}: ${entry.tokens.join(" ")}`).toBe(expected);
      }
    }
    for (const folder of FOLDERS) {
      expect(
        hits.some((hit) => hit.file.startsWith(folder.prefix)),
        `${folder.prefix} no longer has a hit: remove it from the allowlist`,
      ).toBe(true);
    }
  });

  it("gives a reason for every exemption", () => {
    for (const entry of [...EXACT, ...FOLDERS]) expect(entry.reason.length).toBeGreaterThan(30);
  });

  it("does not exempt a whole file of the windows, menus, help, onboarding or settings", () => {
    const reachable =
      /^(?:src\/renderer\/src\/(?:features\/(?:window|sidebar|onboarding|settings|conversation)|[A-Za-z]+\.tsx)|packages\/ui\/)/u;
    expect(
      [...EXACT.map((entry) => entry.file), ...FOLDERS.map((folder) => folder.prefix)].filter((path) =>
        reachable.test(path),
      ),
    ).toEqual([]);
  });

  it("has none of the features that sent the user to OpenBot's community, repository or website", () => {
    const gone =
      /SidebarCommunityCard|SocialFollow|social-follow|GitHubStar|github-star|noteSocialFollow|createPluginShareUrl|WhatsNewOverlay|HOSTED_SERVER_CONTACT_URL|HERMES_SKILL_COMMAND|RELEASES_URL|openExternal\("(?:discord|github|x|feedback|changelog|report-problem|hosted-server-contact)"\)/u;
    const found = sourceFilesUnder(ROOT, SCANNED).filter(
      (file) =>
        /\.tsx?$/u.test(file) &&
        !file.startsWith("packages/contracts/") &&
        gone.test(readFileSync(join(ROOT, file), "utf8")),
    );
    expect(found).toEqual([]);
  });
});
