import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export type Decision = "repoint to E6" | "cut" | "keep as third-party vendor" | "repoint in the mobile phase";
export type Surface = "app" | "tooling" | "services" | "mobile" | "docs";

export interface Group {
  id: string;
  label: string;
  pattern: RegExp;
  decision: Decision;
}

export const GROUPS: readonly Group[] = [
  { id: "api", label: "api.openbot.run", pattern: /\bapi\.openbot\.run\b/u, decision: "repoint to E6" },
  { id: "analytics", label: "analytics.openbot.run", pattern: /analytics\.openbot\.run/u, decision: "cut" },
  {
    id: "signal",
    label: "signal.openbot.run and the regional homes (signal1, signal2, signal-us, signal-au, signal-sg)",
    pattern: /signal[\w-]*\.openbot\.run/u,
    decision: "repoint to E6",
  },
  {
    id: "turn",
    label: "turn.openbot.run, turn2.openbot.run",
    pattern: /turn2?\.openbot\.run/u,
    decision: "repoint to E6",
  },
  { id: "hooks", label: "hooks.openbot.run", pattern: /hooks\.openbot\.run/u, decision: "repoint to E6" },
  { id: "discord", label: "discord.openbot.run", pattern: /discord\.openbot\.run/u, decision: "cut" },
  { id: "staging", label: "staging.openbot.run", pattern: /staging\.openbot\.run/u, decision: "cut" },
  { id: "status", label: "status.openbot.run", pattern: /status\.openbot\.run/u, decision: "cut" },
  {
    id: "updates",
    label: "updates.openbot.run",
    pattern: /updates\.openbot\.run/u,
    decision: "repoint in the mobile phase",
  },
  { id: "routines", label: "routines.openbot.run", pattern: /routines\.openbot\.run/u, decision: "cut" },
  {
    id: "test-worker",
    label: "openbot-auth-api-test.internal9671.workers.dev (OpenBot test deployment)",
    pattern: /openbot-auth-api-test\.internal9671\.workers\.dev/u,
    decision: "cut",
  },
  { id: "hosted", label: "*.hosted.openbot.run", pattern: /hosted\.openbot\.run/u, decision: "repoint to E6" },
  {
    id: "wildcard",
    label: "*.openbot.run (CSP and allow lists)",
    pattern: /\*\.openbot\.run/u,
    decision: "repoint to E6",
  },
  {
    id: "apex",
    label: "openbot.run (website, downloads, OAuth client metadata and relay, plugin pages)",
    pattern: /(?<![\w.@-])openbot\.run\b/u,
    decision: "repoint to E6",
  },
  {
    id: "email",
    label: "@openbot.run (mail address and social handles)",
    pattern: /@openbot\.run\b/u,
    decision: "repoint to E6",
  },
  {
    id: "site",
    label: "openbot.site and *.openbot.site (hosted sites)",
    pattern: /openbot\.site\b/u,
    decision: "repoint to E6",
  },
  {
    id: "nightly",
    label: "github.com/nightly-labs (releases, update feed, HostManager, blocklist, issues, ghcr.io)",
    pattern: /nightly-labs/u,
    decision: "repoint to E6",
  },
  {
    id: "runtimes",
    label: "provider runtime downloads (native-runtime.lock.json hosts)",
    pattern:
      /registry\.npmjs\.org|static\.devin\.ai|lookaside\.facebook\.com|downloads\.cursor\.com|x\.ai\/cli|cdn\.agentclientprotocol\.com|raw\.githubusercontent\.com\/agentclientprotocol|github\.com\/(?:openai|anomalyco|xai-org|cloudflare|trycua|oven-sh|cline|MoonshotAI|earendil-works|github|mistralai|bitwarden|yt-dlp|NousResearch)\b/u,
    decision: "keep as third-party vendor",
  },
  {
    id: "voice-models",
    label: "huggingface.co (voice model downloads)",
    pattern: /huggingface\.co/u,
    decision: "keep as third-party vendor",
  },
  {
    id: "github",
    label: "api.github.com, raw.githubusercontent.com, github.com sign-in and apps",
    pattern: /api\.github\.com|raw\.githubusercontent\.com|github\.com\/(?:login|apps|settings)/u,
    decision: "keep as third-party vendor",
  },
  {
    id: "providers",
    label:
      "model providers and their sign-in (Anthropic, OpenAI, Google, xAI, Mistral, Kimi, Cursor, Copilot, Cline, Groq, OpenRouter)",
    pattern:
      /api\.anthropic\.com|api\.openai\.com|auth\.openai\.com|chatgpt\.com|claude\.ai|claude\.com|accounts\.google\.com|oauth2\.googleapis\.com|cloudcode-pa\.googleapis\.com|api\.x\.ai|api\.mistral\.ai|openrouter\.ai|api\.groq\.com|api\.kimi\.|auth\.kimi\.ai|api2\.cursor\.sh|api\.githubcopilot\.com|api\.cline\.bot|api\.meta\.ai|api\.inceptionlabs\.ai|cli-chat-proxy\.grok\.com/u,
    decision: "keep as third-party vendor",
  },
  {
    id: "messaging",
    label: "messaging services (Telegram, Discord, Slack, WhatsApp)",
    pattern:
      /api\.telegram\.org|discord\.com|gateway\.discord\.gg|cdn\.discordapp\.com|hooks\.slack\.com|slack\.com\/api|web\.whatsapp\.com|call\.whatsapp\.com/u,
    decision: "keep as third-party vendor",
  },
  {
    id: "stripe",
    label: "Stripe",
    pattern: /api\.stripe\.com|checkout\.stripe\.com|dashboard\.stripe\.com/u,
    decision: "keep as third-party vendor",
  },
  {
    id: "apple-google-push",
    label: "Apple and Google push and Firebase",
    pattern: /api\.push\.apple\.com|api\.sandbox\.push\.apple\.com|fcm\.googleapis\.com|firebase/u,
    decision: "repoint in the mobile phase",
  },
];

