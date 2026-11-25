import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { Schema } from "effect";
import { TRANSLATED_LOCALES } from "../packages/i18n/src/locale";

/**
 * T10 (BRAND-1): the product is called E6 Code. This check finds every place that still shows the name OpenBot, in the
 * catalog values of all locales, in the user-visible strings of the code, in the renderer pages and in the shipped
 * notice files, and passes only when each hit is listed in `e6-brand-manifest.json` exactly.
 *
 * The manifest holds no patterns. An allowed hit is a catalog key with the exact identifier tokens that may stay in it,
 * or a file with the exact string and its count. While the locales are renamed in stages, a per-locale and per-file
 * ledger lists how many hits are still to change; any difference, up or down, fails, so progress is always recorded.
 * `--final` also fails while the ledger is not empty. A diagnostic names the locale, the file and the key, never the
 * text that was read.
 */

export const ROOT = resolve(import.meta.dirname, "..");
export const MANIFEST_PATH = join(ROOT, "scripts/e6-brand-manifest.json");
export const CATALOG_ROOT = "packages/i18n/src/messages";
/** The forms that show the old name: the name in any case, with or without a space, a dash or an underscore. */
const FORM = /[Oo][Pp][Ee][Nn][\s_-]?[Bb][Oo][Tt](?![a-z])/gu;
export const APP_NAME_PLACES_FORMS = ["E6 Code 2"] as const;
const AGGREGATORS = new Set(["index.ts", "mobile.ts", "source.ts", "shared.ts"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "out", ".openbot-build", ".git", ".storybook"]);
const TEST_FILE = /(\.test\.tsx?|\.dom\.test\.ts|\.d\.ts|\.stories\.tsx)$/u;
const CLASSES = ["c-license", "d-ident", "f-functional", "b-url", "h-handle", "a-name", "b-service"] as const;

export function countForms(text: string): number {
  return text.match(FORM)?.length ?? 0;
}

/** Takes the allowed tokens out of a text, literally, and says how many of each it found. */
export function removeTokens(
  text: string,
  tokens: Readonly<Record<string, number>> | undefined,
): { rest: string; found: Record<string, number> } {
  const found: Record<string, number> = {};
  let rest = text;
  for (const token of Object.keys(tokens ?? {})) {
    const parts = rest.split(token);
    found[token] = parts.length - 1;
    rest = parts.join(" ");
  }
  return { rest, found };
}

const CountMap = Schema.Record(Schema.String, Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1))));
const Text = Schema.String.pipe(Schema.check(Schema.isNonEmpty()));
const ClassName = Schema.Literals(CLASSES);

/** The manifest: exact fields only (a field that is not listed here is refused), a reason for every entry. */
export const BrandManifestSchema = Schema.Struct({
  version: Schema.Literal(1),
  locales: Schema.Array(Text),
  scannedRoots: Schema.Array(Schema.Struct({ path: Text, extensions: Schema.Array(Text) })),
  plainFiles: Schema.optional(Schema.Array(Text)),
  excludedRoots: Schema.Array(Schema.Struct({ path: Text, reason: Text, issue: Text })),
  classifiedParents: Schema.Array(Text),
  appNameKeys: Schema.Array(Text),
  allowedCatalog: Schema.Array(Schema.Struct({ key: Text, tokens: CountMap, class: ClassName, reason: Text })),
  allowedCode: Schema.Array(
    Schema.Struct({
      file: Text,
      /** The exact string; or, for a long string, its hash and its first characters (both are checked). */
      text: Schema.optional(Text),
      textSha256: Schema.optional(Text),
      textStart: Schema.optional(Text),
      count: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1))),
      class: ClassName,
      reason: Text,
    }),
  ),
  pendingCatalog: Schema.Record(Schema.String, CountMap),
  pendingCode: CountMap,
  pendingPlain: Schema.optional(CountMap),
  pendingAppName: Schema.Record(Schema.String, Schema.Array(Text)),
  license: Schema.Struct({
    licenseSha256: Text,
    requiredNoticeLines: Schema.Array(Text),
    noticeAttributionLines: Schema.Array(Schema.String),
    noticeDerivationLine: Text,
    packagedFiles: Schema.Array(Text),
  }),
});
export type BrandManifest = typeof BrandManifestSchema.Type;

