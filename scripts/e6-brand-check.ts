import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import ts from "@typescript/typescript6";
import { Schema } from "effect";
import { appTranslation } from "../packages/i18n/src/app-catalogs";
import { TRANSLATED_LOCALES, type TranslatedLocale } from "../packages/i18n/src/locale";
import { mobileCatalog } from "../packages/i18n/src/mobile-catalogs";
import { sourceTranslation } from "../packages/i18n/src/source-catalogs";

/**
 * T10 (BRAND-1): the product is called E6 Code. This check finds every place that still shows the name OpenBot, in the
 * effective catalogs of all locales (as the app loads them), in the user-visible strings of the code (read with the
 * TypeScript parser), in the renderer pages (parsed, entities decoded) and in the shipped notice files, and passes
 * only when each hit is listed in `e6-brand-manifest.json` exactly.
 *
 * The manifest holds no patterns. An allowed hit is a catalog key with the exact identifier tokens that may stay in
 * it, or a file with the exact string and its count. While the locales are renamed in stages, the temporary ledgers
 * list each remaining hit exactly (locale, key and plural form with a count; file, exact string and a count), so a hit
 * that is replaced by another one, a changed string and a new string all fail. `--final` also fails while a ledger is
 * not empty. A diagnostic names the locale, the key or the file, never the text that was read.
 */

/** The part of jsdom this check uses (the package ships no types). */
interface PageNode {
  readonly nodeType: number;
  readonly textContent: string | null;
  readonly childNodes: ArrayLike<PageNode>;
  readonly attributes?: ArrayLike<{ readonly value: string }>;
}
interface TextArea {
  innerHTML: string;
  readonly value: string;
}
interface PageDocument extends PageNode {
  createElement(tag: "textarea"): TextArea;
}
type PageDom = new (html: string) => { readonly window: { readonly document: PageDocument } };
const { JSDOM }: { JSDOM: PageDom } = createRequire(import.meta.url)("jsdom");

export const ROOT = resolve(import.meta.dirname, "..");
export const MANIFEST_PATH = join(ROOT, "scripts/e6-brand-manifest.json");
/**
 * The forms that show the old name (the text is normalised to NFKC first, so fullwidth and other compatibility forms count): the name in any case written together, with whatever is attached before or after
 * it (a case ending such as Polish OpenBota, a suffix, a compound); and the name written apart with a space, a dash or
 * an underscore or any Unicode dash, when it ends there or is written with capitals (so "open bottle" is not a hit, "Open Bota" is).
 * Identifiers that stay are listed by exact token in the manifest, never matched here.
 */
const SEP = String.raw`[\s_\p{Pd}\u00ad\u200b-\u200d\u2060]`;
const FORM = new RegExp(
  [
    "[Oo][Pp][Ee][Nn][Bb][Oo][Tt]",
    `[Oo][Pp][Ee][Nn]${SEP}+[Bb][Oo][Tt](?!\\p{L})`,
    `Open${SEP}+Bot`,
    `OPEN${SEP}+BOT`,
  ].join("|"),
  "gu",
);
export const APP_NAME_PLACES_FORMS = ["E6 Code 2"] as const;
const SKIP_DIRS = new Set(["node_modules", "dist", "out", ".openbot-build", ".git", ".storybook"]);
const TEST_FILE = /(\.test\.tsx?|\.dom\.test\.ts|\.d\.ts|\.stories\.tsx)$/u;
const CLASSES = ["c-license", "d-ident", "f-functional", "b-url", "h-handle", "a-name", "b-service"] as const;

export function countForms(text: string): number {
  return text.normalize("NFKC").match(FORM)?.length ?? 0;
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

const Count = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1)));
const CountMap = Schema.Record(Schema.String, Count);
const Text = Schema.String.pipe(Schema.check(Schema.isNonEmpty()));
const ClassName = Schema.Literals(CLASSES);

/** A string of code or of a page, exactly: its text, or (for a long one) its hash and its first characters. */
const StringEntryFields = {
  file: Text,
  text: Schema.optional(Text),
  textSha256: Schema.optional(Text),
  textStart: Schema.optional(Text),
  count: Count,
};

const PendingEntry = Schema.Struct(StringEntryFields);