const EXCLUDED =
  /(?:^|\/)(?:node_modules|\.git|plans|changelog\.d|LICENSES)\/|^build\/licenses\/|^marketplace\/|^apps\/auth-api\/src\/lib\/plugin-catalog\.generated\.ts$|^apps\/auth-api\/src\/content\/(?:plugins|compare|guides)\/|^resources\/plugin-catalog\/|^docs\/e6\/|^scripts\/e6-(?:upstream-scan|no-upstream)[^/]*$|\.test\.|\.stories\.|\/stories\/|\/preview\/|\/messages\/|(?:^|\/)CHANGELOG\.md$|bun\.lock$|\.map$|\.(?:png|jpe?g|gif|ico|icns|webp|woff2?|ttf|mp3|mp4|wav|zip|gz|dmg|exe|pdf|wasm|sqlite|db)$/u;

export function surfaceOf(path: string): Surface | null {
  if (EXCLUDED.test(path)) return null;
  if (path.startsWith("apps/mobile/")) return "mobile";
  if (path.startsWith("apps/") || path.startsWith("remote/")) return "services";
  if (/(?:^|\/)[^/]+\.md$/u.test(path) || path.startsWith("docs/")) return "docs";
  if (
    path.startsWith("scripts/") ||
    path.startsWith("tools/") ||
    path.startsWith("docker/") ||
    path.startsWith("nix/") ||
    path.startsWith(".github/") ||
    path === "flake.nix" ||
    path.startsWith("electron-builder.windows")
  )
    return "tooling";
  if (
    path.startsWith("src/") ||
    path.startsWith("packages/") ||
    path.startsWith("resources/") ||
    path.startsWith("build/") ||
    path === "electron-builder.yml" ||
    path === "native-runtime.lock.json" ||
    path === "provider-runtime-blocklist.json" ||
    path === "package.json"
  )
    return "app";
  return null;
}

export interface GroupResult {
  id: string;
  label: string;
  decision: Decision;
  counts: Record<Surface, number>;
  examples: string[];
}

export function scanLines(
  files: readonly { path: string; text: string }[],
  groups: readonly Group[] = GROUPS,
): GroupResult[] {
  const results = groups.map(
    (group): GroupResult => ({
      id: group.id,
      label: group.label,
      decision: group.decision,
      counts: { app: 0, tooling: 0, services: 0, mobile: 0, docs: 0 },
      examples: [],
    }),
  );
  for (const file of files) {
    const surface = surfaceOf(file.path);
    if (surface === null) continue;
    const lines = file.text.split("\n");
    for (const [index, line] of lines.entries()) {
      if (line.length > 4000) continue;
      for (const [position, group] of groups.entries()) {
        if (!group.pattern.test(line)) continue;
        const result = results[position];
        if (result === undefined) continue;
        result.counts[surface] += 1;
        if (surface === "app" && result.examples.length < 3) result.examples.push(`${file.path}:${index + 1}`);
      }
    }
  }
  return results;
}

const TEST_HOST =
  /(?:^|\.)(?:example|test|invalid|localhost|local|internal)$|^(?:example\.[a-z]+|localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|host\.docker|www\.w3\.org|schemas\.|purl\.org|json-schema\.org|www\.sitemaps\.org|www\.apache\.org|www\.apple\.com\/DTDs)/u;

export interface OtherHost {
  host: string;
  lines: number;
  surfaces: Surface[];
  first: string;
}

