import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, extname, join, posix, relative, resolve, sep } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { Option, Schema } from "effect";
import { JSDOM, type ParsedNode } from "jsdom";
import { imageHash } from "./e6-image-hash";

/**
 * T11 (BRAND-1, LIC-1): no OpenBot logo, avatar or artwork ships. See docs/e6/brand-assets.md.
 *
 * Source mode (the default, part of `check:assets`) fails when a tracked file in an asset folder holds old art: the
 * contents of a file on the Designer's hash denylist, its picture in another file, or one of the shapes and names of
 * OpenBot art. The pictures that the Bloub avatar package brought are denylisted too, and so is its name. It also
 * fails when a desktop package depends on Bloub, which a build folder does not show. Build mode
 * (`--built <dir>`) requires every file that the Vite config and the built pages name, and searches the whole build
 * the same way, `data:` URIs included. What is not yet replaced is listed exactly in the pending lists, which only
 * shrink; `--final` fails while a list that the mode reads is not empty. A block of `NOTICE` that waits for the legal
 * read (G1) is recorded apart, whole, by its hash: it must stay as recorded until that read, and `--final` allows it.
 */

export const ROOT = resolve(import.meta.dirname, "..");
export const DENYLIST_PATH = "scripts/e6-openbot-art-denylist.sha256";
/** The Designer's file, so that an entry cannot leave it unseen. */
export const DENYLIST_SHA256 = "b7788af2b7f42053f28236b52f2675ea49e638ef0262dcaa7affee18a31af578";
/** The picture hashes of the PNG and WebP files of the Designer's list (`--print-pictures 567cb1f8` makes them). */
export const PICTURES_PATH = "scripts/e6-openbot-art-pictures.sha256";
export const PICTURES_SHA256 = "128187c0e332f4de96ba218fba5de51a266e40ee0b85bc5678cf929f316b28fc";
/** The Designer's list of the pictures in the Bloub package, 0.7.0, and their picture hashes. */
export const BLOUB_LIST_PATH = "scripts/e6-bloub-art.sha256";
export const BLOUB_LIST_SHA256 = "5ef6a303fed1ce75ce7f1a118f7cc8b7b84efd79feeb4a6bd0f7ae1a4aa4758c";
export const BLOUB_PICTURES_PATH = "scripts/e6-bloub-art-pictures.sha256";
export const BLOUB_PICTURES_SHA256 = "64d21d5c572b3692886537652ec18891d306c0935cc2c33105f47a5f5d017b75";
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
const logoName = (name: string): Signature => text(`openbot-logo-${name}`);

/** The colour tokens that stay. They hold the old logo names, and are not file names. */
const LOGO_TOKEN = "--openbot-logo-(?:production-eye|production|dev|preview)";
/** Where a text file uses a token as a CSS custom property, and only there. A file name is never read this way. */
const TOKEN_USES: readonly RegExp[] = [
  // A declaration.
  new RegExp(`(?<=^|[{;\\s"'])${LOGO_TOKEN}(?=\\s*:(?!/))`, "gmu"),
  // A `var()` reference.
  new RegExp(`(?<=var\\(\\s*)${LOGO_TOKEN}(?=\\s*[,)])`, "gu"),
  // A string that is the token and nothing else, which is how a script sets or reads the property.
  new RegExp(`(?<!(?:url\\(|(?:src|href)\\s*=)\\s*)(["'])${LOGO_TOKEN}\\1`, "gu"),
];

const withoutTokenUses = (content: string): string => TOKEN_USES.reduce((rest, use) => rest.replace(use, " "), content);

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
  // The avatar package that Visor replaced, in a bundled module, a file name or a string.
  { id: "bloub", pattern: /bloub/iu },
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

/** Old art by the hash of a file and by the hash of its picture, each with the name a finding gives it. */
export interface Denylists {
  readonly files: ReadonlyMap<string, string>;
  readonly pictures: ReadonlyMap<string, string>;
}