/** The manifest: exact fields only (a field that is not listed here is refused), a reason for every allowed entry. */
export const BrandManifestSchema = Schema.Struct({
  version: Schema.Literal(1),
  locales: Schema.Array(Text),
  scannedRoots: Schema.Array(Schema.Struct({ path: Text, extensions: Schema.Array(Text) })),
  plainFiles: Schema.optional(Schema.Array(Text)),
  excludedRoots: Schema.Array(Schema.Struct({ path: Text, reason: Text, issue: Text })),
  excludedCatalogKeys: Schema.optional(Schema.Array(Schema.Struct({ key: Text, reason: Text }))),
  classifiedParents: Schema.Array(Text),
  appNameKeys: Schema.Array(Text),
  /**
   * Every catalog key that names the shared vault: in a sentence, or as a label that is only the name. The set is pinned
   * here and never taken from the English values, which are checked against it.
   */
  vaultName: Schema.Struct({ sentenceKeys: Schema.Array(Text), labelKeys: Schema.Array(Text) }),
  /** Every catalog key that names the GitHub App, pinned for the same reason. */
  githubAppKeys: Schema.Array(Text),
  /** The screens that draw the wordmark: the text each shows. Onboarding screens show the installed app's name (D1). */
  wordmarks: Schema.optional(
    Schema.Array(Schema.Struct({ file: Text, text: Schema.Literals(["E6 Code", "E6 Code 2"]), reason: Text })),
  ),
  allowedCatalog: Schema.Array(Schema.Struct({ key: Text, tokens: CountMap, class: ClassName, reason: Text })),
  allowedCode: Schema.Array(Schema.Struct({ ...StringEntryFields, class: ClassName, reason: Text })),
  pendingCatalog: Schema.Record(Schema.String, CountMap),
  pendingCode: Schema.Array(PendingEntry),
  pendingPlain: Schema.optional(Schema.Array(PendingEntry)),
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
type StringEntryValue = typeof PendingEntry.Type;

export interface Verdict {
  failures: string[];
}

// ---------------------------------------------------------------------------------------------------------------
// The manifest

const decodeManifest = Schema.decodeUnknownExit(BrandManifestSchema, { onExcessProperty: "error" });
export const readManifest = decodeManifest;

const entryShapeFailure = (entry: StringEntryValue): boolean => {
  const byText = entry.text !== undefined;
  const byHash = entry.textSha256 !== undefined && entry.textStart !== undefined;
  const partial = (entry.textSha256 !== undefined) !== (entry.textStart !== undefined);
  return byText === byHash || partial || (byText && (entry.textSha256 !== undefined || entry.textStart !== undefined));
};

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
  for (const entry of m.excludedCatalogKeys ?? []) dup(`excluded-key:${entry.key}`);
  for (const entry of m.wordmarks ?? []) dup(`wordmark:${entry.file}`);
  for (const key of [...m.vaultName.sentenceKeys, ...m.vaultName.labelKeys]) dup(`vault-key:${key}`);
  for (const key of m.githubAppKeys) dup(`github-app-key:${key}`);
  for (const entry of m.allowedCatalog) dup(`catalog:${entry.key}`);
  for (const [list, entries] of [
    ["allowed", m.allowedCode],
    ["pending", m.pendingCode],
    ["pending-page", m.pendingPlain ?? []],
  ] as const)
    for (const entry of entries) {
      if (entryShapeFailure(entry))
        failures.push(
          `The manifest entry for ${entry.file} needs a text, or a text hash with its start, and not both.`,
        );
      dup(`${list}:${entry.file}\u0000${entry.text ?? entry.textSha256}`);
    }
  return { failures };
}

// ---------------------------------------------------------------------------------------------------------------
// The catalogs, as the app loads them

export type FamilyName = "app" | "mobile" | "source";

export interface CatalogLeaf {
  locale: string;
  /** The loader the value comes from; the first one that holds the same text under the same key. */
  family: FamilyName;
  /** The later loaders that hold the same text under the same key and form. */
  alsoIn?: FamilyName[];
  key: string;
  /** "" for a string, "one" or "other" for a plural form. */
  leaf: string;
  value: string;
}

/** What a catalog exports: a string, or the plural forms of a string, for each key. */
const MessageFile = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
);
type MessageFileValue = typeof MessageFile.Type;
const decodeMessageFile = Schema.decodeUnknownExit(MessageFile);

/** The id of a hit in a ledger: the key, and the plural form when there is one. */
export const hitId = (leaf: Pick<CatalogLeaf, "key" | "leaf">): string =>
  leaf.leaf === "" ? leaf.key : `${leaf.key}#${leaf.leaf}`;

/**
 * The identity of a hit in a pending ledger: the family, the key and form, and a hash of the effective value, so a hit
 * that moves to another family, or whose text is replaced by other text, is a different hit. The same text under the
 * same key in two families is one hit (the first family holds it).
 */
export const catalogId = (leaf: Pick<CatalogLeaf, "family" | "key" | "leaf" | "value">): string =>
  `${leaf.family}:${hitId(leaf)}@${textHash(leaf.value).slice(0, 12)}`;

export function flattenMessages(locale: string, messages: MessageFileValue, family: FamilyName = "app"): CatalogLeaf[] {
  const leaves: CatalogLeaf[] = [];
  for (const [key, value] of Object.entries(messages)) {
    if (typeof value === "string") leaves.push({ locale, family, key, leaf: "", value });
    else
      for (const [form, text] of Object.entries(value)) leaves.push({ locale, family, key, leaf: form, value: text });
  }
  return leaves;
}

function ledgerFailures(
  label: string,
  actual: ReadonlyMap<string, number>,
  expected: Readonly<Record<string, number>>,
): string[] {
  const failures: string[] = [];
  for (const name of new Set([...actual.keys(), ...Object.keys(expected)])) {
    const have = actual.get(name) ?? 0;
    const listed = expected[name] ?? 0;
    if (have === listed) continue;
    if (listed === 0) failures.push(`${label} ${name}: ${have} hits are not listed.`);
    else if (have === 0) failures.push(`${label} ${name}: the ledger lists ${listed} but none is left (stale entry).`);
    else failures.push(`${label} ${name}: ${have} hits, the ledger lists ${listed} (mismatch).`);
  }
  return failures;
}

/** The effective catalogs, as the app, the phone app and the source-text matcher load them, per locale. */
export interface CatalogFamily {
  name: "app" | "mobile" | "source";
  load: (locale: TranslatedLocale) => unknown;
}

export const CATALOG_FAMILIES: readonly CatalogFamily[] = [
  { name: "app", load: appTranslation },
  { name: "mobile", load: mobileCatalog },
  { name: "source", load: sourceTranslation },
];

const isLocale = (value: string): value is TranslatedLocale => TRANSLATED_LOCALES.some((locale) => locale === value);