export interface Verdict {
  failures: string[];
}

const keyList = (keys: readonly string[]): string => {
  const shown = [...new Set(keys)].slice(0, 6).join(", ");
  return keys.length > 6 ? `${shown}, and ${new Set(keys).size - 6} more` : shown;
};

// ---------------------------------------------------------------------------------------------------------------
// The manifest

const decodeManifest = Schema.decodeUnknownExit(BrandManifestSchema, { onExcessProperty: "error" });

/** The shape of the manifest, the 15 locales and the absence of duplicates. */
export function manifestVerdict(raw: unknown, locales: readonly string[]): Verdict {
  const exit = decodeManifest(raw);
  if (exit._tag === "Failure") {
    const message = String(
      exit.cause.reasons.map((reason) => (reason._tag === "Fail" ? String(reason.error) : "")).join("\n"),
    );
    return {
      failures: [
        `The manifest is not valid (unknown field, missing reason or wrong type): ${message.split("\n").slice(0, 4).join(" ")}`,
      ],
    };
  }
  const m = exit.value;
  const failures: string[] = [];
  if (JSON.stringify(m.locales) !== JSON.stringify(locales))
    failures.push(`The manifest locales differ from the app's ${locales.length} locales.`);
  const seen = new Set<string>();
  const dup = (id: string) => {
    if (seen.has(id)) failures.push(`The manifest has a duplicate entry ${id}.`);
    seen.add(id);
  };
  for (const root of m.scannedRoots) dup(`root:${root.path}`);
  for (const root of m.excludedRoots) dup(`excluded:${root.path}`);
  for (const entry of m.allowedCatalog) dup(`catalog:${entry.key}`);
  for (const entry of m.allowedCode) {
    const byText = entry.text !== undefined;
    const byHash = entry.textSha256 !== undefined && entry.textStart !== undefined;
    if (
      byText === byHash ||
      (!byText && !byHash) ||
      (byText && (entry.textSha256 !== undefined || entry.textStart !== undefined))
    )
      failures.push(`The manifest entry for ${entry.file} needs a text, or a text hash with its start, and not both.`);
    dup(`code:${entry.file}\u0000${entry.text ?? entry.textSha256}`);
  }
  return { failures };
}

// ---------------------------------------------------------------------------------------------------------------
// The catalogs

export interface CatalogLeaf {
  locale: string;
  file: string;
  key: string;
  /** "" for a string, "one" or "other" for a plural form. */
  leaf: string;
  value: string;
}

/** What a catalog file exports: a string, or the plural forms of a string, for each key. */
const MessageFile = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
);
type MessageFileValue = typeof MessageFile.Type;
const decodeMessageFile = Schema.decodeUnknownExit(MessageFile);

export function flattenMessages(locale: string, file: string, messages: MessageFileValue): CatalogLeaf[] {
  const leaves: CatalogLeaf[] = [];
  for (const [key, value] of Object.entries(messages)) {
    if (typeof value === "string") leaves.push({ locale, file, key, leaf: "", value });
    else for (const [form, text] of Object.entries(value)) leaves.push({ locale, file, key, leaf: form, value: text });
  }
  return leaves;
}

function ledgerFailures(
  label: string,
  actual: ReadonlyMap<string, number>,
  expected: Readonly<Record<string, number>>,
  keysOf?: (file: string) => string[],
): string[] {
  const failures: string[] = [];
  for (const name of new Set([...actual.keys(), ...Object.keys(expected)])) {
    const have = actual.get(name) ?? 0;
    const listed = expected[name] ?? 0;
    if (have === listed) continue;
    const where = keysOf ? ` (${keyList(keysOf(name))})` : "";
    if (listed === 0) failures.push(`${label} ${name}: ${have} hits are not listed${where}.`);
    else if (have === 0) failures.push(`${label} ${name}: the ledger lists ${listed} but none is left (stale entry).`);
    else failures.push(`${label} ${name}: ${have} hits, the ledger lists ${listed} (mismatch).`);
  }
  return failures;
}