export function otherHosts(
  files: readonly { path: string; text: string }[],
  groups: readonly Group[] = GROUPS,
): OtherHost[] {
  const found = new Map<string, OtherHost>();
  for (const file of files) {
    const surface = surfaceOf(file.path);
    if (surface === null || surface === "docs") continue;
    for (const [index, line] of file.text.split("\n").entries()) {
      if (line.length > 4000) continue;
      for (const match of line.matchAll(/(?:https?|wss?):\/\/([A-Za-z0-9][A-Za-z0-9.-]*[A-Za-z0-9])/gu)) {
        const host = (match[1] ?? "").toLowerCase();
        if (host === "" || TEST_HOST.test(host) || groups.some((group) => group.pattern.test(match[0]))) continue;
        const known = found.get(host);
        if (known === undefined) {
          found.set(host, { host, lines: 1, surfaces: [surface], first: `${file.path}:${index + 1}` });
        } else {
          known.lines += 1;
          if (!known.surfaces.includes(surface)) known.surfaces.push(surface);
        }
      }
    }
  }
  return [...found.values()].sort((left, right) => right.lines - left.lines || left.host.localeCompare(right.host));
}

export interface CatalogStats {
  plugins: number;
  mcpEndpoints: number;
  mcpHosts: number;
  iconUrls: number;
  iconHosts: number;
  vendorLinks: number;
  topIconHosts: [string, number][];
}

function hostOf(url: string): string | null {
  const match = /^https?:\/\/([^/:?#]+)/u.exec(url);
  return match?.[1] ?? null;
}

export function catalogStats(entries: readonly unknown[]): CatalogStats {
  const mcp: string[] = [];
  const icons: string[] = [];
  let vendorLinks = 0;
  const walk = (value: unknown, key: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, key);
      return;
    }
    if (typeof value === "object" && value !== null) {
      for (const [childKey, child] of Object.entries(value)) walk(child, childKey);
      return;
    }
    if (typeof value !== "string" || !value.startsWith("http")) return;
    if (key === "url") mcp.push(value);
    else if (key === "iconUrl") icons.push(value);
    else if (["websiteUrl", "privacyPolicyUrl", "termsUrl", "docsUrl"].includes(key)) vendorLinks += 1;
  };
  for (const entry of entries) walk(entry, "");
  const unique = (urls: string[]) => new Set(urls.flatMap((url) => hostOf(url) ?? []));
  const iconCounts = new Map<string, number>();
  for (const url of icons) {
    const host = hostOf(url);
    if (host !== null) iconCounts.set(host, (iconCounts.get(host) ?? 0) + 1);
  }
  return {
    plugins: entries.length,
    mcpEndpoints: mcp.length,
    mcpHosts: unique(mcp).size,
    iconUrls: icons.length,
    iconHosts: unique(icons).size,
    vendorLinks,
    topIconHosts: [...iconCounts.entries()].sort((left, right) => right[1] - left[1]).slice(0, 4),
  };
}

function trackedFiles(root: string): string[] {
  const listing = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return listing.stdout.split("\0").filter((path) => path !== "");
}

export function markdownTable(results: readonly GroupResult[]): string {
  const rows = results.map((result) => {
    const { app, tooling, services, mobile, docs } = result.counts;
    const examples = result.examples.map((example) => `\`${example}\``).join("<br>");
    return `| ${result.label} | ${result.decision} | ${app} | ${tooling} | ${services} | ${mobile} | ${docs} | ${examples || "none in the app"} |`;
  });
  return [
    "| Host | Decision | App | Tooling and CI | Services | Mobile | Docs | First call sites in the app |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ...rows,
  ].join("\n");
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, "..");
  const files = trackedFiles(root).flatMap((path) => {
    if (surfaceOf(path) === null) return [];
    try {
      return [{ path, text: readFileSync(resolve(root, path), "utf8") }];
    } catch {
      return [];
    }
  });
  const results = scanLines(files);
  const catalog = catalogStats(
    trackedFiles(root)
      .filter((path) => /^resources\/plugin-catalog\/[^/]+\/[^/]+\.json$/u.test(path))
      .flatMap((path) => {
        try {
          return [JSON.parse(readFileSync(resolve(root, path), "utf8"))];
        } catch {
          return [];
        }
      }),
  );
  if (process.argv.includes("--other")) {
    for (const item of otherHosts(files)) {
      process.stdout.write(`${item.lines}\t${item.surfaces.join(",")}\t${item.host}\t${item.first}\n`);
    }
    process.exit(0);
  }
  process.stdout.write(
    process.argv.includes("--json")
      ? `${JSON.stringify({ results, catalog }, null, 2)}\n`
      : `${markdownTable(results)}\n\n${JSON.stringify(catalog)}\n`,
  );
}