/**
 * Every message each locale really serves: whatever the loaders return, after the aggregators have merged and overridden
 * the files. The same text under the same key in two families counts once.
 */
export function readEffectiveCatalogs(
  locales: readonly string[],
  families: readonly CatalogFamily[] = CATALOG_FAMILIES,
): { leaves: CatalogLeaf[]; problems: string[] } {
  const leaves: CatalogLeaf[] = [];
  const problems: string[] = [];
  for (const locale of locales) {
    if (!isLocale(locale)) {
      problems.push(`Catalog of ${locale}: the app has no such locale.`);
      continue;
    }
    const seen = new Map<string, CatalogLeaf>();
    for (const family of families) {
      const exit = decodeMessageFile(family.load(locale));
      if (exit._tag === "Failure") {
        problems.push(`Catalog of ${locale} (${family.name}): the loader does not return messages of strings.`);
        continue;
      }
      for (const leaf of flattenMessages(locale, exit.value, family.name)) {
        const id = `${hitId(leaf)}\u0000${leaf.value}`;
        const first = seen.get(id);
        if (first) {
          first.alsoIn = [...(first.alsoIn ?? []), family.name];
          continue;
        }
        seen.set(id, leaf);
        leaves.push(leaf);
      }
    }
  }
  return { leaves, problems };
}

export interface CatalogHits {
  /** Per locale: the hits (forms of the old name) of each key, after the allowed tokens are taken out. */
  hits: Map<string, Map<string, number>>;
  values: Map<string, number>;
  /** Per locale and key: the keys that show E6 Code 2, and the keys that exist. */
  appName: Map<string, Set<string>>;
  held: Map<string, Set<string>>;
  tokens: Map<string, Map<string, Record<string, number>>>;
}

export function measureCatalogs(leaves: readonly CatalogLeaf[], manifest: BrandManifest): CatalogHits {
  const excluded = new Set((manifest.excludedCatalogKeys ?? []).map((entry) => entry.key));
  const allowed = new Map(manifest.allowedCatalog.map((entry) => [entry.key, entry]));
  const out: CatalogHits = {
    hits: new Map(),
    values: new Map(),
    appName: new Map(),
    held: new Map(),
    tokens: new Map(),
  };
  for (const leaf of leaves) {
    out.held.set(leaf.locale, (out.held.get(leaf.locale) ?? new Set()).add(leaf.key));
    out.values.set(leaf.locale, (out.values.get(leaf.locale) ?? 0) + 1);
    if (excluded.has(leaf.key)) continue;
    if (APP_NAME_PLACES_FORMS.some((form) => leaf.value.includes(form)))
      out.appName.set(leaf.locale, (out.appName.get(leaf.locale) ?? new Set()).add(leaf.key));
    const entry = allowed.get(leaf.key);
    const { rest, found } = removeTokens(leaf.value, entry?.tokens);
    if (entry) {
      const perKey = out.tokens.get(leaf.locale) ?? new Map<string, Record<string, number>>();
      const sum = perKey.get(leaf.key) ?? {};
      for (const [token, n] of Object.entries(found)) sum[token] = (sum[token] ?? 0) + n;
      perKey.set(leaf.key, sum);
      out.tokens.set(leaf.locale, perKey);
    }
    const n = countForms(rest);
    if (n > 0) {
      const perLocale = out.hits.get(leaf.locale) ?? new Map<string, number>();
      perLocale.set(catalogId(leaf), (perLocale.get(catalogId(leaf)) ?? 0) + n);
      out.hits.set(leaf.locale, perLocale);
    }
  }
  return out;
}

