import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * No user-reachable OpenBot website, community or social link in the app (SVC-1, T8). The scan reads every source
 * file of `src/` and `packages/ui/src` and fails on a hit that is not in the allowlist below. Every allowlist entry
 * says why a hit there cannot reach the user or cannot start a request in this build, and an entry that no longer
 * matches anything fails too, so the list cannot go stale.
 */

const ROOT = join(import.meta.dirname, "..");
const SCANNED = ["src", "packages/ui/src"];
const EXTENSIONS = /\.(?:ts|tsx|json|css|md|html)$/u;
const SKIPPED_NAMES = /\.(?:test|stories)\.tsx?$/u;

const OPENBOT_SITE = /\bopenbot\.(?:run|site)\b/iu;
const OPENBOT_COMMUNITY =
  /discord\.openbot|x\.com\/(?:OpenBot_|norbertbodziony)|twitter\.com\/OpenBot|github\.com\/nightly-labs|facebook\.com\/profile\.php\?id=61595425259628|linkedin\.com\/company\/openbot|reddit\.com\/r\/OpenBot_|@openbot\.run|hello@openbot/iu;

interface Allowed {
  /** A file, or a folder when it ends with "/". */
  readonly path: string;
  readonly reason: string;
}

const ALLOWED: readonly Allowed[] = [
  {
    path: "src/main/account-service-access.ts",
    reason: "The account service address, used only behind CENTRAL_SERVICES_AVAILABLE (false in this build).",
  },
  {
    path: "src/main/content-security-policy.ts",
    reason:
      "Content security policy allowances for the central origins. A policy line is not a request: the release gate counts 0 requests to any openbot.run host.",
  },
  {
    path: "src/main/routine-feed-ics.ts",
    reason: "The domain part of a calendar event UID: an identifier, not a link. Changing it would duplicate events.",
  },
  {
    path: "src/main/download-url.ts",
    reason:
      "The previous-release page of the newer-database recovery is a GitHub releases page of the OpenBot repository; E6 has no releases page yet (T12).",
  },
  {
    path: "src/backend/agent/hosted-site-events.ts",
    reason: "Hosted sites are a central-only tool (CENTRAL_ONLY_TOOL_NAMES): never offered in this build.",
  },
  {
    path: "src/backend/agent/hosted-site-coordinator.ts",
    reason: "Hosted sites are a central-only tool (CENTRAL_ONLY_TOOL_NAMES): never offered in this build.",
  },
  {
    path: "src/main/host-release-service.ts",
    reason:
      "The Linux host release check. It is stopped by UPDATES_AVAILABLE = false (T6), so it never requests the release feed.",
  },
  {
    path: "src/backend/agent/openbot-tool-router.ts",
    reason:
      "Text of the send_feedback and withdraw_feedback tools, which are central-only (CENTRAL_ONLY_TOOL_NAMES): not offered to an agent and refused if called in this build.",
  },
  {
    path: "src/backend/agent/tool-guidance.ts",
    reason: "Guidance for the send_feedback tool, which is central-only (CENTRAL_ONLY_TOOL_NAMES) and not offered.",
  },
  {
    path: "src/backend/mcp-oauth-provider.ts",
    reason: "The MCP sign-in client metadata and relay: removed in stage 8c (D3).",
  },
  {
    path: "src/renderer/src/features/servers/AddServerOverlay.tsx",
    reason:
      "The hosted-server purchase page. It loads its plans through the hostedServers IPC, which this build rejects (hosted-servers:list is invoked 0 times in the release gate), so its Terms and Privacy buttons are never shown.",
  },
  {
    path: "src/renderer/src/features/updates/whats-new",
    reason:
      "Bundled release notes of OpenBot's history. Nothing shows them in this build (the What's new dialog and help news are not mounted); T12 replaces them with E6's notes.",
  },
  {
    path: "src/renderer/src/features/updates/whats-new-releases.json",
    reason: "The same bundled release notes, in English.",
  },
  {
    path: "src/renderer/src/preview/",
    reason: "Fixtures of the browser preview and its mock services, which the application windows do not load.",
  },
  {
    path: "src/renderer/stories/",
    reason: "Storybook fixtures: never part of the application.",
  },
];

interface Hit {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(path);
    return EXTENSIONS.test(entry.name) && !SKIPPED_NAMES.test(entry.name) ? [path] : [];
  });
}

function scan(): Hit[] {
  return SCANNED.flatMap((folder) => files(join(ROOT, folder))).flatMap((path) => {
    const file = relative(ROOT, path).split("\\").join("/");
    return readFileSync(path, "utf8")
      .split("\n")
      .flatMap((text, index) =>
        OPENBOT_SITE.test(text) || OPENBOT_COMMUNITY.test(text) ? [{ file, line: index + 1, text: text.trim() }] : [],
      );
  });
}

function covers(entry: Allowed, file: string): boolean {
  return entry.path.endsWith("/")
    ? file.startsWith(entry.path)
    : file === entry.path || file.startsWith(`${entry.path}/`);
}

describe("no user-reachable OpenBot link in the application", () => {
  const hits = scan();

  it("finds nothing outside the allowlist", () => {
    const loose = hits.filter((hit) => !ALLOWED.some((entry) => covers(entry, hit.file)));
    expect(loose.map((hit) => `${hit.file}:${hit.line}: ${hit.text.slice(0, 120)}`)).toEqual([]);
  });

  it("has no allowlist entry that matches nothing, and says why for every entry", () => {
    for (const entry of ALLOWED) {
      expect(entry.reason.length, entry.path).toBeGreaterThan(30);
      expect(
        hits.some((hit) => covers(entry, hit.file)),
        `${entry.path} no longer has a hit: remove it from the allowlist`,
      ).toBe(true);
    }
  });

  it("does not allow the files that the user reaches: windows, menus, help, onboarding, settings", () => {
    const reachable =
      /^(?:src\/renderer\/src\/(?:features\/(?:window|sidebar|onboarding|settings|conversation)|[A-Za-z]+\.tsx)|packages\/ui\/)/u;
    expect(ALLOWED.filter((entry) => reachable.test(entry.path)).map((entry) => entry.path)).toEqual([]);
  });

  it("sees a link when one is added (the scan itself works)", () => {
    expect(OPENBOT_SITE.test('const URL = "https://openbot.run/terms";')).toBe(true);
    expect(OPENBOT_SITE.test("https://hooks.openbot.site/x")).toBe(true);
    expect(OPENBOT_COMMUNITY.test("https://discord.openbot.run")).toBe(true);
    expect(OPENBOT_SITE.test("https://e6code.com")).toBe(false);
  });

  it("has none of the features that sent the user to OpenBot's community, repository or website", () => {
    const sources = SCANNED.flatMap((folder) => files(join(ROOT, folder))).filter((path) => /\.tsx?$/u.test(path));
    const gone =
      /SidebarCommunityCard|SocialFollow|social-follow|GitHubStar|github-star|noteSocialFollow|createPluginShareUrl|WhatsNewOverlay|HOSTED_SERVER_CONTACT_URL|openExternal\("(?:discord|github|x|feedback|changelog|report-problem|hosted-server-contact)"\)/u;
    const found = sources.filter((path) => gone.test(readFileSync(path, "utf8"))).map((path) => relative(ROOT, path));
    expect(found).toEqual([]);
  });
});