export function catalogVerdict(
  leaves: readonly CatalogLeaf[],
  manifest: BrandManifest,
): Verdict & {
  report: Record<string, { values: number; hits: number }>;
} {
  const failures: string[] = [];
  const report: Record<string, { values: number; hits: number }> = {};
  const byLocale = new Map<string, CatalogLeaf[]>();
  for (const leaf of leaves) byLocale.set(leaf.locale, [...(byLocale.get(leaf.locale) ?? []), leaf]);
  const english = new Set((byLocale.get("en") ?? []).map((leaf) => leaf.key));
  const allowed = new Map(manifest.allowedCatalog.map((entry) => [entry.key, entry]));
  if ((Object.keys(manifest.pendingCatalog.en ?? {}).length ?? 0) > 0)
    failures.push("The source locale (en) cannot have pending hits: it must be clean.");

  const tokenCounts = new Map<string, Map<string, Record<string, number>>>();
  const appKeys = new Map<string, Set<string>>();
  const heldKeys = new Map<string, Set<string>>();
  const expectedApp = new Set(manifest.appNameKeys);

  for (const locale of manifest.locales) {
    const own = byLocale.get(locale) ?? [];
    if (own.length === 0) {
      failures.push(`Catalog of ${locale}: the scan read nothing.`);
      continue;
    }
    const hitsByFile = new Map<string, number>();
    const hitKeysByFile = new Map<string, string[]>();
    const held = new Set<string>();
    const withAppName = new Set<string>();
    let hits = 0;
    for (const leaf of own) {
      held.add(leaf.key);
      if (locale !== "en" && !english.has(leaf.key))
        failures.push(`Catalog of ${locale} ${leaf.file}: key ${leaf.key} is in ${locale} but not in English.`);
      if (APP_NAME_PLACES_FORMS.some((form) => leaf.value.includes(form))) withAppName.add(leaf.key);
      const entry = allowed.get(leaf.key);
      const { rest, found } = removeTokens(leaf.value, entry?.tokens);
      if (entry) {
        const perKey = tokenCounts.get(locale) ?? new Map<string, Record<string, number>>();
        const sum = perKey.get(leaf.key) ?? {};
        for (const [token, n] of Object.entries(found)) sum[token] = (sum[token] ?? 0) + n;
        perKey.set(leaf.key, sum);
        tokenCounts.set(locale, perKey);
      }
      const n = countForms(rest);
      if (n > 0) {
        hits += n;
        hitsByFile.set(leaf.file, (hitsByFile.get(leaf.file) ?? 0) + n);
        hitKeysByFile.set(leaf.file, [...(hitKeysByFile.get(leaf.file) ?? []), leaf.key]);
      }
    }
    report[locale] = { values: own.length, hits };
    heldKeys.set(locale, held);
    appKeys.set(locale, withAppName);
    failures.push(
      ...ledgerFailures(
        `Catalog of ${locale}`,
        hitsByFile,
        manifest.pendingCatalog[locale] ?? {},
        (file) => hitKeysByFile.get(file) ?? [],
      ),
    );
  }

  for (const entry of manifest.allowedCatalog) {
    let holders = 0;
    for (const locale of manifest.locales) {
      if (!heldKeys.get(locale)?.has(entry.key)) continue;
      holders += 1;
      const sum = tokenCounts.get(locale)?.get(entry.key) ?? {};
      for (const [token, expected] of Object.entries(entry.tokens))
        if ((sum[token] ?? 0) !== expected)
          failures.push(
            `Catalog of ${locale}: allowed key ${entry.key} holds the token ${token} ${sum[token] ?? 0} times, the manifest lists ${expected} (mismatch).`,
          );
    }
    if (holders === 0) failures.push(`The allowed key ${entry.key} is in no catalog (stale entry).`);
  }

  for (const locale of manifest.locales) {
    const have = appKeys.get(locale);
    const held = heldKeys.get(locale);
    if (!have || !held) continue;
    const pending = new Set(manifest.pendingAppName[locale] ?? []);
    for (const key of have)
      if (!expectedApp.has(key) && !pending.has(key))
        failures.push(`Catalog of ${locale}: key ${key} shows E6 Code 2 but is not an app-name place.`);
    for (const key of expectedApp)
      if (held.has(key) && !have.has(key) && !pending.has(key))
        failures.push(`Catalog of ${locale}: app-name place ${key} does not show E6 Code 2.`);
    for (const key of pending) {
      const deviates = expectedApp.has(key) ? held.has(key) && !have.has(key) : have.has(key);
      if (!deviates) failures.push(`Catalog of ${locale}: the pending app-name exception ${key} is stale.`);
    }
  }
  return { failures, report };
}