export function catalogVerdict(
  leaves: readonly CatalogLeaf[],
  manifest: BrandManifest,
): Verdict & { report: Record<string, { values: number; hits: number }> } {
  const failures: string[] = [];
  const report: Record<string, { values: number; hits: number }> = {};
  const measured = measureCatalogs(leaves, manifest);
  const english = new Set(leaves.filter((leaf) => leaf.locale === "en").map((leaf) => leaf.key));
  const expectedApp = new Set(manifest.appNameKeys);
  if (Object.keys(manifest.pendingCatalog.en ?? {}).length > 0)
    failures.push("The source locale (en) cannot have pending hits: it must be clean.");

  for (const locale of manifest.locales) {
    const values = measured.values.get(locale) ?? 0;
    if (values === 0) {
      failures.push(`Catalog of ${locale}: the scan read nothing.`);
      continue;
    }
    const hits = measured.hits.get(locale) ?? new Map<string, number>();
    report[locale] = { values, hits: [...hits.values()].reduce((a, b) => a + b, 0) };
    if (locale !== "en") {
      const strangers = [...(measured.held.get(locale) ?? [])].filter((key) => !english.has(key));
      for (const key of strangers)
        failures.push(`Catalog of ${locale}: key ${key} is in ${locale} but not in English.`);
    }
    failures.push(...ledgerFailures(`Catalog of ${locale} key`, hits, manifest.pendingCatalog[locale] ?? {}));
  }

  for (const entry of manifest.excludedCatalogKeys ?? [])
    if (![...measured.held.values()].some((keys) => keys.has(entry.key)))
      failures.push(`The excluded key ${entry.key} is in no catalog (stale entry).`);

  for (const entry of manifest.allowedCatalog) {
    let holders = 0;
    for (const locale of manifest.locales) {
      if (!measured.held.get(locale)?.has(entry.key)) continue;
      holders += 1;
      const sum = measured.tokens.get(locale)?.get(entry.key) ?? {};
      for (const [token, expected] of Object.entries(entry.tokens))
        if ((sum[token] ?? 0) !== expected)
          failures.push(
            `Catalog of ${locale}: allowed key ${entry.key} holds the token ${token} ${sum[token] ?? 0} times, the manifest lists ${expected} (mismatch).`,
          );
    }
    if (holders === 0) failures.push(`The allowed key ${entry.key} is in no catalog (stale entry).`);
  }

  for (const locale of manifest.locales) {
    const have = measured.appName.get(locale) ?? new Set<string>();
    const held = measured.held.get(locale);
    if (!held) continue;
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

/** The name of the vault, folder and share that E6 Code makes in a password manager: never translated. */
export const SHARED_VAULT_NAME = "Shared with E6 Code";

/** The opening and closing quotation marks of each locale, for the vault name (the glossary of section 11 of the doc). */
export const LOCALE_QUOTES: Readonly<Record<string, readonly [string, string]>> = {
  ar: ["«", "»"],
  de: ["„", "“"],
  es: ["«", "»"],
  fr: ["«", "»"],
  he: ["“", "”"],
  it: ["«", "»"],
  ja: ["「", "」"],
  ko: ["“", "”"],
  nl: ["“", "”"],
  pl: ["„", "”"],
  pt: ["“", "”"],
  ru: ["«", "»"],
  tr: ["“", "”"],
  zh: ["“", "”"],
};

const GAP = String.raw`[\s\u00a0\u202f]*`;
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** English takes curly marks, with nothing between a mark and the name. */
const ENGLISH_QUOTES: readonly [string, string] = ["“", "”"];

/** Whether every mention of the vault name is wrapped in the marks, with only what `gap` allows inside them. */
function vaultNameQuoted(value: string, quotes: readonly [string, string], gap: string): boolean {
  const wrapped = new RegExp(
    `${escapeRegExp(quotes[0])}${gap}${escapeRegExp(SHARED_VAULT_NAME)}${gap}${escapeRegExp(quotes[1])}`,
    "gu",
  );
  const all = value.split(SHARED_VAULT_NAME).length - 1;
  return (value.match(wrapped)?.length ?? 0) === all;
}

/** A value without the differences that do not show: compatibility forms, invisible characters and casing. */
const plainForm = (value: string): string =>
  value
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/gu, "")
    .toLowerCase();

/** Whether a value names the vault in any casing or spacing: wider than the exact name, to find an unpinned mention. */
const mentionsVaultName = (value: string): boolean =>
  plainForm(value).replace(/\s+/gu, " ").includes(SHARED_VAULT_NAME.toLowerCase());

/** GitHub's product term, kept in every language. */
const GITHUB_APP_NAME = "GitHub App";

/** The exact term in English: no letter joined to it, so "GitHub Application" or "GitHub Apps" is not the term. */
const EXACT_GITHUB_APP = new RegExp(`(?<![A-Za-z])${GITHUB_APP_NAME}(?![A-Za-z])`, "u");

/**
 * Whether a value names the GitHub App in any casing, spacing or joining (a space, a dash or nothing), also as "apps" or
 * "application"; a longer word such as "appears" or "apply" is not the name. It finds an unpinned mention.
 */
const mentionsGithubApp = (value: string): boolean =>
  /github[\s\p{Pd}_]*app(?:s|lications?)?(?![a-z])/u.test(plainForm(value));

/**
 * English is the source of the vault name, so it is checked against the pinned set: each sentence key holds the exact
 * name in curly quotes at every mention, each label key is exactly the name, every pinned key exists, and no other
 * value names the vault.
 */
function englishVaultFailures(leaves: readonly CatalogLeaf[], manifest: BrandManifest): string[] {
  const english = leaves.filter((leaf) => leaf.locale === "en");
  const { sentenceKeys, labelKeys } = manifest.vaultName;
  const failures: string[] = [];
  for (const [keys, isLabel] of [
    [sentenceKeys, false],
    [labelKeys, true],
  ] as const)
    for (const key of keys) {
      const held = english.filter((leaf) => hitId(leaf) === key);
      if (held.length === 0)
        failures.push(`Catalog of en key ${key}: the pinned vault key is not in the English catalog.`);
      for (const { value } of held) {
        if (isLabel) {
          if (value !== SHARED_VAULT_NAME)
            failures.push(`Catalog of en key ${key}: a pinned label must equal the vault name exactly, with no marks.`);
        } else if (!value.includes(SHARED_VAULT_NAME))
          failures.push(`Catalog of en key ${key}: the pinned sentence no longer holds the exact vault name.`);
        else if (!vaultNameQuoted(value, ENGLISH_QUOTES, ""))
          failures.push(
            `Catalog of en key ${key}: the vault name is not wrapped in ${ENGLISH_QUOTES[0]} ${ENGLISH_QUOTES[1]}.`,
          );
      }
    }
  const pinned = new Set([...sentenceKeys, ...labelKeys]);
  for (const leaf of english)
    if (!pinned.has(hitId(leaf)) && mentionsVaultName(leaf.value))
      failures.push(`Catalog of en key ${hitId(leaf)}: names the vault but is not one of the pinned vault keys.`);
  return failures;
}

/** English is checked against the pinned GitHub App keys in the same way as the vault name. */
function englishGithubAppFailures(leaves: readonly CatalogLeaf[], manifest: BrandManifest): string[] {
  const english = leaves.filter((leaf) => leaf.locale === "en");
  const failures: string[] = [];
  for (const key of manifest.githubAppKeys) {
    const held = english.filter((leaf) => hitId(leaf) === key);
    if (held.length === 0)
      failures.push(`Catalog of en key ${key}: the pinned GitHub App key is not in the English catalog.`);
    for (const { value } of held)
      if (!EXACT_GITHUB_APP.test(value))
        failures.push(`Catalog of en key ${key}: the pinned value no longer holds the exact term "GitHub App".`);
  }
  const pinned = new Set(manifest.githubAppKeys);
  for (const leaf of english)
    if (!pinned.has(hitId(leaf)) && mentionsGithubApp(leaf.value))
      failures.push(
        `Catalog of en key ${hitId(leaf)}: names the GitHub App but is not one of the pinned GitHub App keys.`,
      );
  return failures;
}

/**
 * Every pinned key is a single string, in English and in each finished locale, and a finished locale holds it in every
 * catalog that serves it in English. A translation that lacks a key shows the English text (`createTranslate`), and
 * plural forms would show text that the rules for the single string never see.
 */
function pinnedShapeFailures(
  leaves: readonly CatalogLeaf[],
  manifest: BrandManifest,
  done: readonly string[],
): string[] {
  const pinned = new Set([
    ...manifest.vaultName.sentenceKeys,
    ...manifest.vaultName.labelKeys,
    ...manifest.githubAppKeys,
  ]);
  const held = new Map<string, CatalogLeaf[]>();
  const slot = (locale: string, key: string) => `${locale}\u0000${key}`;
  for (const leaf of leaves) {
    if (!pinned.has(leaf.key)) continue;
    const id = slot(leaf.locale, leaf.key);
    held.set(id, [...(held.get(id) ?? []), leaf]);
  }
  const catalogsOf = (entries: readonly CatalogLeaf[]) =>
    new Set(entries.flatMap((leaf) => [leaf.family, ...(leaf.alsoIn ?? [])]));
  const failures: string[] = [];
  for (const locale of ["en", ...done])
    for (const key of pinned) {
      const own = held.get(slot(locale, key)) ?? [];
      const named = `Catalog of ${locale} key ${key}:`;
      if (own.some((leaf) => leaf.leaf !== "")) {
        failures.push(`${named} a pinned key must be a single string, not plural forms.`);
        continue;
      }
      // A key that English itself lacks is reported by the English rules.
      if (locale === "en") continue;
      if (own.length === 0) {
        failures.push(`${named} the pinned key is missing, so the app would show the English text.`);
        continue;
      }
      const served = catalogsOf(own);
      const english = (held.get(slot("en", key)) ?? []).filter((leaf) => leaf.leaf === "");
      const lacking = [...catalogsOf(english)].filter((name) => !served.has(name));
      if (lacking.length > 0)
        failures.push(
          `${named} the pinned key is missing from the ${lacking.join(" and ")} catalog, so the app would show the English text there.`,
        );
    }
  return failures;
}

/**
 * Glossary rules for the vault name and "GitHub App" (GitHub's product term), each by its pinned keys. English is
 * always checked. Each locale that is done (no pending entry left) holds every pinned key as a single string: a pinned
 * vault sentence wraps the name in the locale's own quotation marks, a pinned vault label equals it, and a pinned
 * GitHub App value keeps the term.
 */
export function glossaryVerdict(leaves: readonly CatalogLeaf[], manifest: BrandManifest): Verdict {
  const failures = [...englishVaultFailures(leaves, manifest), ...englishGithubAppFailures(leaves, manifest)];
  const done = manifest.locales.filter(
    (locale) =>
      locale !== "en" &&
      Object.keys(manifest.pendingCatalog[locale] ?? {}).length === 0 &&
      !(manifest.pendingAppName[locale]?.length ?? 0),
  );
  failures.push(...pinnedShapeFailures(leaves, manifest, done));
  const githubKeys = new Set(manifest.githubAppKeys);
  const vaultKeys = new Set(manifest.vaultName.sentenceKeys);
  const labelKeys = new Set(manifest.vaultName.labelKeys);
  for (const leaf of leaves) {
    if (!done.includes(leaf.locale)) continue;
    const quotes = LOCALE_QUOTES[leaf.locale];
    const id = hitId(leaf);
    if (labelKeys.has(id) && leaf.value !== SHARED_VAULT_NAME)
      failures.push(
        `Catalog of ${leaf.locale} key ${id}: a label that is only the vault name must equal it exactly, with no marks.`,
      );
    if (quotes && vaultKeys.has(id)) {
      if (!leaf.value.includes(SHARED_VAULT_NAME))
        failures.push(
          `Catalog of ${leaf.locale} key ${id}: the vault name is missing or translated; it is never translated.`,
        );
      else if (!vaultNameQuoted(leaf.value, quotes, GAP))
        failures.push(
          `Catalog of ${leaf.locale} key ${id}: the vault name is not wrapped in ${quotes[0]} ${quotes[1]}.`,
        );
    }
    if (githubKeys.has(id) && !leaf.value.includes(GITHUB_APP_NAME))
      failures.push(`Catalog of ${leaf.locale} key ${id}: "GitHub App" is translated; the glossary keeps it.`);
  }
  return { failures };
}

// ---------------------------------------------------------------------------------------------------------------
// Strings of code and of pages

const scriptKindOf = (file: string): ts.ScriptKind =>
  file.endsWith(".tsx") ? ts.ScriptKind.TSX : /\.(mjs|js|cjs)$/u.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;

let entityDecoder: ((text: string) => string) | undefined;

/** The text a browser shows for a piece of HTML text or attribute value (named and numeric entities decoded). */
export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  if (!entityDecoder) {
    const area = new JSDOM("").window.document.createElement("textarea");
    entityDecoder = (value) => {
      area.innerHTML = value.replace(/</gu, "&lt;");
      return area.value;
    };
  }
  return entityDecoder(text);
}

