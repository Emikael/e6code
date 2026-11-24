import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidHostname } from "../src/main/request-host";
import { type Decision, GROUPS, type Surface } from "./e6-upstream-scan";

export type HostClass =
  | "request made by the app"
  | "link the user clicks"
  | "documentation"
  | "test"
  | "mobile"
  | "tooling or service";

export interface SourceFile {
  path: string;
  text: string;
}

const HARD_EXCLUDED =
  /(?:^|\/)(?:node_modules|\.git|plans|changelog\.d|LICENSES)\/|^build\/licenses\/|^docs\/e6\/|^scripts\/e6-(?:upstream-scan|upstream-hosts|no-upstream)[^/]*$|\/messages\/|(?:^|\/)CHANGELOG\.md$|bun\.lock$|\.map$|\.(?:png|jpe?g|gif|ico|icns|webp|woff2?|ttf|mp3|mp4|wav|zip|gz|dmg|exe|pdf|wasm|sqlite|db|svg)$/u;

const TEST_PATH =
  /\.test\.|\.spec\.|\.stories\.|\/stories\/|\/preview\/|e2e|bench|smoke|\/fixtures?\/|\/tests?\/|\.e2e\./u;

export function hostSurface(path: string): Surface | null {
  if (HARD_EXCLUDED.test(path)) return null;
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
    path.startsWith("marketplace/") ||
    path === "electron-builder.yml" ||
    path === "native-runtime.lock.json" ||
    path === "provider-runtime-blocklist.json" ||
    path === "package.json"
  )
    return "app";
  return null;
}