// ---------------------------------------------------------------------------------------------------------------
// Strings of code

type Loader = "ts" | "tsx" | "js";

const TRANSPILE_PROGRAM =
  'const t=new Bun.Transpiler({loader:process.env.BRAND_LOADER,tsconfig:{compilerOptions:{jsx:"react-jsx"}}});process.stdout.write(t.transformSync(await Bun.stdin.text()));';

async function transpile(source: string, loader: Loader): Promise<string> {
  const bun = await import("bun").catch(() => null);
  if (bun)
    return new bun.Transpiler({ loader, tsconfig: { compilerOptions: { jsx: "react-jsx" } } }).transformSync(source);
  const run = spawnSync("bun", ["-e", TRANSPILE_PROGRAM], {
    input: source,
    encoding: "utf8",
    env: { ...process.env, BRAND_LOADER: loader },
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(run.stderr.split("\n")[0] ?? "bun could not transpile the file");
  return run.stdout;
}

const REGEX_BEFORE = new Set([
  "",
  "(",
  ",",
  "=",
  ":",
  "[",
  "!",
  "&",
  "|",
  "?",
  "{",
  "}",
  ";",
  "+",
  "-",
  "*",
  "%",
  "<",
  ">",
  "~",
  "^",
  "return",
  "typeof",
  "case",
  "do",
  "else",
  "in",
  "of",
  "void",
  "throw",
  "new",
  "delete",
  "yield",
  "await",
]);

/** The string values, and the static parts of template strings, of plain JavaScript. */
export function lexStrings(js: string): string[] {
  const out: string[] = [];
  const n = js.length;
  let i = 0;

  const readEscape = (): string => {
    const c = js[i + 1] ?? "";
    i += 2;
    switch (c) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case "b":
        return "\b";
      case "f":
        return "\f";
      case "v":
        return "\v";
      case "0":
        return "\0";
      case "\n":
        return "";
      case "x": {
        const code = Number.parseInt(js.slice(i, i + 2), 16);
        i += 2;
        return String.fromCharCode(code);
      }
      case "u": {
        if (js[i] === "{") {
          const end = js.indexOf("}", i);
          const code = Number.parseInt(js.slice(i + 1, end), 16);
          i = end + 1;
          return String.fromCodePoint(code);
        }
        const code = Number.parseInt(js.slice(i, i + 4), 16);
        i += 4;
        return String.fromCharCode(code);
      }
      default:
        return c;
    }
  };

  const readString = (quote: string): string => {
    i += 1;
    let value = "";
    while (i < n && js[i] !== quote) {
      if (js[i] === "\\") value += readEscape();
      else value += js[i++];
    }
    i += 1;
    return value;
  };

  const readTemplate = (): void => {
    i += 1;
    let chunk = "";
    while (i < n) {
      const c = js[i];
      if (c === "\\") chunk += readEscape();
      else if (c === "`") {
        if (chunk) out.push(chunk);
        i += 1;
        return;
      } else if (c === "$" && js[i + 1] === "{") {
        if (chunk) out.push(chunk);
        chunk = "";
        i += 2;
        lexCode(true);
      } else chunk += js[i++];
    }
  };

  const skipRegex = (): void => {
    i += 1;
    let inClass = false;
    while (i < n) {
      const c = js[i];
      if (c === "\\") i += 2;
      else if (c === "[") {
        inClass = true;
        i += 1;
      } else if (c === "]") {
        inClass = false;
        i += 1;
      } else if (c === "/" && !inClass) {
        i += 1;
        break;
      } else i += 1;
    }
    while (i < n && /[a-z]/u.test(js[i] ?? "")) i += 1;
  };

  function lexCode(untilBrace: boolean): void {
    let depth = 0;
    let prev = "";
    let prev2 = "";
    const push = (token: string) => {
      prev2 = prev;
      prev = token;
    };
    while (i < n) {
      const c = js[i] ?? "";
      if (/\s/u.test(c)) {
        i += 1;
      } else if (c === "/" && js[i + 1] === "/") {
        while (i < n && js[i] !== "\n") i += 1;
      } else if (c === "/" && js[i + 1] === "*") {
        const end = js.indexOf("*/", i + 2);
        i = end === -1 ? n : end + 2;
      } else if (c === '"' || c === "'") {
        const value = readString(c);
        const specifier =
          prev === "from" || prev === "import" || (prev === "(" && (prev2 === "import" || prev2 === "require"));
        if (!specifier) out.push(value);
        push("str");
      } else if (c === "`") {
        readTemplate();
        push("tpl");
      } else if (c === "/") {
        if (REGEX_BEFORE.has(prev)) {
          skipRegex();
          push("re");
        } else {
          i += 1;
          push("/");
        }
      } else if (c === "{") {
        depth += 1;
        i += 1;
        push("{");
      } else if (c === "}") {
        if (untilBrace && depth === 0) {
          i += 1;
          return;
        }
        depth -= 1;
        i += 1;
        push("}");
      } else if (/[\p{L}\p{N}_$]/u.test(c)) {
        let word = "";
        while (i < n && /[\p{L}\p{N}_$]/u.test(js[i] ?? "")) word += js[i++];
        push(word);
      } else {
        i += 1;
        push(c);
      }
    }
  }

  lexCode(false);
  return out;
}

const loaderOf = (file: string): Loader =>
  file.endsWith(".tsx") ? "tsx" : /\.(mjs|js|cjs)$/u.test(file) ? "js" : "ts";

/** The user-visible strings of a source file: strings, template text and JSX text; no comments, types or imports. */
export async function extractStrings(source: string, file: string): Promise<string[]> {
  return lexStrings(await transpile(source, loaderOf(file)));
}

type AllowedCode = BrandManifest["allowedCode"][number];

/** Whether an allowed-code entry names exactly this string. */
function allowsString(entry: AllowedCode, text: string): boolean {
  if (entry.text !== undefined) return text === entry.text;
  return (
    createHash("sha256").update(text).digest("hex") === entry.textSha256 && text.startsWith(entry.textStart ?? "\u0000")
  );
}

export function codeVerdict(strings: Readonly<Record<string, readonly string[]>>, manifest: BrandManifest): Verdict {
  const failures: string[] = [];
  const files = Object.keys(strings);
  if (files.length === 0) return { failures: ["Code strings: the scan read nothing."] };
  const hits = new Map<string, number>();
  const allowedByFile = new Map<string, BrandManifest["allowedCode"]>();
  for (const entry of manifest.allowedCode)
    allowedByFile.set(entry.file, [...(allowedByFile.get(entry.file) ?? []), entry]);
  for (const file of files) {
    const entries = allowedByFile.get(file) ?? [];
    let count = 0;
    for (const text of strings[file] ?? [])
      if (!entries.some((entry) => allowsString(entry, text))) count += countForms(text);
    if (count > 0) hits.set(file, count);
    for (const entry of entries) {
      const actual = (strings[file] ?? []).filter((text) => allowsString(entry, text)).length;
      if (actual === 0) failures.push(`Code ${file}: an allowed string is not in the file any more (stale entry).`);
      else if (actual !== entry.count)
        failures.push(
          `Code ${file}: an allowed string appears ${actual} times, the manifest lists ${entry.count} (mismatch).`,
        );
    }
  }
  for (const [file] of allowedByFile)
    if (!(file in strings)) failures.push(`Code ${file}: the allowed file is not scanned (stale entry).`);
  failures.push(...ledgerFailures("Code", hits, manifest.pendingCode));
  return { failures };
}

export function plainVerdict(texts: Readonly<Record<string, string>>, manifest: BrandManifest): Verdict {
  const hits = new Map<string, number>();
  for (const [file, text] of Object.entries(texts)) {
    const count = countForms(text.replace(/<!--[\s\S]*?-->/gu, ""));
    if (count > 0) hits.set(file, count);
  }
  return { failures: ledgerFailures("Page or config", hits, manifest.pendingPlain ?? {}) };
}

// ---------------------------------------------------------------------------------------------------------------
// Roots

const covers = (outer: string, inner: string): boolean => outer === inner || inner.startsWith(`${outer}/`);

export function rootsVerdict(children: Readonly<Record<string, readonly string[]>>, manifest: BrandManifest): Verdict {
  const failures: string[] = [];
  const scanned = manifest.scannedRoots.map((root) => root.path);
  const excluded = manifest.excludedRoots.map((root) => root.path);
  for (const path of scanned) if (excluded.includes(path)) failures.push(`Root ${path} is both scanned and excluded.`);
  for (const parent of manifest.classifiedParents)
    for (const child of children[parent] ?? []) {
      const path = `${parent}/${child}`;
      const classified = [...scanned, ...excluded].some((root) => covers(path, root) || covers(root, path));
      if (!classified) failures.push(`Root ${path} is neither scanned nor excluded (unclassified).`);
    }
  return { failures };
}

// ---------------------------------------------------------------------------------------------------------------
// License and notices (LIC-1)

export function licenseVerdict(
  files: { license: string; notice: string; builder: string },
  manifest: BrandManifest,
): Verdict {
  const failures: string[] = [];
  const m = manifest.license;
  if (createHash("sha256").update(files.license).digest("hex") !== m.licenseSha256)
    failures.push("LICENSE: the license text changed (its hash differs); the license terms stay as they are.");
  const licenseLines = new Set(files.license.split("\n"));
  for (const line of m.requiredNoticeLines)
    if (!licenseLines.has(line)) failures.push("LICENSE: a Required Notice line is missing or changed.");
  const notice = files.notice.split("\n");
  m.noticeAttributionLines.forEach((line, index) => {
    if (notice[index] !== line) failures.push(`NOTICE: the attribution block changed at line ${index + 1}.`);
  });
  if (notice.filter((line) => line === m.noticeDerivationLine).length !== 1)
    failures.push("NOTICE: the derivation line is missing, changed or repeated.");
  notice.forEach((line, index) => {
    const keep = index < m.noticeAttributionLines.length || line === m.noticeDerivationLine;
    if (!keep && countForms(line) > 0) failures.push(`NOTICE line ${index + 1} still shows the old name.`);
  });
  const listed = /^files:\n((?:[ ]{2}- .*\n)+)/mu.exec(files.builder)?.[1] ?? "";
  const packaged = new Set(listed.split("\n").map((line) => line.replace(/^[ ]{2}- /u, "").trim()));
  for (const name of m.packagedFiles)
    if (!packaged.has(name)) failures.push(`electron-builder.yml: ${name} is no longer packaged.`);
  return { failures };
}

// ---------------------------------------------------------------------------------------------------------------
// Reading the tree

function walk(dir: string, accept: (path: string) => boolean, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, accept, out);
    else if (accept(path)) out.push(path);
  }
  return out;
}