const collapse = (text: string): string => text.replace(/\s+/gu, " ").trim();

const isModuleReference = (node: ts.Node): boolean =>
  ts.isImportDeclaration(node) ||
  ts.isExportDeclaration(node) ||
  ts.isImportEqualsDeclaration(node) ||
  (ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require")));

/**
 * The user-visible strings of a source file, read with the TypeScript parser: string literals (escapes resolved),
 * template text, JSX text, JSX attribute values (entities decoded) and hyphenated JSX attribute names, which the
 * browser gets as written (data-* attributes). Not read: comments, regular expressions,
 * type positions, and module specifiers.
 */
export function extractStrings(source: string, file: string): string[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKindOf(file));
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) || isModuleReference(node)) return;
    if (ts.isModuleDeclaration(node)) {
      ts.forEachChild(node, (child) => {
        if (child !== node.name) visit(child);
      });
      return;
    }
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text.includes("-")) out.push(node.name.text);
    if (ts.isStringLiteral(node)) out.push(ts.isJsxAttribute(node.parent) ? decodeEntities(node.text) : node.text);
    else if (ts.isTemplateLiteralToken(node)) out.push(node.text);
    else if (ts.isJsxText(node)) {
      const text = collapse(decodeEntities(node.text));
      if (text !== "") out.push(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return out.filter((text) => text !== "");
}

/** The user-visible strings of a page: every text node and every attribute value, parsed, not comments. */
const TEXT_NODE = 3;

export function extractPageStrings(html: string): string[] {
  const document = new JSDOM(html).window.document;
  const out: string[] = [];
  const visit = (node: PageNode): void => {
    if (node.nodeType === TEXT_NODE) {
      const text = collapse(node.textContent ?? "");
      if (text !== "") out.push(text);
    }
    for (const attribute of Array.from(node.attributes ?? [])) if (attribute.value !== "") out.push(attribute.value);
    for (const child of Array.from(node.childNodes)) visit(child);
  };
  visit(document);
  return out;
}

type Entry = StringEntryValue;

/** The hash of a string over its UTF-16 code units, so that a lone surrogate keeps its identity (UTF-8 would turn it into U+FFFD). */
export const textHash = (text: string): string =>
  createHash("sha256").update(Buffer.from(text, "utf16le")).digest("hex");

/** Whether a manifest entry names exactly this string. */
function entryMatches(entry: Entry, text: string): boolean {
  if (entry.text !== undefined) return text === entry.text;
  return textHash(text) === entry.textSha256 && text.startsWith(entry.textStart ?? "\u0000");
}

const LONG_TEXT = 400;

/** The manifest entry that would list a string exactly. */
export function entryFor(file: string, text: string, count: number): Entry {
  return text.length > LONG_TEXT
    ? {
        file,
        textSha256: textHash(text),
        textStart: text.slice(0, 60),
        count,
      }
    : { file, text, count };
}

interface StringJudgement {
  failures: string[];
  /** Strings with the old name that no allowed entry covers, grouped by exact text, per file. */
  unlisted: Map<string, Map<string, number>>;
}

/**
 * Strings of files against two exact lists: the allowed ones (they stay) and the pending ones (to be renamed). Every
 * string that shows the old name must match one entry of its own file, and every entry must match exactly the number
 * of strings it lists.
 */
function judgeStrings(
  label: string,
  strings: Readonly<Record<string, readonly string[]>>,
  lists: readonly { name: string; entries: readonly Entry[] }[],
): StringJudgement {
  const failures: string[] = [];
  const unlisted = new Map<string, Map<string, number>>();
  const entries = lists.flatMap((list) => list.entries.map((entry) => ({ list: list.name, entry })));
  const owned = new Map<string, number>();
  const found = new Map<Entry, number>();
  for (const [file, list] of Object.entries(strings)) {
    const mine = entries.filter((item) => item.entry.file === file);
    for (const text of list) {
      const match = mine.find((item) => entryMatches(item.entry, text));
      if (match) {
        found.set(match.entry, (found.get(match.entry) ?? 0) + 1);
        continue;
      }
      if (countForms(text) === 0) continue;
      const perFile = unlisted.get(file) ?? new Map<string, number>();
      perFile.set(text, (perFile.get(text) ?? 0) + 1);
      unlisted.set(file, perFile);
      owned.set(file, (owned.get(file) ?? 0) + 1);
    }
  }
  if (Object.keys(strings).length === 0) failures.push(`${label}: the scan read nothing.`);
  for (const [file, count] of owned)
    failures.push(`${label} ${file}: ${count} strings with the old name are not listed.`);
  for (const { list, entry } of entries) {
    const actual = found.get(entry) ?? 0;
    if (!(entry.file in strings))
      failures.push(`${label} ${entry.file}: the ${list} entry's file is not scanned (stale entry).`);
    else if (actual === 0)
      failures.push(`${label} ${entry.file}: a ${list} string is not in the file any more (stale entry).`);
    else if (actual !== entry.count)
      failures.push(
        `${label} ${entry.file}: a ${list} string appears ${actual} times, the manifest lists ${entry.count} (mismatch).`,
      );
    else if (countForms(entry.text ?? "") === 0 && entry.text !== undefined)
      failures.push(`${label} ${entry.file}: a ${list} entry holds no old name (needless entry).`);
  }
  return { failures, unlisted };
}

export function codeVerdict(strings: Readonly<Record<string, readonly string[]>>, manifest: BrandManifest): Verdict {
  return {
    failures: judgeStrings("Code", strings, [
      { name: "allowed", entries: manifest.allowedCode },
      { name: "pending", entries: manifest.pendingCode },
    ]).failures,
  };
}

export function pageVerdict(strings: Readonly<Record<string, readonly string[]>>, manifest: BrandManifest): Verdict {
  return {
    failures: judgeStrings("Page or config", strings, [{ name: "pending", entries: manifest.pendingPlain ?? [] }])
      .failures,
  };
}

/** The one root that may use the website-only catalog keys. */
export const WEBSITE_ROOT = "apps/auth-api";

/**
 * A website-only catalog key (`excludedCatalogKeys`) is skipped by the catalog scan only because no desktop or phone
 * code shows it. This fails when any source outside the website names such a key, as a whole string or as the start of
 * a key that is built at run time ("sitePage."), so that the key cannot become shown text without being renamed.
 */
export function excludedKeyVerdict(
  strings: Readonly<Record<string, readonly string[]>>,
  manifest: BrandManifest,
): Verdict {
  const keys = new Set((manifest.excludedCatalogKeys ?? []).map((entry) => entry.key));
  // Every dotted ancestor of an excluded key ("sitePage", "sitePage.billing") is forbidden too: a run-time key is built from one.
  const forbidden = new Set(keys);
  for (const key of keys) {
    const parts = key.split(".");
    for (let length = 1; length < parts.length; length += 1) forbidden.add(parts.slice(0, length).join("."));
  }
  const failures: string[] = [];
  for (const [file, list] of Object.entries(strings)) {
    if (covers(WEBSITE_ROOT, file)) continue;
    const named = new Set<string>();
    for (const text of list) {
      const bare = text.endsWith(".") ? text.slice(0, -1) : text;
      if (forbidden.has(bare)) named.add(bare);
    }
    if (named.size > 0)
      failures.push(
        `Code ${file}: ${named.size} website-only catalog key(s) or key prefix(es) are used outside ${WEBSITE_ROOT} (${[...named].slice(0, 3).join(", ")}${named.size > 3 ? ", ..." : ""}).`,
      );
  }
  return { failures };
}

// ---------------------------------------------------------------------------------------------------------------
// The wordmark (D1)

const WORDMARK_CLASS = "account-login-wordmark";

/**
 * What each wordmark element of a source file renders: its plain text, a string literal, or a string constant of the
 * same file. `null` when it renders anything else, which cannot be checked.
 */
export function wordmarkTexts(source: string, file: string): (string | null)[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKindOf(file));
  const constants = new Map<string, string>();
  const elements: ts.JsxElement[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    )
      constants.set(node.name.text, node.initializer.text);
    if (ts.isJsxElement(node) && hasWordmarkClass(node)) elements.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return elements.map((element) => {
    const children = element.children.filter((child) => !(ts.isJsxText(child) && collapse(child.text) === ""));
    const [child] = children;
    if (children.length !== 1 || child === undefined) return null;
    if (ts.isJsxText(child)) return collapse(decodeEntities(child.text));
    if (!ts.isJsxExpression(child) || child.expression === undefined) return null;
    if (ts.isStringLiteral(child.expression)) return child.expression.text;
    return ts.isIdentifier(child.expression) ? (constants.get(child.expression.text) ?? null) : null;
  });
}

