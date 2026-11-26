import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { Option, Schema } from "effect";

/**
 * T11 (BRAND-1, LIC-1): no OpenBot logo, avatar or artwork ships. See docs/e6/brand-assets.md.
 *
 * Source mode (the default, part of `check:assets`) fails when a tracked file in an asset folder holds the contents of
 * a file on the Designer's hash denylist, and when a desktop package depends on Bloub, which a build folder does not
 * show. Build mode (`--built <dir>`) also hashes every file of an electron-vite build and every `data:` URI in its text
 * files, and looks for the shapes and file names of OpenBot art. What is not yet replaced is listed exactly in the
 * pending lists, which only shrink; `--final` fails while a list that the mode reads is not empty.
 */

export const ROOT = resolve(import.meta.dirname, "..");
export const DENYLIST_PATH = "scripts/e6-openbot-art-denylist.sha256";
/** The Designer's file, so that an entry cannot leave it unseen. */
export const DENYLIST_SHA256 = "b7788af2b7f42053f28236b52f2675ea49e638ef0262dcaa7affee18a31af578";
export const ASSETS_MANIFEST_PATH = "scripts/e6-brand-assets-manifest.json";

export const SOURCE_FOLDERS = [
  "build/",
  "src/renderer/src/assets/",
  "src/renderer/stories/assets/",
  "packages/ui/src/assets/",
  // The package takes these folders as its resources (electron-builder.yml).
  "resources/",
] as const;

const BLOUB_PACKAGE = "@norbert_bodziony/bloub";

export interface Signature {
  readonly id: string;
  readonly pattern: RegExp;
}

const text = (id: string, literal: string = id): Signature => ({
  id,
  pattern: new RegExp(literal.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"),
});
/** A renderer logo's name, except as the name of a CSS custom property: the `--openbot-logo-*` colour tokens stay. */
const logoName = (name: string): Signature => ({
  id: `openbot-logo-${name}`,
  pattern: new RegExp(`(?<!--)openbot-logo-${name}`, "u"),
});

/** OpenBot art that ships as code or keeps its file name. */
export const SIGNATURES: readonly Signature[] = [
  text("eye points", "43.55 93.61 64.69 81.41"),
  text("wordmark", "M67.92 2.1Q48.08 2.1"),
  text("tray title", "OpenBot menu bar icon"),
  text("icon title", "<title>OpenBot</title>"),
  text("body-lilac"),
  text("fishing-still"),
  text("fishing.webm"),
  text("felt-pill-"),
  text("felt-x-ball"),
  text("ball-lilac"),
  text("ball-mint"),
  text("ball-pink"),
  text("eye-left.webp"),
  logoName("production"),
  logoName("dev"),
  logoName("preview"),
];

export interface AssetFile {
  /** Relative to the repository or to the build folder, with forward slashes. */
  readonly path: string;
  readonly bytes: Buffer;
}

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

const inSourceFolder = (path: string): boolean => SOURCE_FOLDERS.some((folder) => path.startsWith(folder));

/** Each denylisted content and the name a finding gives it: its first desktop path, or else its first path. */
export function parseDenylist(content: string): ReadonlyMap<string, string> {
  const entries = new Map<string, string>();
  for (const [index, line] of content.split("\n").entries()) {
    if (line === "") continue;
    const [, hash, path] = /^([0-9a-f]{64}) {2}(\S.*)$/u.exec(line) ?? [];
    if (hash === undefined || path === undefined) throw new Error(`The denylist line ${index + 1} cannot be read.`);
    const known = entries.get(hash);
    if (known === undefined || (!inSourceFolder(known) && inSourceFolder(path))) entries.set(hash, path);
  }
  if (entries.size === 0) throw new Error("The denylist is empty.");
  return entries;
}

const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();

/** `path (denylist path)` for each file of an asset folder whose contents are denylisted. */
export function sourceFindings(files: readonly AssetFile[], deny: ReadonlyMap<string, string>): string[] {
  return sorted(
    files.flatMap(({ path, bytes }) => {
      const art = inSourceFolder(path) ? deny.get(sha256(bytes)) : undefined;
      return art === undefined ? [] : [`${path} (${art})`];
    }),
  );
}

const Dependencies = Schema.optional(Schema.Record(Schema.String, Schema.String));
const decodePackage = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      dependencies: Dependencies,
      devDependencies: Dependencies,
      optionalDependencies: Dependencies,
      peerDependencies: Dependencies,
    }),
  ),
);

const DESKTOP_PACKAGE = /^(?:packages\/[^/]+\/)?package\.json$/u;