const DATA_URI =
  /data:[ \t]*(?:[\w+.-]+\/[\w+.-]+)?((?:[ \t]*;[ \t]*[\w-]+(?:=(?:"[^"\n]*"|[^;,"'`\s)]*))?)*)[ \t]*,/giu;
const QUOTES = new Set(['"', "'", "`"]);
const UNQUOTED_END = new Set([" ", "\t", "\n", "\r", "<", ">", ")", ...QUOTES]);
const SPACE_ESCAPES = new Set(["n", "r", "t", "f", "v"]);
/** What may follow one URL of a `srcset`: its width or density, and then the other candidates. */
const SRCSET_REST = /\s+\d+(?:\.\d+)?[wx]\s*(?:,[\s\S]*)?$/u;

/**
 * The text of a URI as its file spells it, up to the quote or the `url(` that opened it, or else up to the first
 * character that a bare attribute cannot hold, with the string escapes of a script or style sheet read.
 */
function literalBody(source: string, uriStart: number, bodyStart: number): string {
  const before = source[uriStart - 1] ?? "";
  const quote = QUOTES.has(before) ? before : null;
  const ends = quote
    ? new Set([quote])
    : /url\(\s*$/iu.test(source.slice(Math.max(0, uriStart - 8), uriStart))
      ? new Set([")"])
      : UNQUOTED_END;
  // A quote that is itself escaped, inside a string, ends the URI where it is escaped again.
  const escapedQuote = quote !== null && source[uriStart - 2] === "\\";
  let body = "";
  for (let at = bodyStart; at < source.length; at += 1) {
    const character = source[at] ?? "";
    if (ends.has(character)) break;
    if (character !== "\\") {
      body += character;
      continue;
    }
    const next = source[at + 1] ?? "";
    if (escapedQuote && next === quote) break;
    const code = /^(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4}))/u.exec(source.slice(at + 1, at + 6));
    if (code) {
      body += String.fromCharCode(Number.parseInt(code[1] ?? code[2] ?? "", 16));
      at += code[0].length;
      continue;
    }
    // A backslash before a line break continues the string.
    body += SPACE_ESCAPES.has(next) ? " " : next === "\n" ? "" : next;
    at += 1;
  }
  return body;
}

function percentDecoded(body: string): Buffer {
  const bytes: Buffer[] = [];
  for (const [part] of body.matchAll(/%[0-9a-fA-F]{2}|[^%]+|%/gu))
    bytes.push(/^%[0-9a-fA-F]{2}$/u.test(part) ? Buffer.from(part.slice(1), "hex") : Buffer.from(part));
  return Buffer.concat(bytes);
}

/** A base64 body is percent-decoded first, may be wrapped, and may lack its padding. */
function base64Decoded(body: string): Buffer {
  const encoded = percentDecoded(body.replace(SRCSET_REST, ""))
    .toString("latin1")
    .replace(/[\t\n\f\r ]+/gu, "");
  return Buffer.from(/^[A-Za-z0-9+/]*={0,2}/u.exec(encoded)?.[0] ?? "", "base64");
}

const decodedBody = (parameters: string, body: string): Buffer =>
  /;[ \t]*base64\b/iu.test(parameters) ? base64Decoded(body) : percentDecoded(body);

/** The decoded contents of every `data:` URI that a text spells out. */
export function dataUriContents(source: string): Buffer[] {
  return Array.from(source.matchAll(DATA_URI), (match) =>
    decodedBody(match[1] ?? "", literalBody(source, match.index, match.index + match[0].length)),
  );
}

const URI_START = new RegExp(`^${DATA_URI.source}`, "iu");

/**
 * The `data:` URIs of an attribute value. A value that is one URI is read whole, with the tabs and line breaks left
 * out, as a browser reads a URL; a `srcset`, a style or any other value is searched.
 */
function attributeContents(name: string, value: string): Buffer[] {
  const url = value.replace(/[\t\n\r]+/gu, "").trim();
  const start = name.endsWith("srcset") ? null : URI_START.exec(url);
  return start ? [decodedBody(start[1] ?? "", url.slice(start[0].length))] : dataUriContents(value);
}

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;

/** A page or drawing as a browser reads it, with its character references read: its URIs, and itself written again. */
function parsedMarkup(source: string): { contents: Buffer[]; written: string } {
  const page = new JSDOM(source);
  const contents: Buffer[] = [];
  const visit = (node: ParsedNode) => {
    if (node.nodeType === ELEMENT)
      for (const { name, value } of Array.from(node.attributes ?? [])) contents.push(...attributeContents(name, value));
    else if (node.nodeType === TEXT || node.nodeType === COMMENT)
      contents.push(...dataUriContents(node.nodeValue ?? ""));
    for (const child of Array.from(node.childNodes)) visit(child);
    // Only a template's `content` is a part of the page: a `meta` has a `content` too, which is a string.
    if (node.localName === "template" && node.content) visit(node.content);
  };
  visit(page.window.document);
  // Written again from every part of the document, so that a comment outside the page's root is kept too.
  const written = Array.from(page.window.document.childNodes, (node) =>
    node.nodeType === COMMENT ? `<!--${node.nodeValue}-->` : (node.outerHTML ?? ""),
  ).join("");
  page.window.close();
  return { contents, written };
}

const MARKUP_FILE = /\.(?:html?|xhtml|svg|xml)$/iu;
const MARKUP_TEXT = /^\uFEFF?\s*</u;

function shapeCounts(content: string): Map<string, number> {
  const searched = withoutTokenUses(content);
  const counts = new Map<string, number>();
  for (const { id, pattern } of SIGNATURES) {
    const times = searched.match(new RegExp(pattern.source, `${pattern.flags}g`))?.length ?? 0;
    if (times > 0) counts.set(id, times);
  }
  return counts;
}

/** What one text holds: the contents of its `data:` URIs, and how often it holds each shape or name. */
interface Reading {
  contents: Buffer[];
  shapes: Map<string, number>;
}

/**
 * One text as it is written and, for a page or drawing, also as a browser reads it. What both readings hold is counted
 * once, and the reading that holds more of a content or a shape gives its count.
 */
function readText(source: string, isMarkup: boolean): Reading {
  const spelled = { contents: dataUriContents(source), shapes: shapeCounts(source) };
  if (!isMarkup) return spelled;
  const parsed = parsedMarkup(source);
  const byHash = (list: Buffer[]) => {
    const copies = new Map<string, Buffer[]>();
    for (const content of list) {
      const hash = sha256(content);
      copies.set(hash, [...(copies.get(hash) ?? []), content]);
    }
    return copies;
  };
  const contents = byHash(spelled.contents);
  for (const [hash, copies] of byHash(parsed.contents))
    if (copies.length > (contents.get(hash)?.length ?? 0)) contents.set(hash, copies);
  const shapes = new Map(spelled.shapes);
  for (const [id, times] of shapeCounts(parsed.written)) shapes.set(id, Math.max(times, shapes.get(id) ?? 0));
  return { contents: [...contents.values()].flat(), shapes };
}

const addCounts = (into: Map<string, number>, counts: ReadonlyMap<string, number>) => {
  for (const [id, times] of counts) into.set(id, (into.get(id) ?? 0) + times);
};

/** A data URI inside a data URI is read too, this many deep. */
const URI_DEPTH = 3;

/** A text and what its `data:` URIs hold, read the same way. */
function readDeep(source: string, isMarkup: boolean, depth = URI_DEPTH): Reading {
  const top = readText(source, isMarkup);
  const found: Reading = { contents: [], shapes: new Map(top.shapes) };
  if (depth === 0) return found;
  for (const content of top.contents) {
    const text = content.toString("utf8");
    const nested = readDeep(text, MARKUP_TEXT.test(text), depth - 1);
    found.contents.push(content, ...nested.contents);
    addCounts(found.shapes, nested.shapes);
  }
  return found;
}

/** The pinned lists as one denylist: OpenBot's art and the Bloub package's pictures. A changed list is a failure. */
export function readDenylists(failures: string[]): Denylists {
  const pinned = (path: string, hash: string) => {
    const bytes = readFileSync(join(ROOT, path));
    if (sha256(bytes) !== hash) failures.push(`${path} is not the pinned file.`);
    return parseDenylist(bytes.toString("utf8"));
  };
  return {
    files: new Map([...pinned(DENYLIST_PATH, DENYLIST_SHA256), ...pinned(BLOUB_LIST_PATH, BLOUB_LIST_SHA256)]),
    pictures: new Map([
      ...pinned(PICTURES_PATH, PICTURES_SHA256),
      ...pinned(BLOUB_PICTURES_PATH, BLOUB_PICTURES_SHA256),
    ]),
  };
}

/** How a content is old art: as the file that is denylisted, or as another file with its picture. */
type ArtMatch = { kind: "file" | "picture"; art: string } | { kind: "unreadable" } | null;

function artMatch(bytes: Buffer, deny: Denylists): ArtMatch {
  const art = deny.files.get(sha256(bytes));
  if (art !== undefined) return { kind: "file", art };
  try {
    const picture = imageHash(bytes);
    const pictured = picture === null ? undefined : deny.pictures.get(picture);
    return pictured === undefined ? null : { kind: "picture", art: pictured };
  } catch {
    return { kind: "unreadable" };
  }
}

interface FileScan {
  whole: ArtMatch;
  inline: Exclude<ArtMatch, null>[];
  /** How often each shape or name is in the file name, the text and the decoded `data:` URIs. */
  shapes: Map<string, number>;
}

function scanFile(name: string, bytes: Buffer, isText: boolean, deny: Denylists): FileScan {
  // A file name is never read as a use of a colour token.
  const shapes = new Map<string, number>();
  for (const { id, pattern } of SIGNATURES) {
    const times = name.match(new RegExp(pattern.source, `${pattern.flags}g`))?.length ?? 0;
    if (times > 0) shapes.set(id, times);
  }
  const text = isText ? readDeep(bytes.toString("utf8"), MARKUP_FILE.test(name)) : null;
  if (text) addCounts(shapes, text.shapes);
  const inline = (text?.contents ?? []).flatMap((content) => artMatch(content, deny) ?? []);
  return { whole: artMatch(bytes, deny), inline, shapes };
}

const shapeFindings = (path: string, shapes: FileScan["shapes"]): string[] =>
  Array.from(shapes, ([id, times]) => `signature ${path} ${id} x${times}`);

const sourceMatch = (path: string, match: Exclude<ArtMatch, null>, inline: boolean): string => {
  if (match.kind === "unreadable") return `${path} (${inline ? "inline, " : ""}unreadable picture)`;
  if (match.kind === "file") return `${path} (${inline ? "inline " : ""}${match.art})`;
  return `${path} (${inline ? "inline, " : ""}same picture as ${match.art})`;
};

/**
 * For each file of an asset folder: `path (denylist path)` when it is denylisted, `path (same picture as …)` when its
 * picture is, the same for its `data:` URIs, and `signature <path> <id> x<count>` for each shape or name in its name
 * or its text. A file with no NUL byte is text.
 */
export function sourceFindings(files: readonly AssetFile[], deny: Denylists): string[] {
  return sorted(
    files
      .filter(({ path }) => inSourceFolder(path))
      .flatMap(({ path, bytes }) => {
        const scan = scanFile(basename(path), bytes, !bytes.includes(0), deny);
        return [
          ...(scan.whole ? [sourceMatch(path, scan.whole, false)] : []),
          ...scan.inline.map((match) => sourceMatch(path, match, true)),
          ...shapeFindings(path, scan.shapes),
        ];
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

const InputSchema = Schema.Record(Schema.String, Schema.String);
const BuildPartSchema = Schema.Struct({
  build: Schema.Struct({
    rollupOptions: Schema.Struct({
      input: InputSchema,
      output: Schema.optional(Schema.Struct({ entryFileNames: Schema.optional(Schema.String) })),
    }),
  }),
});
const decodeBuildConfig = Schema.decodeUnknownSync(
  Schema.Struct({ main: BuildPartSchema, preload: BuildPartSchema, renderer: BuildPartSchema }),
);

/** The files that `electron.vite.config.ts` builds from its entries, as paths in the build folder. */
export async function configuredEntries(): Promise<string[]> {
  // Loaded only for build mode: the config pulls in the build's plugins.
  const { default: configure } = await import("../electron.vite.config");
  const config = decodeBuildConfig(await configure({ command: "build", mode: "production" }));
  return sorted(
    (["main", "preload", "renderer"] as const).flatMap((area) => {
      const { input, output } = config[area].build.rollupOptions;
      return Object.entries(input).map(([name, from]) =>
        area === "renderer"
          ? `${area}/${basename(from)}`
          : `${area}/${(output?.entryFileNames ?? "[name].js").replace("[name]", name)}`,
      );
    }),
  );
}

const TAG = /<[a-z][^<>]*>/giu;
const REFERENCE = /\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/giu;
/** A scheme, a host or a place in the same page: nothing that the build has to hold. */
const ELSEWHERE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|$)/iu;

/** The files of the build that a page names, as paths in the build folder. */
function pageReferences(page: string, html: string): string[] {
  return Array.from(html.matchAll(TAG)).flatMap(([tag]) =>
    Array.from(tag.matchAll(REFERENCE), (match) => match[1] ?? match[2] ?? match[3] ?? "")
      .filter((value) => !ELSEWHERE.test(value))
      .map((value) => {
        const target = value.replace(/[?#].*$/u, "");
        return target.startsWith("/") ? posix.join("renderer", target) : posix.join(posix.dirname(page), target);
      }),
  );
}

/** What a build lacks: a configured entry, or a file that one of its pages names. A partial or a dev `out/` fails. */
export function missingBuildFiles(files: readonly AssetFile[], entries: readonly string[]): string[] {
  const paths = new Set(files.map((file) => file.path));
  const missing = entries.filter((entry) => !paths.has(entry));
  for (const { path, bytes } of files) {
    if (!path.startsWith("renderer/") || !path.endsWith(".html")) continue;
    const references = pageReferences(path, bytes.toString("utf8"));
    if (entries.includes(path) && !references.some((target) => target.endsWith(".js")))
      missing.push(`${path} (loads no script)`);
    missing.push(...references.filter((target) => !paths.has(target)).map((target) => `${target} (named by ${path})`));
  }
  return sorted(missing);
}

const TEXT_FILE = new Set([".js", ".cjs", ".mjs", ".css", ".html", ".svg"]);
/** A chunk or asset name that the build ends with a hash of its contents, which a finding leaves out. */
const HASHED_NAME = /^((?:renderer\/assets|main\/chunks|preload\/chunks)\/(?:.*\/)?[^/]+)-[\w-]{8}(\.[a-z0-9]+)$/iu;

const stableName = (path: string): string => path.replace(HASHED_NAME, "$1-*$2");

/**
 * `file <denylist path> x<count>` and `inline <denylist path> x<count>` for denylisted contents, as files or in `data:`
 * URIs; `image` and `inline-image` for the same picture in other contents; `unreadable <path> x<count>` for a picture
 * that cannot be read; and `signature <path> <id> x<count>` for a shape or name in a file name, a text file or a
 * decoded `data:` URI. A path leaves out the build's content hash, so a rebuild keeps the entry.
 */
export function builtFindings(files: readonly AssetFile[], deny: Denylists): string[] {
  const counted = new Map<string, number>();
  const count = (entry: string, times = 1) => counted.set(entry, (counted.get(entry) ?? 0) + times);
  for (const { path, bytes } of files) {
    const name = stableName(path);
    const scan = scanFile(basename(path), bytes, TEXT_FILE.has(extname(path)), deny);
    if (scan.whole)
      count(
        scan.whole.kind === "unreadable"
          ? `unreadable ${name}`
          : `${scan.whole.kind === "file" ? "file" : "image"} ${scan.whole.art}`,
      );
    for (const match of scan.inline)
      count(
        match.kind === "unreadable"
          ? `unreadable ${name}`
          : `${match.kind === "file" ? "inline" : "inline-image"} ${match.art}`,
      );
    for (const [id, times] of scan.shapes) count(`signature ${name} ${id}`, times);
  }
  return sorted(Array.from(counted, ([entry, times]) => `${entry} x${times}`));
}

const HeldSchema = Schema.Struct({
  file: Schema.String,
  /** The block's first line. */
  title: Schema.String,
  /** Of the whole block, as `heldBlock` reads it. */
  sha256: Schema.String,
  /** The review that decides about the block. */
  until: Schema.Literal("G1"),
  reason: Schema.String,
});

const AssetsManifestSchema = Schema.Struct({
  version: Schema.Literal(1),
  /** Blocks of legal text that stay until a review, each exactly as recorded. */
  held: Schema.Array(HeldSchema),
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
    throw new Error(
      `${ASSETS_MANIFEST_PATH} must hold version 1, the held blocks and the pending lists source, packages and built.`,
    );
  return manifest;
}

const NOTICE = "NOTICE";
/** The credit that the G1 legal read removed (ENG-354); it may not come back unrecorded. */
const HELD_NAME = "Blobatar";

/** Where each product's block starts. */
const BLOCK_START = "This product includes ";

/**
 * A block runs from its first line up to the next line that starts a product's block, or to the end of the file. Its
 * trailing blank lines are left out, and it ends with one line break. `null` when no line is that first line.
 */
export function heldBlock(content: string, title: string): string | null {
  const lines = content.split("\n");
  const start = lines.indexOf(title);
  if (start < 0) return null;
  const next = lines.findIndex((line, index) => index > start && line.startsWith(BLOCK_START));
  return `${lines
    .slice(start, next < 0 ? lines.length : next)
    .join("\n")
    .trimEnd()}\n`;
}

/**
 * Each recorded block is still there and whole, to the letter: a title left over without its copyright or licence text
 * would drop a credit unseen. `NOTICE` also names no held credit that no record covers.
 */
export function heldFailures(held: AssetsManifest["held"], read: (file: string) => string): string[] {
  const failures = held.flatMap((record) => {
    const block = heldBlock(read(record.file), record.title);
    if (block === null)
      return [
        `held: ${record.file} no longer holds the block recorded for ${record.until}, so take the record off: ${record.title}`,
      ];
    return sha256(Buffer.from(block)) === record.sha256
      ? []
      : [
          `held: ${record.file} has changed the block recorded for ${record.until}, which must stay as recorded until then: ${record.title}`,
        ];
  });
  if (
    read(NOTICE).includes(HELD_NAME) &&
    !held.some((record) => record.file === NOTICE && record.title.includes(HELD_NAME))
  )
    failures.push(`held: ${NOTICE} names ${HELD_NAME} and no record holds the block.`);
  return failures;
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

/** The picture hash of each PNG and WebP of the Designer's list, read from a revision that still holds them. */
export function pictureDenylist(revision: string): string {
  const lines = readFileSync(join(ROOT, DENYLIST_PATH), "utf8").split("\n");
  return lines
    .filter((line) => /\.(?:png|webp)$/u.test(line))
    .map((line) => {
      const [hash = "", path = ""] = line.split("  ");
      const shown = spawnSync("git", ["show", `${revision}:${path}`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
      if (shown.status !== 0 || sha256(shown.stdout) !== hash)
        throw new Error(`${revision} does not hold the denylisted ${path}.`);
      const picture = imageHash(shown.stdout);
      if (picture === null) throw new Error(`${path} is not a PNG or a WebP.`);
      return `${picture}  ${path}\n`;
    })
    .join("");
}

export async function runAssetCheck(options: { built: string | null; final: boolean }): Promise<AssetRun> {
  const failures: string[] = [];
  const deny = readDenylists(failures);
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
  failures.push(...heldFailures(manifest.held, (path) => readFileSync(join(ROOT, path), "utf8")));
  failures.push(...assetVerdict("source", source, manifest.pending.source, options.final));
  failures.push(...assetVerdict("packages", packages, manifest.pending.packages, options.final));
  let built: string[] | null = null;
  if (options.built !== null) {
    const directory = resolve(options.built);
    const files = existsSync(directory) ? builtFiles(directory) : [];
    const missing = missingBuildFiles(files, await configuredEntries());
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
  const picturesAt = argv.indexOf("--print-pictures");
  if (picturesAt >= 0) {
    process.stdout.write(pictureDenylist(argv[picturesAt + 1] ?? ""));
    process.exit(0);
  }
  const run = await runAssetCheck({ built, final: argv.includes("--final") });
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