const NETWORK_CALL = /fetch\(|net\.(?:fetch|request)|new WebSocket|https?\.request\(|downloadArchive|EventSource\(/u;
const CATALOG_PATH =
  /^(?:resources\/plugin-catalog\/|marketplace\/|src\/renderer\/src\/features\/settings\/marketplace-plugin-catalog\.ts$)/u;
const ALWAYS_REQUEST = new Set(["native-runtime.lock.json", "provider-runtime-blocklist.json", "electron-builder.yml"]);
const REQUEST_GROUPS = new Set([
  "api",
  "analytics",
  "signal",
  "turn",
  "hooks",
  "hosted",
  "wildcard",
  "runtimes",
  "github",
  "providers",
  "messaging",
  "stripe",
  "voice-models",
]);

function groupIdsFor(text: string): string[] {
  return GROUPS.filter((group) => group.pattern.test(text)).map((group) => group.id);
}

export function classifyLine(
  path: string,
  surface: Surface,
  line: string,
  fileText: string,
  keys: readonly string[],
): HostClass {
  if (TEST_PATH.test(path)) return "test";
  if (surface === "mobile") return "mobile";
  if (surface === "docs" || path.startsWith("apps/auth-api/src/content/")) return "documentation";
  if (surface === "tooling" || surface === "services") return "tooling or service";
  if (CATALOG_PATH.test(path)) {
    return /["']?(?:iconUrl|url)["']?\s*:/u.test(line) && !/shareUrl/u.test(line)
      ? "request made by the app"
      : "link the user clicks";
  }
  if (ALWAYS_REQUEST.has(path)) return "request made by the app";
  if (path === "package.json") return "documentation";
  if (keys.some((key) => groupIdsFor(key).some((id) => REQUEST_GROUPS.has(id)))) return "request made by the app";
  return NETWORK_CALL.test(fileText) ? "request made by the app" : "link the user clicks";
}

const URL_PATTERN = /(?:https?|wss?):\/\/([A-Za-z0-9][A-Za-z0-9.-]*[A-Za-z0-9])(?::\d+)?([^\s"'`<>)\]}\\]*)/gu;
const BARE_OPENBOT = /(?<![\w-])((?:[a-z0-9-]+\.)*openbot\.(?:run|site))(?![\w-])/giu;
const PLACEHOLDER_HOST =
  /(?:^|\.)(?:example|test|invalid|localhost|local|internal|helper|usehttppath)$|^(?:example\.[a-z]+|localhost|host|server|user|site|fixture|www\.example\.[a-z]+)$|^www\.w3\.org$|^schemas\.|^purl\.org$|^json-schema\.org$|^www\.sitemaps\.org$|^www\.apache\.org$/u;

const KNOWN_TLD = "com|net|org|io|ai|dev|co|cloud|gg|tv|xyz|me|site";
const REVERSE_DOMAIN_START = new Set(["com", "net", "org", "io", "co", "dev", "ai"]);
const LITERAL_HOST = new RegExp(
  `(["'\`])((?:[a-z0-9][a-z0-9-]*\\.)+(?:${KNOWN_TLD}))(?::\\d{1,5})?(?:/[^"'\`\\s]*)?\\1`,
  "gu",
);
const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|json|jsonc|ya?ml|toml|swift|kt|plist)$/u;
export function literalHostKeys(line: string): string[] {
  const keys: string[] = [];
  for (const match of line.matchAll(LITERAL_HOST)) {
    const host = match[2] ?? "";
    const labels = host.split(".");
    const reverseId = labels.length >= 3 && REVERSE_DOMAIN_START.has(labels[0] ?? "");
    if (host === "" || PLACEHOLDER_HOST.test(host) || reverseId) continue;
    keys.push(host);
  }
  return keys;
}

function decodeEscapes(line: string): string {
  return line.replace(/%[0-9a-f]{2}/giu, (sequence) => {
    try {
      return decodeURIComponent(sequence);
    } catch {
      return sequence;
    }
  });
}

export function hostKeysOf(rawLine: string, options: { literals?: boolean } = {}): string[] {
  const line = decodeEscapes(rawLine);
  const keys = new Set<string>();
  if (options.literals === true) for (const key of literalHostKeys(line)) keys.add(key);
  for (const match of line.matchAll(URL_PATTERN)) {
    const host = (match[1] ?? "").toLowerCase();
    const path = match[2] ?? "";
    if (
      host === "" ||
      PLACEHOLDER_HOST.test(host) ||
      /^[\d.]+$/u.test(host) ||
      !host.includes(".") ||
      !isValidHostname(host)
    )
      continue;
    keys.add(/nightly-labs/u.test(path) ? `${host}/nightly-labs` : host);
  }
  for (const match of line.matchAll(BARE_OPENBOT)) keys.add((match[1] ?? "").toLowerCase());
  if (/ghcr\.io\/nightly-labs/u.test(line)) keys.add("ghcr.io/nightly-labs");
  if (/nightly-labs/u.test(line) && ![...keys].some((key) => key.endsWith("/nightly-labs"))) {
    keys.add("github.com/nightly-labs");
  }
  return [...keys];
}

export interface HostRecord {
  host: string;
  classes: HostClass[];
  decision: Decision;
  sites: number;
  examples: string[];
}

const CLASS_ORDER: HostClass[] = [
  "request made by the app",
  "link the user clicks",
  "mobile",
  "tooling or service",
  "documentation",
  "test",
];

export function decisionFor(host: string, classes: readonly HostClass[]): Decision {
  if (host === "e6code.com") return "already E6's own";
  const group = GROUPS.find((candidate) => candidate.pattern.test(host));
  const base: Decision =
    group?.decision ??
    (/(?:^|\.)openbot\.(?:run|site)$|nightly-labs|internal9671\.workers\.dev$/u.test(host)
      ? "repoint to E6"
      : "keep as third-party vendor");
  return base === "repoint to E6" && classes.every((value) => value === "mobile")
    ? "repoint in the mobile phase"
    : base;
}

export interface ExtraSite {
  host: string;
  file: string;
  pattern: RegExp;
}

export const EXTRA_SITES: readonly ExtraSite[] = [
  {
    host: "proton.me",
    file: "src/main/password-managers/proton-pass-cli-installer.ts",
    pattern: /fileUrl\(|downloadArchive\(/u,
  },
  {
    host: "daily-cloudcode-pa.googleapis.com",
    file: "src/backend/antigravity-usage.ts",
    pattern: /DAILY_CODE_ASSIST_URL/u,
  },
];

export function scanHosts(files: readonly SourceFile[], extra: readonly ExtraSite[] = EXTRA_SITES): HostRecord[] {
  interface Mutable {
    classes: Set<HostClass>;
    sites: { file: string; line: number; klass: HostClass }[];
  }
  const found = new Map<string, Mutable>();
  const add = (host: string, file: string, line: number, klass: HostClass) => {
    const entry = found.get(host) ?? { classes: new Set<HostClass>(), sites: [] };
    entry.classes.add(klass);
    if (!entry.sites.some((site) => site.file === file && site.line === line)) entry.sites.push({ file, line, klass });
    found.set(host, entry);
  };
  const byPath = new Map(files.map((file) => [file.path, file]));
  for (const file of files) {
    const surface = hostSurface(file.path);
    if (surface === null) continue;
    for (const [index, line] of file.text.split("\n").entries()) {
      if (line.length > 4000) continue;
      const keys = hostKeysOf(line, { literals: CODE_FILE.test(file.path) });
      if (keys.length === 0) continue;
      const klass = classifyLine(file.path, surface, line, file.text, keys);
      for (const key of keys) add(key, file.path, index + 1, klass);
    }
  }
  for (const site of extra) {
    const file = byPath.get(site.file);
    if (file === undefined) continue;
    for (const [index, line] of file.text.split("\n").entries()) {
      if (site.pattern.test(line)) add(site.host, site.file, index + 1, "request made by the app");
    }
  }
  const rank = (klass: HostClass) => CLASS_ORDER.indexOf(klass);
  return [...found.entries()]
    .map(([host, entry]): HostRecord => {
      const classes = [...entry.classes].sort((left, right) => rank(left) - rank(right));
      const ordered = [...entry.sites].sort(
        (left, right) =>
          rank(left.klass) - rank(right.klass) || left.file.localeCompare(right.file) || left.line - right.line,
      );
      return {
        host,
        classes,
        decision: decisionFor(host, classes),
        sites: entry.sites.length,
        examples: ordered.slice(0, 3).map((site) => `${site.file}:${site.line}`),
      };
    })
    .sort(
      (left, right) =>
        Number(right.decision !== "keep as third-party vendor") -
          Number(left.decision !== "keep as third-party vendor") ||
        right.sites - left.sites ||
        left.host.localeCompare(right.host),
    );
}

export interface NamedReference {
  label: string;
  decision: Decision;
  file: string;
  pattern: RegExp;
}

export const NAMED_REFERENCES: readonly NamedReference[] = [
  {
    label: "Bundled plugin catalog (copied into the app)",
    decision: "keep as third-party vendor",
    file: "electron-builder.yml",
    pattern: /resources\/plugin-catalog|to: plugin-catalog/u,
  },
  {
    label: "Firebase project openbot-a3328 (Android push)",
    decision: "repoint in the mobile phase",
    file: "apps/mobile/google-services.json",
    pattern: /"project_id"|"mobilesdk_app_id"|"package_name"/u,
  },
  {
    label: "Mobile update signing certificate",
    decision: "repoint in the mobile phase",
    file: "apps/mobile/app.json",
    pattern: /codeSigningCertificate/u,
  },
  {
    label: "Server release feed URL (updates are switched off in this build)",
    decision: "repoint to E6",
    file: "src/main/host-release-service.ts",
    pattern: /nightly-labs\/openbot\/releases/u,
  },
];

export function resolveReferences(
  files: readonly SourceFile[],
  references: readonly NamedReference[] = NAMED_REFERENCES,
): { label: string; decision: Decision; sites: string[] }[] {
  return references.map((reference) => {
    const file = files.find((candidate) => candidate.path === reference.file);
    const sites =
      file === undefined
        ? []
        : file.text
            .split("\n")
            .flatMap((line, index) => (reference.pattern.test(line) ? [`${reference.file}:${index + 1}`] : []));
    if (sites.length === 0) throw new Error(`No line of ${reference.file} matches the reference "${reference.label}".`);
    return { label: reference.label, decision: reference.decision, sites };
  });
}

export function appendixMarkdown(
  hosts: readonly HostRecord[],
  references: ReturnType<typeof resolveReferences>,
): string {
  const withoutSite = hosts.filter((host) => host.examples.length === 0);
  if (withoutSite.length > 0)
    throw new Error(`Hosts without a call site: ${withoutSite.map((host) => host.host).join(", ")}`);
  const counts = new Map<string, number>();
  for (const host of hosts) for (const klass of host.classes) counts.set(klass, (counts.get(klass) ?? 0) + 1);
  const rows = hosts.map(
    (host) =>
      `| ${host.host} | ${host.classes.join(", ")} | ${host.decision} | ${host.sites} | ${host.examples.map((example) => `\`${example}\``).join("<br>")} |`,
  );
  return [
    "# Upstream hosts, one row per host",
    "",
    "Generated by `bun scripts/e6-upstream-hosts.ts`. Do not edit by hand. It belongs to `docs/e6/upstream-services.md` (ENG-343).",
    "",
    `${hosts.length} hosts. ${[...counts.entries()].map(([klass, count]) => `${count} with the class "${klass}"`).join("; ")}. A host can have more than one class.`,
    "",
    "## How a row is made",
    "",
    "- **Hosts** come from `http`, `https`, `ws` and `wss` URLs in every tracked text file, from the bare names `openbot.run` and `openbot.site` (with their subdomains), and, in code and configuration files, from string literals that are a hostname with a known ending (`.com`, `.net`, `.org`, `.io`, `.ai`, `.dev`, `.co`, `.cloud`, `.gg`, `.tv`, `.xyz`, `.me`, `.site`), such as the Discord CDN hosts that `discord-driver.ts` keeps in a set (reverse-domain ids like `com.example.app` are skipped). Placeholder and test names (`example`, `.test`, `.invalid`, `localhost`, addresses) are left out, and so are translations, plans, changelogs, licenses and this generator.",
    "- **A line that holds `nightly-labs`** is listed under `<host>/nightly-labs` (for example `github.com/nightly-labs`), apart from the same host without it.",
    "- **Class.** *test*: a test, story, preview, fixture, end-to-end or bench file. *mobile*: `apps/mobile`. *documentation*: Markdown, `docs`, `package.json` metadata and the website content under `apps/auth-api/src/content`. *tooling or service*: `scripts`, `.github`, `docker`, `nix`, `remote` and the other `apps` (not the shipped app). In the shipped app (`src`, `packages`, `resources`, `build`, `marketplace`, the lock files and `electron-builder.yml`): *request made by the app* when the line is a plugin icon or MCP endpoint, a host of the known service groups (API, analytics, Signal, runtimes, GitHub, model providers, messaging, Stripe, voice models), a line of `native-runtime.lock.json`, `provider-runtime-blocklist.json` or `electron-builder.yml`, or a line of a file that makes network calls (`fetch`, `net`, WebSocket, `downloadArchive`); otherwise *link the user clicks* (opened in the browser). The class is a rule, not a proof: open the call site to confirm.",
    '- **Decision.** From the service groups in `scripts/e6-upstream-scan.ts`; a host that belongs to OpenBot and is in no group is "repoint to E6"; every other host is "keep as third-party vendor"; a host seen only in `apps/mobile` that would be repointed is "repoint in the mobile phase"; `e6code.com` is "already E6\u0027s own".',
    "- **Sites** is the number of lines that name the host. The call sites are the first three by class (requests first).",
    "",
    "## References that name an upstream project without a host",
    "",
    "| Reference | Decision | Lines |",
    "| --- | --- | --- |",
    ...references.map(
      (reference) =>
        `| ${reference.label} | ${reference.decision} | ${reference.sites.map((site) => `\`${site}\``).join("<br>")} |`,
    ),
    "",
    "## Hosts",
    "",
    "| Host | Class | Decision | Sites | Call sites |",
    "| --- | --- | --- | ---: | --- |",
    ...rows,
    "",
  ].join("\n");
}

function trackedFiles(root: string): string[] {
  const listing = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return listing.stdout.split("\0").filter((path) => path !== "");
}

export function readSources(root: string): SourceFile[] {
  return trackedFiles(root).flatMap((path) => {
    if (hostSurface(path) === null) return [];
    try {
      return [{ path, text: readFileSync(resolve(root, path), "utf8") }];
    } catch {
      return [];
    }
  });
}

if (import.meta.main) {
  const files = readSources(resolve(import.meta.dirname, ".."));
  process.stdout.write(appendixMarkdown(scanHosts(files), resolveReferences(files)));
}