/** The desktop package files that depend on Bloub. The parked apps may; the root's version catalog is only a list. */
export function packageFindings(files: readonly { path: string; text: string }[]): string[] {
  return sorted(
    files
      .filter(({ path }) => DESKTOP_PACKAGE.test(path))
      .filter((file) => Object.values(decodePackage(file.text)).some((listed) => listed?.[BLOUB_PACKAGE] !== undefined))
      .map(({ path }) => path),
  );
}

const DATA_URI = /data:(?:[\w+.-]+\/[\w+.-]+)?((?:;[\w-]+(?:=[^;,"'`\s)]*)?)*),/gu;
const BASE64_BODY = /[A-Za-z0-9+/]*={0,2}/y;

function percentDecoded(body: string): Buffer {
  const bytes: Buffer[] = [];
  for (const [part] of body.matchAll(/%[0-9a-fA-F]{2}|[^%]+|%/gu))
    bytes.push(/^%[0-9a-fA-F]{2}$/u.test(part) ? Buffer.from(part.slice(1), "hex") : Buffer.from(part));
  return Buffer.concat(bytes);
}

/** Where a plain body ends: at the quote that opened the string or the `url(`, which the body may hold escaped. */
function plainBody(source: string, uriStart: number, bodyStart: number): string {
  const before = source[uriStart - 1] ?? "";
  const end = before === '"' || before === "'" || before === "`" ? before : ")";
  let body = "";
  for (let at = bodyStart; at < source.length && source[at] !== end; at += 1) {
    if (source[at] === "\\") at += 1;
    body += source[at] ?? "";
  }
  return body;
}

/** The decoded contents of every `data:` URI in a text file. */
export function dataUriContents(source: string): Buffer[] {
  return Array.from(source.matchAll(DATA_URI), (match) => {
    const bodyStart = match.index + match[0].length;
    if (!/;base64\b/u.test(match[1] ?? "")) return percentDecoded(plainBody(source, match.index, bodyStart));
    BASE64_BODY.lastIndex = bodyStart;
    return Buffer.from(BASE64_BODY.exec(source)?.[0] ?? "", "base64");
  });
}

/** What an electron-vite build must hold, so that a partial or a dev `out/` cannot pass. */
export function missingBundles(paths: readonly string[]): string[] {
  const missing = ["main/index.js", "main/start.js", "preload/index.cjs", "renderer/index.html"].filter(
    (required) => !paths.includes(required),
  );
  if (!paths.some((path) => /^renderer\/assets\/[^/]+\.js$/u.test(path))) missing.push("renderer/assets/*.js");
  return missing;
}

const TEXT_FILE = new Set([".js", ".cjs", ".mjs", ".css", ".html", ".svg"]);

/**
 * `file <denylist path> x<count>` and `inline <denylist path> x<count>` for denylisted contents, as files or in `data:`
 * URIs, and `signature <bundle> <id>` for a shape or name in a file name, a text file or a decoded `data:` URI.
 */
export function builtFindings(files: readonly AssetFile[], deny: ReadonlyMap<string, string>): string[] {
  const found: string[] = [];
  const contents = new Map<string, number>();
  const count = (entry: string) => contents.set(entry, (contents.get(entry) ?? 0) + 1);
  for (const { path, bytes } of files) {
    const bundle = path.split("/")[0] ?? path;
    const search = (value: string) => {
      for (const { id, pattern } of SIGNATURES) if (pattern.test(value)) found.push(`signature ${bundle} ${id}`);
    };
    const art = deny.get(sha256(bytes));
    if (art !== undefined) count(`file ${art}`);
    search(basename(path));
    if (!TEXT_FILE.has(extname(path))) continue;
    const source = bytes.toString("utf8");
    search(source);
    for (const inline of dataUriContents(source)) {
      const inlineArt = deny.get(sha256(inline));
      if (inlineArt !== undefined) count(`inline ${inlineArt}`);
      search(inline.toString("utf8"));
    }
  }
  return sorted([...found, ...Array.from(contents, ([entry, times]) => `${entry} x${times}`)]);
}

const AssetsManifestSchema = Schema.Struct({
  version: Schema.Literal(1),
  /** What is not yet replaced, listed exactly. */
  pending: Schema.Struct({
    source: Schema.Array(Schema.String),
    packages: Schema.Array(Schema.String),
    built: Schema.Array(Schema.String),
  }),
});
export type AssetsManifest = typeof AssetsManifestSchema.Type;

const decodeManifest = Schema.decodeUnknownOption(AssetsManifestSchema, { onExcessProperty: "error" });

export function readAssetsManifest(raw: unknown): AssetsManifest {
  const manifest = Option.getOrNull(decodeManifest(raw));
  if (manifest === null)
    throw new Error(`${ASSETS_MANIFEST_PATH} must hold version 1 and the pending lists source, packages and built.`);
  return manifest;
}

/** What is found must be exactly what is listed; `--final` also needs an empty list. */
export function assetVerdict(
  list: string,
  found: readonly string[],
  pending: readonly string[],
  final: boolean,
): string[] {
  const failures = [
    ...pending
      .filter((entry, index) => pending.indexOf(entry) !== index)
      .map((entry) => `${list}: listed twice: ${entry}`),
    ...found.filter((entry) => !pending.includes(entry)).map((entry) => `${list}: not listed: ${entry}`),
    ...sorted(pending)
      .filter((entry) => !found.includes(entry))
      .map((entry) => `${list}: listed but not found, so take it off the list: ${entry}`),
  ];
  if (final && pending.length > 0) failures.push(`${list}: --final: ${pending.length} still pending.`);
  return failures;
}

function trackedFiles(): string[] {
  const result = spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git ls-files failed: ${result.stderr}`);
  // A tracked file that is deleted but not yet committed does not ship.
  return result.stdout
    .split("\0")
    .filter((path) => path !== "" && existsSync(join(ROOT, path)) && lstatSync(join(ROOT, path)).isFile());
}

function builtFiles(directory: string): AssetFile[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const absolute = join(entry.parentPath, entry.name);
      return { path: relative(directory, absolute).split(sep).join("/"), bytes: readFileSync(absolute) };
    });
}

export interface AssetRun {
  found: { source: string[]; packages: string[]; built: string[] | null };
  failures: string[];
}

export function runAssetCheck(options: { built: string | null; final: boolean }): AssetRun {
  const denylist = readFileSync(join(ROOT, DENYLIST_PATH));
  const failures: string[] = [];
  if (sha256(denylist) !== DENYLIST_SHA256) failures.push(`${DENYLIST_PATH} is not the Designer's file.`);
  const deny = parseDenylist(denylist.toString("utf8"));
  const manifest = readAssetsManifest(JSON.parse(readFileSync(join(ROOT, ASSETS_MANIFEST_PATH), "utf8")));
  const tracked = trackedFiles();
  const source = sourceFindings(
    tracked.filter(inSourceFolder).map((path) => ({ path, bytes: readFileSync(join(ROOT, path)) })),
    deny,
  );
  const packages = packageFindings(
    tracked
      .filter((path) => DESKTOP_PACKAGE.test(path))
      .map((path) => ({ path, text: readFileSync(join(ROOT, path), "utf8") })),
  );
  failures.push(...assetVerdict("source", source, manifest.pending.source, options.final));
  failures.push(...assetVerdict("packages", packages, manifest.pending.packages, options.final));
  let built: string[] | null = null;
  if (options.built !== null) {
    const directory = resolve(options.built);
    const files = existsSync(directory) ? builtFiles(directory) : [];
    const missing = missingBundles(files.map((file) => file.path));
    if (missing.length > 0)
      failures.push(
        `built: ${options.built} is not a full build (run \`bun run build\`); missing ${missing.join(", ")}.`,
      );
    else {
      built = builtFindings(files, deny);
      failures.push(...assetVerdict("built", built, manifest.pending.built, options.final));
    }
  }
  return { found: { source, packages, built }, failures };
}

if (import.meta.main) {
  const logger = createOpenBotLogger("e6-brand-assets-check");
  const argv = process.argv.slice(2);
  const builtAt = argv.indexOf("--built");
  const built = builtAt < 0 ? null : (argv[builtAt + 1] ?? "");
  const run = runAssetCheck({ built, final: argv.includes("--final") });
  // Read-only: a person pastes the lists into the manifest, and the review sees what changed.
  if (argv.includes("--print-pending")) process.stdout.write(`${JSON.stringify(run.found, null, 2)}\n`);
  const counts = `${run.found.source.length} tracked file(s), ${run.found.packages.length} package(s)${
    run.found.built === null ? "" : `, ${run.found.built.length} finding(s) in the build`
  } still to replace`;
  if (run.failures.length > 0) {
    logger.error(`FAILED, ${run.failures.length} problem(s) (${counts}):`);
    // Written without the logger, which takes a name such as `dmg-background@2x.png` for an email address.
    process.stderr.write(`${run.failures.join("\n")}\n`);
    process.exit(1);
  }
  logger.info(`PASSED: ${counts}, all listed.`);
}