function hasWordmarkClass(element: ts.JsxElement): boolean {
  return element.openingElement.attributes.properties.some(
    (attribute) =>
      ts.isJsxAttribute(attribute) &&
      attribute.initializer !== undefined &&
      ts.isStringLiteral(attribute.initializer) &&
      attribute.initializer.text.split(/\s+/u).includes(WORDMARK_CLASS),
  );
}

/** Every screen that draws the wordmark is listed once, with the one text that each of its wordmarks shows. */
export function wordmarkVerdict(
  rendered: Readonly<Record<string, readonly (string | null)[]>>,
  manifest: BrandManifest,
): Verdict {
  const failures: string[] = [];
  const listed = manifest.wordmarks ?? [];
  for (const [file, texts] of Object.entries(rendered)) {
    if (texts.length === 0) continue;
    const entry = listed.find((candidate) => candidate.file === file);
    if (entry === undefined) failures.push(`Wordmark ${file}: the screen draws the wordmark but is not listed.`);
    else if (texts.some((text) => text !== entry.text))
      failures.push(`Wordmark ${file}: every wordmark of this screen must show "${entry.text}".`);
  }
  for (const entry of listed)
    if ((rendered[entry.file]?.length ?? 0) === 0)
      failures.push(`Wordmark ${entry.file}: the listed file draws no wordmark (stale entry).`);
  return { failures };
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

/** Every code file outside the website and outside the catalogs, in every root: where a website-only key must not appear. */
export function listReferenceFiles(manifest: BrandManifest): string[] {
  const files: string[] = [];
  for (const parent of manifest.classifiedParents)
    for (const child of childDirectories(parent)) {
      const root = `${parent}/${child}`;
      if (covers(WEBSITE_ROOT, root)) continue;
      for (const file of walk(join(ROOT, root), (path) => /\.(tsx?|mjs|js)$/u.test(path) && !TEST_FILE.test(path)))
        if (!rel(file).startsWith("packages/i18n/src/messages/")) files.push(rel(file));
    }
  return files.sort();
}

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

function childDirectories(parent: string): string[] {
  const dir = join(ROOT, parent);
  return existsSync(dir)
    ? readdirSync(dir).filter((name) => !SKIP_DIRS.has(name) && statSync(join(dir, name)).isDirectory())
    : [];
}

export interface Ledgers {
  pendingCatalog: Record<string, Record<string, number>>;
  pendingCode: Entry[];
  pendingPlain: Entry[];
  pendingAppName: Record<string, string[]>;
}

const sortedEntries = (unlisted: StringJudgement["unlisted"]): Entry[] =>
  [...unlisted.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap(([file, texts]) =>
      [...texts.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([text, count]) => entryFor(file, text, count)),
    );

/** The ledgers that would make the current tree exact. Read-only: a person pastes them into the manifest. */
export function computeLedgers(
  leaves: readonly CatalogLeaf[],
  strings: Readonly<Record<string, readonly string[]>>,
  pages: Readonly<Record<string, readonly string[]>>,
  manifest: BrandManifest,
): Ledgers {
  const measured = measureCatalogs(leaves, manifest);
  const expectedApp = new Set(manifest.appNameKeys);
  const pendingCatalog: Ledgers["pendingCatalog"] = {};
  const pendingAppName: Ledgers["pendingAppName"] = {};
  for (const locale of manifest.locales) {
    if (locale === "en") continue;
    const hits = measured.hits.get(locale);
    if (hits && hits.size > 0)
      pendingCatalog[locale] = Object.fromEntries([...hits.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    const have = measured.appName.get(locale) ?? new Set<string>();
    const held = measured.held.get(locale) ?? new Set<string>();
    const keys = new Set<string>();
    for (const key of have) if (!expectedApp.has(key)) keys.add(key);
    for (const key of expectedApp) if (held.has(key) && !have.has(key)) keys.add(key);
    if (keys.size > 0) pendingAppName[locale] = [...keys].sort();
  }
  return {
    pendingCatalog,
    pendingCode: sortedEntries(
      judgeStrings("Code", strings, [{ name: "allowed", entries: manifest.allowedCode }]).unlisted,
    ),
    pendingPlain: sortedEntries(judgeStrings("Page", pages, []).unlisted),
    pendingAppName,
  };
}

export interface BrandRun {
  failures: string[];
  summary: string[];
  ledgers: Ledgers;
  pendingCount: number;
}

export function readPageStrings(file: string, text: string): string[] {
  return file.endsWith(".html") ? extractPageStrings(text) : [text];
}

export function runBrandCheck(manifest: BrandManifest): BrandRun {
  const failures: string[] = [];
  failures.push(...manifestVerdict(manifest, TRANSLATED_LOCALES).failures);

  const read = readEffectiveCatalogs(manifest.locales);
  failures.push(...read.problems);
  const catalogs = catalogVerdict(read.leaves, manifest);
  failures.push(...catalogs.failures);
  failures.push(...glossaryVerdict(read.leaves, manifest).failures);

  const { code, plain } = listScannedFiles(manifest);
  const strings: Record<string, string[]> = {};
  for (const file of code) strings[file] = extractStrings(readFileSync(join(ROOT, file), "utf8"), file);
  failures.push(...codeVerdict(strings, manifest).failures);
  const referenced: Record<string, string[]> = { ...strings };
  for (const file of listReferenceFiles(manifest))
    if (!(file in referenced)) referenced[file] = extractStrings(readFileSync(join(ROOT, file), "utf8"), file);
  failures.push(...excludedKeyVerdict(referenced, manifest).failures);
  const wordmarks: Record<string, (string | null)[]> = {};
  for (const file of code) {
    const source = readFileSync(join(ROOT, file), "utf8");
    if (source.includes("account-login-wordmark")) wordmarks[file] = wordmarkTexts(source, file);
  }
  failures.push(...wordmarkVerdict(wordmarks, manifest).failures);
  const pages: Record<string, string[]> = {};
  for (const file of plain) pages[file] = readPageStrings(file, readFileSync(join(ROOT, file), "utf8"));
  failures.push(...pageVerdict(pages, manifest).failures);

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

  const ledgers = computeLedgers(read.leaves, strings, pages, manifest);
  const sum = (counts: Iterable<number>): number => [...counts].reduce((a, b) => a + b, 0);
  const pendingCount =
    sum(Object.values(manifest.pendingCatalog).flatMap((ids) => Object.values(ids))) +
    sum(manifest.pendingCode.map((entry) => entry.count)) +
    sum((manifest.pendingPlain ?? []).map((entry) => entry.count)) +
    sum(Object.values(manifest.pendingAppName).map((keys) => keys.length));
  const summary = [
    `Catalogs: ${manifest.locales.length} locales, ${read.leaves.length} values read, ${sum(Object.values(catalogs.report).map((r) => r.hits))} hits.`,
    `Code: ${code.length} files and ${plain.length} pages or configs read.`,
    `Pending (still to rename): ${pendingCount}.`,
  ];
  return { failures, summary, ledgers, pendingCount };
}

function main(argv: readonly string[]): 0 | 1 {
  const raw = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  const exit = decodeManifest(raw);
  if (exit._tag === "Failure") {
    process.stdout.write(`FAILED:\n- ${manifestVerdict(raw, TRANSLATED_LOCALES).failures.join("\n- ")}\n`);
    return 1;
  }
  const run = runBrandCheck(exit.value);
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

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