const rel = (path: string): string => relative(ROOT, path).split("\\").join("/");

export function listScannedFiles(manifest: BrandManifest): { code: string[]; plain: string[] } {
  const excluded = manifest.excludedRoots.map((root) => root.path);
  const code: string[] = [];
  const plain: string[] = [];
  for (const root of manifest.scannedRoots) {
    const files = walk(join(ROOT, root.path), (path) => {
      const name = rel(path);
      return root.extensions.some((ext) => name.endsWith(ext)) && !TEST_FILE.test(name);
    });
    for (const file of files) {
      const name = rel(file);
      if (excluded.some((path) => covers(path, name))) continue;
      (name.endsWith(".html") ? plain : code).push(name);
    }
  }
  for (const file of manifest.plainFiles ?? []) plain.push(file);
  return { code: [...new Set(code)].sort(), plain: [...new Set(plain)].sort() };
}

export async function readCatalogLeaves(
  locales: readonly string[],
): Promise<{ leaves: CatalogLeaf[]; problems: string[] }> {
  const leaves: CatalogLeaf[] = [];
  const problems: string[] = [];
  for (const locale of locales) {
    const base = join(ROOT, CATALOG_ROOT, locale);
    for (const file of walk(base, (path) => path.endsWith(".ts") && !AGGREGATORS.has(path.slice(base.length + 1)))) {
      const name = file.slice(base.length + 1);
      const module = await import(file);
      const exit = decodeMessageFile(module.messages);
      if (exit._tag === "Success") leaves.push(...flattenMessages(locale, name, exit.value));
      else problems.push(`Catalog of ${locale} ${name}: the file does not export messages of strings.`);
    }
  }
  return { leaves, problems };
}

function childDirectories(parent: string): string[] {
  const dir = join(ROOT, parent);
  return existsSync(dir)
    ? readdirSync(dir).filter((name) => !SKIP_DIRS.has(name) && statSync(join(dir, name)).isDirectory())
    : [];
}

export interface Ledgers {
  pendingCatalog: Record<string, Record<string, number>>;
  pendingCode: Record<string, number>;
  pendingPlain: Record<string, number>;
  pendingAppName: Record<string, string[]>;
}

/** The ledgers that would make the current tree exact. Read-only: a person pastes them into the manifest. */
export function computeLedgers(
  leaves: readonly CatalogLeaf[],
  strings: Readonly<Record<string, readonly string[]>>,
  plain: Readonly<Record<string, string>>,
  manifest: BrandManifest,
): Ledgers {
  const allowed = new Map(manifest.allowedCatalog.map((entry) => [entry.key, entry]));
  const pendingCatalog: Ledgers["pendingCatalog"] = {};
  const pendingAppName: Ledgers["pendingAppName"] = {};
  const expectedApp = new Set(manifest.appNameKeys);
  const heldApp = new Map<string, Set<string>>();
  const held = new Map<string, Set<string>>();
  for (const leaf of leaves) {
    const { rest } = removeTokens(leaf.value, allowed.get(leaf.key)?.tokens);
    const n = countForms(rest);
    if (leaf.locale !== "en" && n > 0) {
      const files = pendingCatalog[leaf.locale] ?? {};
      files[leaf.file] = (files[leaf.file] ?? 0) + n;
      pendingCatalog[leaf.locale] = files;
    }
    held.set(leaf.locale, (held.get(leaf.locale) ?? new Set()).add(leaf.key));
    if (APP_NAME_PLACES_FORMS.some((form) => leaf.value.includes(form)))
      heldApp.set(leaf.locale, (heldApp.get(leaf.locale) ?? new Set()).add(leaf.key));
  }
  for (const locale of manifest.locales) {
    if (locale === "en") continue;
    const have = heldApp.get(locale) ?? new Set<string>();
    const keys = new Set<string>();
    for (const key of have) if (!expectedApp.has(key)) keys.add(key);
    for (const key of expectedApp) if (held.get(locale)?.has(key) && !have.has(key)) keys.add(key);
    if (keys.size > 0) pendingAppName[locale] = [...keys].sort();
  }
  const pendingCode: Record<string, number> = {};
  for (const [file, list] of Object.entries(strings)) {
    const entries = manifest.allowedCode.filter((entry) => entry.file === file);
    let count = 0;
    for (const text of list) if (!entries.some((entry) => allowsString(entry, text))) count += countForms(text);
    if (count > 0) pendingCode[file] = count;
  }
  const pendingPlain: Record<string, number> = {};
  for (const [file, text] of Object.entries(plain)) {
    const count = countForms(text.replace(/<!--[\s\S]*?-->/gu, ""));
    if (count > 0) pendingPlain[file] = count;
  }
  return { pendingCatalog, pendingCode, pendingPlain, pendingAppName };
}

export interface BrandRun {
  failures: string[];
  summary: string[];
  ledgers: Ledgers;
  pendingCount: number;
}

export async function runBrandCheck(manifest: BrandManifest): Promise<BrandRun> {
  const failures: string[] = [];
  const shape = manifestVerdict(manifest, TRANSLATED_LOCALES);
  failures.push(...shape.failures);

  const read = await readCatalogLeaves(manifest.locales);
  failures.push(...read.problems);
  const leaves = read.leaves;
  const catalogs = catalogVerdict(leaves, manifest);
  failures.push(...catalogs.failures);

  const { code, plain } = listScannedFiles(manifest);
  const strings: Record<string, string[]> = {};
  for (const file of code) {
    try {
      strings[file] = await extractStrings(readFileSync(join(ROOT, file), "utf8"), file);
    } catch (error) {
      failures.push(
        `Code ${file}: the file could not be read as source (${error instanceof Error ? error.message : "error"}).`,
      );
    }
  }
  failures.push(...codeVerdict(strings, manifest).failures);
  const plainTexts: Record<string, string> = {};
  for (const file of plain) plainTexts[file] = readFileSync(join(ROOT, file), "utf8");
  failures.push(...plainVerdict(plainTexts, manifest).failures);

  const children: Record<string, string[]> = {};
  for (const parent of manifest.classifiedParents) children[parent] = childDirectories(parent);
  failures.push(...rootsVerdict(children, manifest).failures);
  for (const root of manifest.excludedRoots)
    if (!existsSync(join(ROOT, root.path))) failures.push(`Excluded root ${root.path} does not exist (stale entry).`);

  failures.push(
    ...licenseVerdict(
      {
        license: readFileSync(join(ROOT, "LICENSE"), "utf8"),
        notice: readFileSync(join(ROOT, "NOTICE"), "utf8"),
        builder: readFileSync(join(ROOT, "electron-builder.yml"), "utf8"),
      },
      manifest,
    ).failures,
  );

  const ledgers = computeLedgers(leaves, strings, plainTexts, manifest);
  const pendingCount =
    Object.values(manifest.pendingCatalog).reduce(
      (sum, files) => sum + Object.values(files).reduce((a, b) => a + b, 0),
      0,
    ) +
    Object.values(manifest.pendingCode).reduce((a, b) => a + b, 0) +
    Object.values(manifest.pendingPlain ?? {}).reduce((a, b) => a + b, 0) +
    Object.values(manifest.pendingAppName).reduce((sum, keys) => sum + keys.length, 0);
  const summary = [
    `Catalogs: ${manifest.locales.length} locales, ${leaves.length} values read, ${Object.values(catalogs.report).reduce((a, r) => a + r.hits, 0)} hits.`,
    `Code: ${code.length} files and ${plain.length} pages or configs read.`,
    `Pending (still to rename): ${pendingCount}.`,
  ];
  return { failures, summary, ledgers, pendingCount };
}

async function main(argv: readonly string[]) {
  const text = readFileSync(MANIFEST_PATH, "utf8");
  const exit = decodeManifest(JSON.parse(text));
  if (exit._tag === "Failure") {
    process.stdout.write(`FAILED:\n- ${manifestVerdict(JSON.parse(text), TRANSLATED_LOCALES).failures.join("\n- ")}\n`);
    return 1;
  }
  const run = await runBrandCheck(exit.value);
  if (argv.includes("--print-ledger")) {
    process.stdout.write(`${JSON.stringify(run.ledgers, null, 1)}\n`);
    return 0;
  }
  const failures = [...run.failures];
  if (argv.includes("--final") && run.pendingCount > 0)
    failures.push(`The ledger is not empty: ${run.pendingCount} hits are still to rename.`);
  for (const line of run.summary) process.stdout.write(`${line}\n`);
  if (failures.length > 0) {
    process.stdout.write(
      `FAILED, ${failures.length} problems:\n${failures.map((failure) => `- ${failure}`).join("\n")}\n`,
    );
    return 1;
  }
  process.stdout.write(
    `PASSED${run.pendingCount > 0 ? ` (with ${run.pendingCount} pending; run with --final for the release)` : ""}.\n`,
  );
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
