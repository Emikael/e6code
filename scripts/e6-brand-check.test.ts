import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TRANSLATED_LOCALES } from "../packages/i18n/src/locale";
import {
  APP_NAME_PLACES_FORMS,
  type BrandManifest,
  CATALOG_FAMILIES,
  type CatalogFamily,
  catalogId,
  catalogVerdict,
  codeVerdict,
  computeLedgers,
  countForms,
  decodeEntities,
  entryFor,
  excludedKeyVerdict,
  extractPageStrings,
  extractStrings,
  type FamilyName,
  flattenMessages,
  glossaryVerdict,
  hitId,
  licenseVerdict,
  manifestVerdict,
  pageVerdict,
  ROOT,
  readEffectiveCatalogs,
  removeTokens,
  rootsVerdict,
  textHash,
  wordmarkTexts,
  wordmarkVerdict,
} from "./e6-brand-check";

const LOCALES = ["en", "ar", "de", "es", "fr", "he", "it", "ja", "ko", "nl", "pl", "pt", "ru", "tr", "zh"];

const license = "PolyForm text\n\nRequired Notice: Copyright X.\n\nRequired Notice: Contact licenses@openbot.run.\n";
const notice = [
  "OpenBot",
  "Copyright 2026 X",
  "",
  "This product includes software developed by X.",
  "",
  "For a commercial license, contact licenses@openbot.run.",
  "",
  "E6 Code can download runtimes.",
  "",
  "E6 Code 2 is derived from OpenBot commit abc.",
].join("\n");

function manifest(over: Partial<BrandManifest> = {}): BrandManifest {
  return {
    version: 1,
    locales: LOCALES,
    scannedRoots: [{ path: "src/main", extensions: [".ts"] }],
    excludedRoots: [{ path: "apps/auth-api", reason: "The website.", issue: "ENG-344" }],
    classifiedParents: ["apps", "src"],
    appNameKeys: ["menu.quit"],
    vaultName: { sentenceKeys: [], labelKeys: [] },
    githubAppKeys: [],
    allowedCatalog: [],
    allowedCode: [],
    pendingCatalog: {},
    pendingCode: [],
    pendingAppName: {},
    license: {
      licenseSha256: createHash("sha256").update(license).digest("hex"),
      requiredNoticeLines: ["Required Notice: Copyright X.", "Required Notice: Contact licenses@openbot.run."],
      noticeAttributionLines: notice.split("\n").slice(0, 6),
      noticeDerivationLine: "E6 Code 2 is derived from OpenBot commit abc.",
      packagedFiles: ["LICENSE", "NOTICE"],
    },
    ...over,
  };
}

const leaf = (locale: string, key: string, value: string, leafName = "", family: FamilyName = "app") => ({
  locale,
  family,
  key,
  leaf: leafName,
  value,
});

describe("the forms of the name", () => {
  it("counts every shown form and nothing else", () => {
    expect(countForms("OpenBot, Open Bot, OPENBOT_X, openbot.run, @openbot, open-bot, open_bot")).toBe(7);
    expect(countForms("E6 Code. An open bottle. Reopen botany. A robot.")).toBe(0);
    expect(countForms("OpenBotAppLock")).toBe(1);
    expect(countForms("")).toBe(0);
  });

  it("finds the name inside a word: a case ending, a suffix, a compound, an attached lowercase letter", () => {
    for (const word of ["OpenBota", "OpenBotem", "OpenBotu", "openbotgit", "OpenBots", "MyOpenBot", "Open Bota"])
      expect(countForms(word), word).toBe(1);
    expect(countForms("OpenBotOpenBot")).toBe(2);
  });

  it("removes an allowed token literally, once per occurrence, and reports how many it found", () => {
    const result = removeTokens("Use openbot.tool_search then openbot.tool_search, not OpenBot.", {
      "openbot.tool_search": 2,
    });
    expect(result.found).toEqual({ "openbot.tool_search": 2 });
    expect(countForms(result.rest)).toBe(1);
  });
});

describe("flattening an effective catalog", () => {
  it("reads strings and plural objects with their leaf names and ids", () => {
    const leaves = flattenMessages("en", { "a.b": "One", "a.c": { one: "x", other: "y" } });
    expect(leaves.map((l) => [l.key, l.leaf, l.value, hitId(l)])).toEqual([
      ["a.b", "", "One", "a.b"],
      ["a.c", "one", "x", "a.c#one"],
      ["a.c", "other", "y", "a.c#other"],
    ]);
  });
});

describe("readEffectiveCatalogs", () => {
  const family = (
    name: CatalogFamily["name"],
    data: Readonly<Record<string, Readonly<Record<string, string | number>>>>,
  ): CatalogFamily => ({
    name,
    load: (locale) => data[locale],
  });

  it("reads what the loaders return, so an override made in an aggregator is what is checked", () => {
    const original = { "a.title": "E6 Code" };
    const overridden = { ...original, "a.title": "OpenBot override" };
    const { leaves } = readEffectiveCatalogs(["en"], [family("app", { en: overridden })]);
    expect(leaves.map((l) => l.value)).toEqual(["OpenBot override"]);
    const failures = catalogVerdict(leaves, manifest({ locales: ["en"] })).failures.join("\n");
    expect(failures).toContain("a.title");
  });

  it("reads the phone-app and source families too, and counts the same text under the same key once", () => {
    const { leaves } = readEffectiveCatalogs(
      ["en"],
      [
        family("app", { en: { "a.x": "E6 Code", "a.y": "E6 Code" } }),
        family("mobile", { en: { "mobile.z": "OpenBot phone" } }),
        family("source", { en: { "a.x": "E6 Code", "a.y": "OpenBot source" } }),
      ],
    );
    expect(leaves.map((l) => `${l.key}=${l.value}`).sort()).toEqual([
      "a.x=E6 Code",
      "a.y=E6 Code",
      "a.y=OpenBot source",
      "mobile.z=OpenBot phone",
    ]);
  });

  it("reports a loader that does not return messages of strings and an unknown locale", () => {
    const bad = readEffectiveCatalogs(["en", "xx"], [family("app", { en: { "a.b": 3 } })]);
    expect(bad.problems.join("\n")).toContain("en");
    expect(bad.problems.join("\n")).toContain("xx");
  });
});

describe("catalogVerdict", () => {
  const clean = LOCALES.map((l) => leaf(l, "app.title", l === "en" ? "E6 Code" : "x"));

  it("passes a clean catalog", () => {
    expect(catalogVerdict(clean, manifest()).failures).toEqual([]);
  });

  it("fails an empty scan and a locale with nothing read", () => {
    expect(catalogVerdict([], manifest()).failures.join("\n")).toMatch(/read nothing/iu);
    expect(catalogVerdict(clean.slice(1), manifest()).failures.join("\n")).toContain("en");
  });

  it("fails an unlisted hit and names the locale and key but never the text", () => {
    const failures = catalogVerdict(
      [...clean, leaf("en", "app.x", "Quit OpenBot SECRET-WORDS")],
      manifest(),
    ).failures.join("\n");
    expect(failures).toContain("en");
    expect(failures).toContain("app.x");
    expect(failures).not.toContain("SECRET-WORDS");
  });

  it("finds the name with a case ending attached (Polish forms)", () => {
    const leaves = [...clean, leaf("en", "app.x", "E6 Code"), leaf("pl", "app.x", "w OpenBocie, OpenBota i OpenBotem")];
    expect(catalogVerdict(leaves, manifest()).failures.join("\n")).toContain("app.x");
    const polish = [...clean, leaf("en", "app.x", "E6 Code"), leaf("pl", "app.x", "OpenBota")];
    expect(catalogVerdict(polish, manifest()).failures.join("\n")).toContain("app.x");
  });

  it("accepts the ledger exactly, per locale, family, key, plural form and text, and fails any other entry", () => {
    const x = leaf("de", "app.x", "OpenBot und OpenBot");
    const one = leaf("de", "app.n", "OpenBot", "one");
    const leaves = [
      ...clean,
      leaf("en", "app.x", "E6 Code"),
      x,
      leaf("en", "app.n", "x", "one"),
      leaf("en", "app.n", "x", "other"),
      one,
      leaf("de", "app.n", "ok", "other"),
    ];
    const exact = { de: { [catalogId(x)]: 2, [catalogId(one)]: 1 } };
    expect(catalogVerdict(leaves, manifest({ pendingCatalog: exact })).failures).toEqual([]);
    const wrongCount = catalogVerdict(leaves, manifest({ pendingCatalog: { de: { ...exact.de, [catalogId(x)]: 3 } } }));
    expect(wrongCount.failures.join("\n")).toMatch(/mismatch/iu);
    const other = { ...one, leaf: "other" };
    const wrongForm = catalogVerdict(
      leaves,
      manifest({ pendingCatalog: { de: { [catalogId(x)]: 2, [catalogId(other)]: 1 } } }),
    );
    expect(wrongForm.failures.join("\n")).toContain("app.n#one");
    expect(wrongForm.failures.join("\n")).toContain("app.n#other");
    const stale = catalogVerdict(clean, manifest({ pendingCatalog: { de: { [catalogId(x)]: 2 } } }));
    expect(stale.failures.join("\n")).toMatch(/stale/iu);
  });

  it("fails when a hit moves from one listed key to another with the same count (swapped hit)", () => {
    const a = leaf("pl", "app.a", "OpenBot");
    const leaves = [
      ...clean,
      leaf("en", "app.a", "E6 Code"),
      leaf("en", "app.b", "E6 Code"),
      leaf("pl", "app.a", "E6 Code"),
      leaf("pl", "app.b", "OpenBot"),
    ];
    const failures = catalogVerdict(leaves, manifest({ pendingCatalog: { pl: { [catalogId(a)]: 1 } } })).failures.join(
      "\n",
    );
    expect(failures).toContain("app.a");
    expect(failures).toContain("app.b");
  });

  it("counts the same text under the same key in two families once, and different text in each family twice", () => {
    const { leaves } = readEffectiveCatalogs(
      ["en"],
      [
        { name: "app", load: () => ({ "a.x": "OpenBot" }) },
        { name: "source", load: () => ({ "a.x": "OpenBot" }) },
        { name: "mobile", load: () => ({ "a.x": "OpenBot other" }) },
      ],
    );
    expect(leaves.map((l) => `${l.family}:${l.value}`)).toEqual(["app:OpenBot", "mobile:OpenBot other"]);
  });

  it("never lets the source locale be pending", () => {
    const leaves = [...clean, leaf("en", "app.x", "OpenBot")];
    expect(
      catalogVerdict(
        leaves,
        manifest({ pendingCatalog: { en: { [catalogId(leaf("en", "app.x", "OpenBot"))]: 1 } } }),
      ).failures.join("\n"),
    ).toMatch(/source locale/iu);
  });

  it("allows an identifier only through an exact token entry, with the same count in every locale", () => {
    const entry = {
      key: "err.tool",
      tokens: { "openbot.tool_search": 1 },
      class: "d-ident" as const,
      reason: "A tool name.",
    };
    const ok = [...clean, ...LOCALES.map((l) => leaf(l, "err.tool", "Call openbot.tool_search first."))];
    expect(catalogVerdict(ok, manifest({ allowedCatalog: [entry] })).failures).toEqual([]);
    const withName = [...clean, ...LOCALES.map((l) => leaf(l, "err.tool", "OpenBot: call openbot.tool_search first."))];
    expect(catalogVerdict(withName, manifest({ allowedCatalog: [entry] })).failures.join("\n")).toContain("err.tool");
    const dropped = [
      ...clean,
      ...LOCALES.map((l) => leaf(l, "err.tool", l === "de" ? "Call it first." : "Call openbot.tool_search first.")),
    ];
    expect(catalogVerdict(dropped, manifest({ allowedCatalog: [entry] })).failures.join("\n")).toMatch(/de/u);
  });

  it("fails an allowed entry that no catalog holds", () => {
    const entry = { key: "gone.key", tokens: { "openbot.x": 1 }, class: "d-ident" as const, reason: "Old." };
    expect(catalogVerdict(clean, manifest({ allowedCatalog: [entry] })).failures.join("\n")).toMatch(/stale/iu);
  });

  it("fails a key that a locale holds and English does not", () => {
    expect(catalogVerdict([...clean, leaf("de", "only.de", "x")], manifest()).failures.join("\n")).toMatch(
      /not in English/iu,
    );
  });

  it("skips an excluded key (website only) in every locale, and fails an excluded key that no catalog holds", () => {
    const excluded = [{ key: "sitePage.title", reason: "Website only (Q4)." }];
    const withSite = [...clean, ...LOCALES.map((l) => leaf(l, "sitePage.title", "OpenBot"))];
    expect(catalogVerdict(withSite, manifest()).failures.join("\n")).toContain("sitePage.title");
    expect(catalogVerdict(withSite, manifest({ excludedCatalogKeys: excluded })).failures).toEqual([]);
    expect(catalogVerdict(clean, manifest({ excludedCatalogKeys: excluded })).failures.join("\n")).toMatch(/stale/iu);
  });
});

describe("the E6 Code 2 places", () => {
  const base = LOCALES.map((l) => leaf(l, "menu.quit", "Quit E6 Code 2"));
  it("accepts exactly the listed keys", () => {
    expect(catalogVerdict(base, manifest()).failures).toEqual([]);
  });
  it("fails a key outside the list and a listed key that lacks the app name", () => {
    expect(
      catalogVerdict([...base, leaf("en", "menu.other", "Open E6 Code 2")], manifest()).failures.join("\n"),
    ).toContain("menu.other");
    expect(
      catalogVerdict([leaf("en", "menu.quit", "Quit E6 Code"), ...base.slice(1)], manifest()).failures.join("\n"),
    ).toContain("menu.quit");
  });
  it("lets a locale list its temporary exceptions exactly", () => {
    const leaves = [...base.filter((l) => l.locale !== "de"), leaf("de", "menu.quit", "E6 Code beenden")];
    expect(catalogVerdict(leaves, manifest()).failures.join("\n")).toContain("menu.quit");
    expect(catalogVerdict(leaves, manifest({ pendingAppName: { de: ["menu.quit"] } })).failures).toEqual([]);
  });
  it("knows the forms it looks for", () => {
    expect(APP_NAME_PLACES_FORMS).toEqual(["E6 Code 2"]);
  });
});

describe("extractStrings (read with the TypeScript parser)", () => {
  const withForms = (source: string, file = "a.ts") => extractStrings(source, file).filter((s) => countForms(s) > 0);

  it("reads strings, template text and JSX text, and skips comments, types, imports and regexes", () => {
    const source = `
import { x } from "@openbot/ui";
export { y } from "@openbot/ui/y";
const lazy = import("@openbot/ui/lazy");
const need = require("@openbot/ui/need");
declare module "@openbot/ambient" {}
// comment OpenBot
/* block OpenBot */
type T = "OpenBot-type";
interface I { kind: "OpenBot-kind" }
const a = "Quit OpenBot";
const b = \`Hello \${name} OpenBot \${nested(\`in OpenBot \${z}\`)}\`;
const re = /OpenBot\\//i;
export const C = () => <div aria-label="OpenBot logo" title={"T"}>Update OpenBot <b>x</b> {t("k")}</div>;
`;
    expect([...withForms(source, "a.tsx")].sort()).toEqual(
      [" OpenBot ", "OpenBot logo", "Quit OpenBot", "Update OpenBot", "in OpenBot "].sort(),
    );
  });

  it("reads a string after a division that follows an object literal (a hand-written tokenizer lost it)", () => {
    const source =
      'const half = ({ total: 4 }) / 2;\nconst a = "Quit OpenBot";\nconst b = 8 / 2;\nconst c = "OpenBot two";\n';
    expect(withForms(source)).toEqual(["Quit OpenBot", "OpenBot two"]);
    expect(withForms('const n = {}\n/ 2; const s = "OpenBot"; const q = 1 / 3;')).toEqual(["OpenBot"]);
  });

  it("resolves escapes, as the user sees the text", () => {
    expect(withForms('const a = "Open\\u0042ot"; const b = "Open\\x42ot"; const c = "Open\\u{42}ot";')).toEqual([
      "OpenBot",
      "OpenBot",
      "OpenBot",
    ]);
  });

  it("decodes entities in JSX text and attribute values, but not in a JavaScript string", () => {
    const source = '<div title="Open&#66;ot" aria-label="Open&amp;Bot">Open&#x42;ot {"Open&#66;ot"}</div>';
    expect(withForms(source, "a.tsx")).toEqual(["OpenBot", "OpenBot"]);
  });

  it("reads the string of a class that extends a call with type arguments, and a hyphenated attribute name", () => {
    const source =
      'class A extends Service<A, B>()("openbot/main/Thing") {}\nconst d = <i data-openbot-picker="true" />;';
    expect(withForms(source, "a.tsx")).toEqual(["openbot/main/Thing", "data-openbot-picker"]);
  });
});

describe("pages (parsed, not searched as text)", () => {
  it("reads every text node and every attribute value, decoded, and not comments", () => {
    const html =
      '<!doctype html><title>Open&#66;ot</title><!-- OpenBot --><meta name="description" content="Open&#x42;ot"><img alt="OpenBot logo"><p>x &amp; <b>Open&shy;Bot</b></p>';
    const strings = extractPageStrings(html).filter((s) => countForms(s) > 0);
    expect(strings.sort()).toEqual(["OpenBot", "OpenBot", "OpenBot logo", "Open\u00adBot"].sort());
  });

  it("decodes entities as a browser does", () => {
    expect(decodeEntities("Open&#66;ot &lt;b&gt; &amp;amp;")).toBe("OpenBot <b> &amp;");
    expect(decodeEntities("plain")).toBe("plain");
  });

  it("fails a page whose name is written with entities, and accepts only the exact listed string", () => {
    const pages = { "src/renderer/index.html": extractPageStrings("<title>Open&#66;ot</title><p>E6 Code</p>") };
    expect(pageVerdict(pages, manifest()).failures.join("\n")).toContain("index.html");
    const listed = manifest({ pendingPlain: [entryFor("src/renderer/index.html", "OpenBot", 1)] });
    expect(pageVerdict(pages, listed).failures).toEqual([]);
    const other = { "src/renderer/index.html": extractPageStrings("<title>OpenBot Pro</title>") };
    expect(pageVerdict(other, listed).failures.join("\n")).toMatch(/not listed|stale/iu);
  });
});

describe("codeVerdict", () => {
  const files = { "src/main/a.ts": ["Quit OpenBot", "plain"], "src/main/b.ts": ["X-OpenBot-Timestamp"] };
  const header = {
    file: "src/main/b.ts",
    text: "X-OpenBot-Timestamp",
    count: 1,
    class: "d-ident" as const,
    reason: "A header.",
  };
  const pendingA = entryFor("src/main/a.ts", "Quit OpenBot", 1);

  it("passes with exact pending and allowed strings", () => {
    expect(codeVerdict(files, manifest({ pendingCode: [pendingA], allowedCode: [header] })).failures).toEqual([]);
  });

  it("fails an unlisted string, a stale entry, a count mismatch and a stale allowed string", () => {
    expect(codeVerdict(files, manifest({ allowedCode: [header] })).failures.join("\n")).toContain("src/main/a.ts");
    expect(
      codeVerdict(
        { ...files, "src/main/a.ts": ["plain"] },
        manifest({ pendingCode: [pendingA], allowedCode: [header] }),
      ).failures.join("\n"),
    ).toMatch(/stale/iu);
    expect(
      codeVerdict(files, manifest({ pendingCode: [{ ...pendingA, count: 2 }], allowedCode: [header] })).failures.join(
        "\n",
      ),
    ).toMatch(/mismatch/iu);
    expect(
      codeVerdict(files, manifest({ pendingCode: [pendingA], allowedCode: [{ ...header, count: 2 }] })).failures.join(
        "\n",
      ),
    ).toMatch(/mismatch/iu);
    expect(
      codeVerdict(
        files,
        manifest({ pendingCode: [pendingA], allowedCode: [{ ...header, text: "gone" }] }),
      ).failures.join("\n"),
    ).toMatch(/stale|not listed/iu);
  });

  it("fails when another string with the name takes the place of a listed one (swapped hit)", () => {
    const swapped = { "src/main/a.ts": ["Another OpenBot text", "plain"], "src/main/b.ts": ["X-OpenBot-Timestamp"] };
    const failures = codeVerdict(swapped, manifest({ pendingCode: [pendingA], allowedCode: [header] })).failures.join(
      "\n",
    );
    expect(failures).toContain("src/main/a.ts");
    expect(failures).toMatch(/not listed/iu);
    expect(failures).toMatch(/stale/iu);
  });

  it("fails an entry for a file that is not scanned, and an empty scan", () => {
    expect(
      codeVerdict(
        files,
        manifest({ pendingCode: [pendingA, entryFor("src/main/gone.ts", "OpenBot", 1)], allowedCode: [header] }),
      ).failures.join("\n"),
    ).toContain("src/main/gone.ts");
    expect(codeVerdict({}, manifest()).failures.join("\n")).toMatch(/read nothing/iu);
  });

  it("never prints the text of a hit", () => {
    expect(
      codeVerdict({ "src/main/a.ts": ["Quit OpenBot SECRET-WORDS"] }, manifest()).failures.join("\n"),
    ).not.toContain("SECRET-WORDS");
  });
});

describe("code strings by hash (long strings)", () => {
  const long = `const slot = Symbol.for("openbot.pi.mcpServers"); ${"x".repeat(450)}`;
  const entry = {
    file: "src/main/a.ts",
    textSha256: textHash(long),
    textStart: long.slice(0, 40),
    count: 1,
    class: "d-ident" as const,
    reason: "A script that is injected into a page; its names are identifiers (D3).",
  };
  const files = { "src/main/a.ts": [long, "plain"] };

  it("passes when the string is exactly the one listed", () => {
    expect(codeVerdict(files, manifest({ allowedCode: [entry] })).failures).toEqual([]);
  });

  it("fails when the string changed by one character, and when the start differs", () => {
    const changed = { "src/main/a.ts": [`${long}!`, "plain"] };
    expect(codeVerdict(changed, manifest({ allowedCode: [entry] })).failures.join("\n")).toMatch(/stale|not listed/iu);
    expect(
      codeVerdict(files, manifest({ allowedCode: [{ ...entry, textStart: "something else" }] })).failures.join("\n"),
    ).toMatch(/stale|not listed/iu);
  });

  it("lists a long pending string by hash through the same helper", () => {
    const pending = entryFor("src/main/a.ts", long, 1);
    expect(pending.textSha256).toBeDefined();
    expect(codeVerdict(files, manifest({ pendingCode: [pending] })).failures).toEqual([]);
  });

  it("needs a text, or a hash with its start, and not both", () => {
    const neither = { file: "a.ts", count: 1, class: "d-ident", reason: "x" };
    expect(manifestVerdict({ ...manifest(), allowedCode: [neither] }, LOCALES).failures.join("\n")).toMatch(/text/iu);
    const both = { ...neither, text: "x", textSha256: "abc", textStart: "x" };
    expect(manifestVerdict({ ...manifest(), allowedCode: [both] }, LOCALES).failures.join("\n")).toMatch(/text/iu);
    expect(manifestVerdict({ ...manifest(), allowedCode: [entry] }, LOCALES).failures).toEqual([]);
  });
});

describe("rootsVerdict", () => {
  it("requires every child of a classified parent to be scanned or excluded", () => {
    const m = manifest();
    expect(rootsVerdict({ apps: ["auth-api"], src: ["main"] }, m).failures).toEqual([]);
    expect(rootsVerdict({ apps: ["auth-api", "new-app"], src: ["main"] }, m).failures.join("\n")).toContain(
      "apps/new-app",
    );
  });
  it("fails a root that is both scanned and excluded", () => {
    const m = manifest({ excludedRoots: [{ path: "src/main", reason: "x", issue: "y" }] });
    expect(rootsVerdict({ apps: [], src: ["main"] }, m).failures.join("\n")).toMatch(/both/iu);
  });
});

describe("manifestVerdict", () => {
  it("accepts the shape and rejects patterns, unknown fields, missing reasons and duplicates", () => {
    expect(manifestVerdict(manifest(), LOCALES).failures).toEqual([]);
    const withPattern = {
      ...manifest(),
      allowedCode: [{ file: "a.ts", regex: "Open.*", count: 1, class: "d-ident", reason: "x" }],
    };
    expect(manifestVerdict(withPattern, LOCALES).failures.join("\n")).toMatch(/unknown field/iu);
    const noReason = manifest({
      allowedCode: [{ file: "a.ts", text: "OpenBot", count: 1, class: "d-ident", reason: "" }],
    });
    expect(manifestVerdict(noReason, LOCALES).failures.join("\n")).toMatch(/reason/iu);
    const dup = manifest({
      allowedCode: [
        { file: "a.ts", text: "OpenBot", count: 1, class: "d-ident", reason: "x" },
        { file: "a.ts", text: "OpenBot", count: 1, class: "d-ident", reason: "x" },
      ],
    });
    expect(manifestVerdict(dup, LOCALES).failures.join("\n")).toMatch(/duplicate/iu);
    expect(manifestVerdict({ ...manifest(), locales: LOCALES.slice(1) }, LOCALES).failures.join("\n")).toMatch(
      /locales/iu,
    );
    expect(manifestVerdict({ ...manifest(), version: 2 }, LOCALES).failures.join("\n")).toMatch(/version/iu);
  });
});

describe("licenseVerdict", () => {
  const builder = "files:\n  - out/**/*\n  - package.json\n  - LICENSE\n  - NOTICE\nextraResources:\n";
  it("passes the shipped files", () => {
    expect(licenseVerdict({ license, notice, builder }, manifest()).failures).toEqual([]);
  });
  it("fails a changed license text, a changed Required Notice line, a changed attribution block and a changed derivation line", () => {
    const m = manifest();
    expect(
      licenseVerdict({ license: license.replace("Copyright X", "Copyright Y"), notice, builder }, m).failures.join(
        "\n",
      ),
    ).toMatch(/license text/iu);
    expect(licenseVerdict({ license: `${license}\n`, notice, builder }, m).failures.join("\n")).toMatch(
      /license text/iu,
    );
    expect(
      licenseVerdict(
        { license, notice: notice.replace("Copyright 2026 X", "Copyright 2026 Y"), builder },
        m,
      ).failures.join("\n"),
    ).toMatch(/attribution/iu);
    expect(
      licenseVerdict(
        { license, notice: notice.replace("derived from OpenBot commit abc", "derived from E6"), builder },
        m,
      ).failures.join("\n"),
    ).toMatch(/derivation/iu);
  });
  it("fails when the app text of NOTICE still says OpenBot", () => {
    expect(
      licenseVerdict(
        { license, notice: notice.replace("E6 Code can download", "OpenBot can download"), builder },
        manifest(),
      ).failures.join("\n"),
    ).toMatch(/NOTICE/u);
  });
  it("fails when a file is no longer packaged", () => {
    expect(
      licenseVerdict({ license, notice, builder: builder.replace("  - NOTICE\n", "") }, manifest()).failures.join("\n"),
    ).toContain("NOTICE");
  });
  it("fails when a Required Notice line is missing from the license", () => {
    const changed = manifest({
      license: { ...manifest().license, requiredNoticeLines: ["Required Notice: Not there."] },
    });
    expect(licenseVerdict({ license, notice, builder }, changed).failures.join("\n")).toMatch(/Required Notice/u);
  });
});

describe("the real tree", () => {
  const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
  const real: BrandManifest = JSON.parse(read("scripts/e6-brand-manifest.json"));

  it("has a valid manifest for the app's own locales", () => {
    expect(manifestVerdict(real, TRANSLATED_LOCALES).failures).toEqual([]);
  });

  it("keeps the license terms, both Required Notice lines, the attribution block and the derivation line", () => {
    const files = { license: read("LICENSE"), notice: read("NOTICE"), builder: read("electron-builder.yml") };
    expect(licenseVerdict(files, real).failures).toEqual([]);
  });

  it("has an English catalog without the old name, except the exact identifier tokens of the manifest", () => {
    const { leaves, problems } = readEffectiveCatalogs(["en"]);
    expect(problems).toEqual([]);
    const english: BrandManifest = { ...real, locales: ["en"], pendingCatalog: {}, pendingAppName: {} };
    expect(catalogVerdict(leaves, english).failures).toEqual([]);
  });

  it("never lists the source locale as pending", () => {
    expect(Object.keys(real.pendingCatalog)).not.toContain("en");
    expect(Object.keys(real.pendingAppName)).not.toContain("en");
  });
});

describe("the last precision cases of Reviewer's round", () => {
  it("finds the name written with any Unicode dash, and in compatibility forms (NFKC)", () => {
    for (const dash of ["\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\ufe63", "-"])
      expect(countForms(`Open${dash}Bot`), `U+${dash.codePointAt(0)?.toString(16)}`).toBe(1);
    expect(countForms("\uff2f\uff50\uff45\uff4e\uff22\uff4f\uff54")).toBe(1);
    expect(countForms("Open\u2011bottle")).toBe(0);
  });

  it("fails a page title that spells the name with a Unicode hyphen", () => {
    for (const title of ["Open&#x2010;Bot", "Open&#8209;Bot", "Open\u2010Bot"]) {
      const pages = { "src/renderer/index.html": extractPageStrings(`<title>${title}</title>`) };
      expect(pageVerdict(pages, manifest()).failures.join("\n"), title).toContain("index.html");
    }
  });

  it("does not let a changed long string pass when it differs only by a lone surrogate", () => {
    const long = (unit: string) => `Quit OpenBot ${"x".repeat(450)} ${unit} end`;
    const listed = manifest({ pendingCode: [entryFor("src/main/a.ts", long("\ud800"), 1)] });
    expect(codeVerdict({ "src/main/a.ts": [long("\ud800")] }, listed).failures).toEqual([]);
    const failures = codeVerdict({ "src/main/a.ts": [long("\ud801")] }, listed).failures.join("\n");
    expect(failures).toMatch(/not listed/iu);
    expect(failures).toMatch(/stale/iu);
  });

  it("fails when a hit moves from the app catalog to different phone-app copy under the same locale, key and form", () => {
    const base = [leaf("en", "app.x", "E6 Code"), ...LOCALES.slice(1).map((l) => leaf(l, "app.x", "x"))];
    const inApp = [...base.filter((l) => l.locale !== "pl"), leaf("pl", "app.x", "OpenBot app copy")];
    const listed = computeLedgers(inApp, {}, {}, manifest()).pendingCatalog;
    expect(catalogVerdict(inApp, manifest({ pendingCatalog: listed })).failures).toEqual([]);
    const moved = [
      ...base.filter((l) => l.locale !== "pl"),
      leaf("pl", "app.x", "OpenBot different phone copy", "", "mobile"),
    ];
    expect(catalogVerdict(moved, manifest({ pendingCatalog: listed })).failures.length).toBeGreaterThan(0);
    const edited = [...base.filter((l) => l.locale !== "pl"), leaf("pl", "app.x", "OpenBot other app copy")];
    expect(catalogVerdict(edited, manifest({ pendingCatalog: listed })).failures.length).toBeGreaterThan(0);
  });
});

describe("website-only catalog keys stay out of the apps", () => {
  const excluded = manifest({ excludedCatalogKeys: [{ key: "sitePage.contact.title", reason: "Website only (Q4)." }] });

  it("fails when a desktop, package or phone source names an excluded key", () => {
    const failures = excludedKeyVerdict(
      { "src/main/a.ts": ["x", "sitePage.contact.title"], "apps/mobile/src/b.ts": ["sitePage.contact.title"] },
      excluded,
    ).failures.join("\n");
    expect(failures).toContain("src/main/a.ts");
    expect(failures).toContain("apps/mobile/src/b.ts");
    expect(failures).not.toContain("SECRET");
  });

  it("fails a key that is built at run time from the sitePage prefix", () => {
    expect(excludedKeyVerdict({ "src/main/a.ts": ["sitePage.contact."] }, excluded).failures.join("\n")).toContain(
      "src/main/a.ts",
    );
  });

  it("fails a prefix of an excluded key with no trailing dot (every dotted ancestor is forbidden)", () => {
    const source = "const section = 'sitePage.billing' as const; export const key = `${section}.pageTitle` as const;";
    const strings = { "src/main/a.ts": extractStrings(source, "a.ts") };
    expect(
      excludedKeyVerdict(
        strings,
        manifest({ excludedCatalogKeys: [{ key: "sitePage.billing.pageTitle", reason: "x" }] }),
      ).failures.join("\n"),
    ).toContain("src/main/a.ts");
    for (const text of ["sitePage", "sitePage.billing", "sitePage.billing."])
      expect(
        excludedKeyVerdict(
          { "src/main/a.ts": [text] },
          manifest({ excludedCatalogKeys: [{ key: "sitePage.billing.pageTitle", reason: "x" }] }),
        ).failures.length,
        text,
      ).toBe(1);
  });

  it("lets the website use its own keys, and other sources use other keys", () => {
    expect(
      excludedKeyVerdict(
        { "apps/auth-api/src/page.ts": ["sitePage.contact.title"], "src/main/a.ts": ["menu.quit", "sitePageX"] },
        excluded,
      ).failures,
    ).toEqual([]);
  });
});

describe("glossary rules for the locales that are done", () => {
  const VAULT = "Shared with E6 Code";
  const base = (locale: string, vault: string, github: string) => [
    leaf("en", "a.vault", `Create a folder named “${VAULT}”.`),
    leaf("en", "a.github", "The GitHub App is not installed."),
    leaf(locale, "a.vault", vault),
    leaf(locale, "a.github", github),
  ];
  /** A manifest that pins the given vault keys, as the real one does for the app's catalog. */
  const pins = (sentenceKeys: string[], labelKeys: string[] = [], over: Partial<BrandManifest> = {}) =>
    manifest({ locales: ["en", "es"], vaultName: { sentenceKeys, labelKeys }, ...over });
  const done = pins(["a.vault"], [], { githubAppKeys: ["a.github"] });

  it("passes when the vault name is in the locale's own marks and GitHub App is kept", () => {
    const two = pins(["a.vault"], [], { locales: ["en", "es", "ja"], githubAppKeys: ["a.github"] });
    const leaves = [
      ...base("es", `Crea una carpeta «${VAULT}».`, "La GitHub App no está instalada."),
      ...base("ja", `「${VAULT}」を作成します。`, "GitHub App はありません。").filter((l) => l.locale === "ja"),
    ];
    expect(glossaryVerdict(leaves, two).failures).toEqual([]);
  });

  it("fails a vault name with English curly quotes, with no marks, or with the marks of another locale", () => {
    for (const vault of [`Crea “${VAULT}”.`, `Crea ${VAULT}.`, `Crea 「${VAULT}」.`])
      expect(glossaryVerdict(base("es", vault, "La GitHub App no está."), done).failures.join("\n"), vault).toContain(
        "a.vault",
      );
  });

  it("fails a vault name that was translated, though it is in the locale's marks (the real Italian value, and a Spanish one)", () => {
    const english = [leaf("en", "a.help", `Create a vault named “${VAULT}” and use it.`), leaf("en", "a.label", VAULT)];
    const italian = glossaryVerdict(
      [
        ...english,
        leaf("it", "a.help", "Crea una cassaforte «Condiviso con E6 Code» e usala."),
        leaf("it", "a.label", VAULT),
      ],
      pins(["a.help"], ["a.label"], { locales: ["en", "it"] }),
    ).failures.join("\n");
    expect(italian).toContain("a.help");
    const spanish = glossaryVerdict(
      [
        ...english,
        leaf("es", "a.help", "Crea una bóveda «Compartido con E6 Code» y úsala."),
        leaf("es", "a.label", VAULT),
      ],
      pins(["a.help"], ["a.label"]),
    ).failures.join("\n");
    expect(spanish).toContain("a.help");
    expect(spanish).not.toContain("a.label");
  });

  it("requires a bare-label key to equal the name exactly in a finished locale (no translation, no marks)", () => {
    const english = [leaf("en", "a.label", VAULT)];
    const itDone = pins([], ["a.label"], { locales: ["en", "it"] });
    expect(glossaryVerdict([...english, leaf("it", "a.label", VAULT)], itDone).failures).toEqual([]);
    for (const value of ["Condiviso con E6 Code", `«${VAULT}»`, ` ${VAULT}`, `${VAULT}.`])
      expect(glossaryVerdict([...english, leaf("it", "a.label", value)], itDone).failures.join("\n"), value).toContain(
        "a.label",
      );
  });

  it("fails a value that lacks the vault name when the English value has it, and accepts a bare-name label", () => {
    const english = [leaf("en", "a.help", `Use “${VAULT}”.`), leaf("en", "a.label", VAULT)];
    const both = pins(["a.help"], ["a.label"]);
    const bare = glossaryVerdict([...english, leaf("es", "a.help", "Úsala."), leaf("es", "a.label", VAULT)], both);
    expect(bare.failures.join("\n")).toContain("a.help");
    const ok = glossaryVerdict(
      [...english, leaf("es", "a.help", `Úsala «${VAULT}».`), leaf("es", "a.label", VAULT)],
      both,
    );
    expect(ok.failures).toEqual([]);
  });

  it("lets a value that is only the vault name (a field label) stand without marks", () => {
    const leaves = [leaf("en", "a.label", VAULT), leaf("es", "a.label", VAULT)];
    expect(glossaryVerdict(leaves, pins([], ["a.label"])).failures).toEqual([]);
  });

  it("accepts spaces or no-break spaces inside French marks", () => {
    const leaves = base("fr", `Créez « ${VAULT} ».`, "La GitHub App n’est pas installée.");
    const french = pins(["a.vault"], [], { locales: ["en", "fr"], githubAppKeys: ["a.github"] });
    expect(glossaryVerdict(leaves, french).failures).toEqual([]);
    expect(glossaryVerdict(base("fr", `Créez «\u00a0${VAULT}\u00a0».`, "La GitHub App"), french).failures).toEqual([]);
  });

  it("fails a translated GitHub App", () => {
    const failures = glossaryVerdict(
      base("es", `Crea «${VAULT}».`, "La aplicación de GitHub no está instalada."),
      done,
    ).failures.join("\n");
    expect(failures).toContain("a.github");
  });

  it("does not check a locale that still has pending entries", () => {
    const pending = pins(["a.vault"], [], {
      locales: ["en", "es"],
      pendingCatalog: { es: { "app:x@abc": 1 } },
      githubAppKeys: ["a.github"],
    });
    expect(glossaryVerdict(base("es", `Crea “${VAULT}”.`, "aplicación de GitHub"), pending).failures).toEqual([]);
  });
});

describe("the vault keys are pinned in the manifest, and English is judged (T10, QA)", () => {
  const VAULT = "Shared with E6 Code";
  const quoted = `“${VAULT}”`;
  const only = manifest({
    locales: ["en"],
    vaultName: { sentenceKeys: ["a.help"], labelKeys: ["a.label"] },
  });
  const withSpanish = manifest({ ...only, locales: ["en", "es"] });
  const english = (help = `Create a folder named ${quoted}.`, label = VAULT) => [
    leaf("en", "a.help", help),
    leaf("en", "a.label", label),
  ];
  const failuresOf = (leaves: Parameters<typeof glossaryVerdict>[0], pinned = only) =>
    glossaryVerdict(leaves, pinned).failures;

  it("passes the pinned English values as they are", () => {
    expect(failuresOf(english())).toEqual([]);
    expect(failuresOf(english(`${quoted} is read-only. Keep logins in ${quoted}.`))).toEqual([]);
  });

  it("fails a pinned English sentence that lost the name, or its English quotes on any mention", () => {
    for (const help of [
      "Create a folder named Shared with QA.",
      "Create a folder named “Shared with QA”.",
      "Create a folder named “Shared with E6 code”.",
      "Create a folder for your logins.",
      `Create a folder named ${VAULT}.`,
      `Create a folder named "${VAULT}".`,
      `Create a folder named «${VAULT}».`,
      `Create a folder named “ ${VAULT} ”.`,
      `Create ${quoted}, then open ${VAULT}.`,
    ]) {
      const failures = failuresOf(english(help));
      expect(failures, help).toHaveLength(1);
      expect(failures[0], help).toContain("Catalog of en key a.help:");
    }
  });

  it("fails a pinned English label that is not exactly the name", () => {
    for (const label of ["Shared with QA", "Shared with E6 code", quoted, `${VAULT}.`, ` ${VAULT}`, "Vault name"]) {
      const failures = failuresOf(english(undefined, label));
      expect(failures, label).toHaveLength(1);
      expect(failures[0], label).toContain("Catalog of en key a.label:");
    }
  });

  it("fails a pinned key that the English catalog no longer holds", () => {
    expect(failuresOf([leaf("en", "a.label", VAULT)]).join("\n")).toContain("Catalog of en key a.help:");
    expect(failuresOf([leaf("en", "a.help", `Use ${quoted}.`)]).join("\n")).toContain("Catalog of en key a.label:");
    expect(failuresOf([])).toHaveLength(2);
  });

  it("fails a new English value that holds the vault name and is not pinned, however it is spaced or cased", () => {
    for (const value of [
      `Move logins into ${quoted}.`,
      VAULT,
      "Open shared with e6 code.",
      "Open Shared with E6\u00a0Code.",
      "Open Shared  with E6 Code.",
      "Open Shared with E6 Co\u200bde.",
    ]) {
      const failures = failuresOf([...english(), leaf("en", "a.new", value)]);
      expect(failures, value).toHaveLength(1);
      expect(failures[0], value).toContain("Catalog of en key a.new:");
    }
    expect(failuresOf([...english(), leaf("en", "a.new", "Shared with your team in E6 Code.")])).toEqual([]);
  });

  it("judges every family that holds a pinned key", () => {
    const failures = failuresOf([...english(), leaf("en", "a.help", `Use ${VAULT}.`, "", "mobile")]);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("Catalog of en key a.help:");
  });

  it("still judges a finished locale's pinned keys when the English value no longer names the vault", () => {
    const failures = failuresOf(
      [
        ...english("Create a folder named Shared with QA.", "Shared with QA"),
        leaf("es", "a.help", "Crea una carpeta «Compartido con E6 Code»."),
        leaf("es", "a.label", "Compartido"),
      ],
      withSpanish,
    ).join("\n");
    for (const key of ["en key a.help", "en key a.label", "es key a.help", "es key a.label"])
      expect(failures, key).toContain(`Catalog of ${key}:`);
  });

  it("judges English also while another locale still has pending entries, and echoes no text", () => {
    const pending = manifest({ ...withSpanish, pendingCatalog: { es: { "app:x@abc": 1 } } });
    const failures = failuresOf(english("Create a folder named Shared with QA."), pending);
    expect(failures).toHaveLength(1);
    expect(failures.join("")).not.toContain("Shared with QA");
  });

  it("refuses a manifest without the pinned set, and a key that is pinned twice", () => {
    const { vaultName: _removed, ...without } = only;
    expect(manifestVerdict({ ...without, locales: LOCALES }, LOCALES).failures.join("\n")).toContain("not valid");
    for (const vaultName of [
      { sentenceKeys: ["a.help"], labelKeys: ["a.help"] },
      { sentenceKeys: ["a.help", "a.help"], labelKeys: [] },
    ])
      expect(manifestVerdict(manifest({ vaultName }), LOCALES).failures.join("\n")).toContain(
        "duplicate entry vault-key:a.help",
      );
  });

  describe("on the real manifest and English catalog", () => {
    const real = (): BrandManifest => JSON.parse(readFileSync(join(ROOT, "scripts/e6-brand-manifest.json"), "utf8"));
    const SENTENCES = [
      "connector.bitwarden.scope",
      "connector.bitwarden.scopeHost",
      "connector.bitwarden.setup",
      "connector.bitwarden.setupHost",
      "connector.onePassword.howItWorks",
      "connector.onePassword.stepVaultDescription",
      "error.connector.bitwardenFailed",
      "error.connector.bitwardenFolderMissing",
      "error.connector.bitwardenHostFailed",
      "error.connector.protonPassSetupFailed",
      "mobile.server.connectors.bitwarden.howItWorks",
    ];
    const LABELS = [
      "connector.bitwarden.folderName",
      "connector.protonPass.vaultName",
      "mobile.server.connectors.bitwarden.folderName",
    ];

    const englishOnly = (): BrandManifest => ({ ...real(), locales: ["en"] });

    it("pins exactly the 11 sentence keys and the 3 label keys, and they pass", () => {
      expect(real().vaultName).toEqual({ sentenceKeys: SENTENCES, labelKeys: LABELS });
      expect(glossaryVerdict(readEffectiveCatalogs(["en"]).leaves, englishOnly()).failures).toEqual([]);
    });

    it("fails QA's two mutations (a renamed vault, missing English quotes) on each pinned key", () => {
      const { leaves } = readEffectiveCatalogs(["en"]);
      const mutations = [
        ...SENTENCES.flatMap((key) => [
          { key, from: quoted, to: "Shared with QA" },
          { key, from: quoted, to: VAULT },
        ]),
        ...LABELS.flatMap((key) => [
          { key, from: VAULT, to: "Shared with QA" },
          { key, from: VAULT, to: quoted },
        ]),
      ];
      expect(mutations).toHaveLength(28);
      for (const { key, from, to } of mutations) {
        const changed = leaves.map((entry) =>
          entry.key === key ? { ...entry, value: entry.value.replace(from, to) } : entry,
        );
        expect(
          changed.filter((entry, index) => entry.value !== leaves[index]?.value).map((entry) => entry.key),
          `${key} -> ${to}`,
        ).toEqual([key]);
        const failures = glossaryVerdict(changed, englishOnly()).failures;
        expect(failures, `${key} -> ${to}`).toHaveLength(1);
        expect(failures[0], `${key} -> ${to}`).toContain(`Catalog of en key ${key}:`);
      }
    });
  });
});

describe("the GitHub App keys are pinned in the manifest, and English is judged (T10)", () => {
  const only = manifest({ locales: ["en"], githubAppKeys: ["a.github"] });
  const withSpanish = manifest({ ...only, locales: ["en", "es"] });
  const english = (value = "The GitHub App is not installed.") => [leaf("en", "a.github", value)];
  const failuresOf = (leaves: Parameters<typeof glossaryVerdict>[0], pinned = only) =>
    glossaryVerdict(leaves, pinned).failures;

  it("passes a pinned English value that holds the exact name", () => {
    for (const value of [
      "The GitHub App is not installed.",
      "Open the GitHub App's settings.",
      "Install the GitHub App",
      "“GitHub App”",
    ])
      expect(failuresOf(english(value)), value).toEqual([]);
  });

  it("fails a pinned English value that renamed, translated or respelled the name", () => {
    for (const value of [
      "The GitHub integration is not installed.",
      "The GitHub Application is not installed.",
      "The GitHub Apps are not installed.",
      "The GitHub app is not installed.",
      "The GitHub-App is not installed.",
      "The GitHubApp is not installed.",
      "The GitHub  App is not installed.",
      "The GitHub\u00a0App is not installed.",
      "La aplicación de GitHub no está instalada.",
      "The connector is not installed.",
    ]) {
      const failures = failuresOf(english(value));
      expect(failures, value).toHaveLength(1);
      expect(failures[0], value).toContain("Catalog of en key a.github:");
    }
  });

  it("fails a pinned key that the English catalog no longer holds", () => {
    const failures = failuresOf([]);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("Catalog of en key a.github:");
  });

  it("fails a new English value that names the GitHub App and is not pinned, however it is spaced or cased", () => {
    for (const value of [
      "Install the GitHub App.",
      "install the github app.",
      "Install the GitHub-App.",
      "Install the GitHub\u2013App.",
      "Install the GitHub\u00a0App.",
      "Install the GitHubApp.",
      "Install the Git\u200bHub App.",
      "Your GitHub apps are listed here.",
      "Install the GitHub application.",
      "GitHub App을 설치하세요.",
    ]) {
      const failures = failuresOf([...english(), leaf("en", "a.new", value)]);
      expect(failures, value).toHaveLength(1);
      expect(failures[0], value).toContain("Catalog of en key a.new:");
    }
  });

  it("does not take other words about GitHub for the name", () => {
    for (const value of [
      "GitHub appears to be offline.",
      "GitHub approval is needed.",
      "Open GitHub to apply the change.",
      "Choose GitHub repositories for the app.",
    ])
      expect(failuresOf([...english(), leaf("en", "a.new", value)]), value).toEqual([]);
  });

  it("judges every family that holds a pinned key", () => {
    const failures = failuresOf([...english(), leaf("en", "a.github", "The GitHub integration.", "", "mobile")]);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("Catalog of en key a.github:");
  });

  it("still judges a finished locale's pinned keys when the English value no longer names the GitHub App", () => {
    const failures = failuresOf(
      [
        ...english("The GitHub integration is not installed."),
        leaf("es", "a.github", "La aplicación de GitHub no está instalada."),
      ],
      withSpanish,
    ).join("\n");
    expect(failures).toContain("Catalog of en key a.github:");
    expect(failures).toContain("Catalog of es key a.github:");
  });

  it("judges English also while another locale still has pending entries, and echoes no text", () => {
    const pending = manifest({ ...withSpanish, pendingCatalog: { es: { "app:x@abc": 1 } } });
    const failures = failuresOf(english("The GitHub integration is not installed."), pending);
    expect(failures).toHaveLength(1);
    expect(failures.join("")).not.toContain("integration");
  });

  it("refuses a manifest without the pinned set, and a key that is pinned twice", () => {
    const { githubAppKeys: _removed, ...without } = only;
    expect(manifestVerdict({ ...without, locales: LOCALES }, LOCALES).failures.join("\n")).toContain("not valid");
    expect(
      manifestVerdict(manifest({ githubAppKeys: ["a.github", "a.github"] }), LOCALES).failures.join("\n"),
    ).toContain("duplicate entry github-app-key:a.github");
  });

  describe("on the real manifest and catalogs", () => {
    const real = (): BrandManifest => JSON.parse(readFileSync(join(ROOT, "scripts/e6-brand-manifest.json"), "utf8"));
    const KEYS = [
      "connector.github.noRepositories",
      "connector.github.repositoriesDescription",
      "error.connector.githubClientUnknown",
      "error.connector.githubDeviceFlowDisabled",
      "error.connector.githubUnavailable",
      "error.workflow.githubNoAccess",
      "error.workflow.githubNoWrite",
      "mobile.server.connectors.github.noRepositories",
      "mobile.server.connectors.github.repositoriesFooter",
    ];

    const englishOnly = (): BrandManifest => ({ ...real(), locales: ["en"] });

    it("pins exactly the 9 keys, and they pass", () => {
      expect(real().githubAppKeys).toEqual(KEYS);
      expect(glossaryVerdict(readEffectiveCatalogs(["en"]).leaves, englishOnly()).failures).toEqual([]);
    });

    it("fails a renamed or translated English name on each pinned key", () => {
      const { leaves } = readEffectiveCatalogs(["en"]);
      const mutations = KEYS.flatMap((key) =>
        ["GitHub integration", "GitHub Application", "aplicación de GitHub"].map((to) => ({ key, to })),
      );
      expect(mutations).toHaveLength(27);
      for (const { key, to } of mutations) {
        const changed = leaves.map((entry) =>
          entry.key === key ? { ...entry, value: entry.value.replaceAll("GitHub App", to) } : entry,
        );
        expect(
          changed.filter((entry, index) => entry.value !== leaves[index]?.value).map((entry) => entry.key),
          `${key} -> ${to}`,
        ).toEqual([key]);
        const failures = glossaryVerdict(changed, englishOnly()).failures;
        expect(failures, `${key} -> ${to}`).toHaveLength(1);
        expect(failures[0], `${key} -> ${to}`).toContain(`Catalog of en key ${key}:`);
      }
    });

    it("fails a finished locale that translated the name on each pinned key, also with English renamed", () => {
      const { leaves } = readEffectiveCatalogs(["en", "es"]);
      for (const key of KEYS) {
        const changed = leaves.map((entry) =>
          entry.key === key ? { ...entry, value: entry.value.replaceAll("GitHub App", "GitHub integration") } : entry,
        );
        const failures = glossaryVerdict(changed, { ...real(), locales: ["en", "es"] }).failures;
        expect(failures, key).toHaveLength(2);
        expect(failures.join("\n"), key).toContain(`Catalog of en key ${key}:`);
        expect(failures.join("\n"), key).toContain(`Catalog of es key ${key}:`);
      }
    });
  });
});

describe("every finished locale serves every pinned key as a single string (T10, Reviewer)", () => {
  const VAULT = "Shared with E6 Code";
  const only = manifest({
    locales: ["en", "es"],
    vaultName: { sentenceKeys: ["a.help"], labelKeys: ["a.label"] },
    githubAppKeys: ["a.github"],
  });
  const TEXTS: Readonly<Record<string, readonly [string, string]>> = {
    "a.help": [`Create a folder named “${VAULT}”.`, `Crea una carpeta «${VAULT}».`],
    "a.label": [VAULT, VAULT],
    "a.github": ["The GitHub App is not installed.", "La GitHub App no está instalada."],
  };
  const KEYS = Object.keys(TEXTS);
  const complete = () => Object.entries(TEXTS).flatMap(([key, [en, es]]) => [leaf("en", key, en), leaf("es", key, es)]);
  const failuresOf = (leaves: Parameters<typeof glossaryVerdict>[0], pinned = only) =>
    glossaryVerdict(leaves, pinned).failures;

  it("passes a finished locale that holds every pinned key as a string", () => {
    expect(failuresOf(complete())).toEqual([]);
  });

  it("fails a pinned key that a finished locale does not hold, so the app would show the English text", () => {
    for (const key of KEYS) {
      const failures = failuresOf(complete().filter((entry) => entry.locale !== "es" || entry.key !== key));
      expect(failures, key).toHaveLength(1);
      expect(failures[0], key).toContain(`Catalog of es key ${key}:`);
    }
  });

  it("fails a pinned key held as plural forms, whatever the forms say", () => {
    for (const key of KEYS) {
      const failures = failuresOf(
        complete().flatMap((entry) =>
          entry.locale === "es" && entry.key === key
            ? ["one", "other"].map((form) => ({ ...entry, leaf: form }))
            : [entry],
        ),
      );
      expect(failures, key).toHaveLength(1);
      expect(failures[0], key).toContain(`Catalog of es key ${key}:`);
      expect(failures[0], key).toContain("single string");
    }
  });

  it("does not ask a locale with pending entries for the pinned keys", () => {
    const pending = manifest({ ...only, pendingCatalog: { es: { "app:x@abc": 1 } } });
    expect(
      failuresOf(
        complete().filter((entry) => entry.locale === "en"),
        pending,
      ),
    ).toEqual([]);
  });

  /** What a test catalog serves: the same shape that the app's loaders return. */
  type Messages = Parameters<typeof flattenMessages>[1];

  /** The app and mobile catalogs both serve `a.help` in English; `spanish` says what each serves in Spanish. */
  const twoCatalogs = (spanish: { app: Messages; mobile: Messages }) => {
    const rest = (index: 0 | 1): Messages =>
      Object.fromEntries(Object.entries(TEXTS).map(([key, pair]) => [key, pair[index]]));
    const held: CatalogFamily[] = [
      { name: "app", load: (locale) => (locale === "en" ? rest(0) : { ...rest(1), ...spanish.app }) },
      {
        name: "mobile",
        load: (locale) => (locale === "en" ? { "a.help": TEXTS["a.help"]?.[0] } : spanish.mobile),
      },
    ];
    return failuresOf(readEffectiveCatalogs(["en", "es"], held).leaves);
  };
  const spanishHelp = `Crea una carpeta «${VAULT}».`;

  it("asks every catalog that serves a key in English for it, also when two hold the same text", () => {
    expect(twoCatalogs({ app: {}, mobile: { "a.help": spanishHelp } })).toEqual([]);
    const missing = twoCatalogs({ app: {}, mobile: {} });
    expect(missing).toHaveLength(1);
    expect(missing[0]).toContain("Catalog of es key a.help:");
    expect(missing[0]).toContain("mobile");
    const plural = twoCatalogs({ app: {}, mobile: { "a.help": { one: spanishHelp, other: spanishHelp } } });
    expect(plural).toHaveLength(1);
    expect(plural[0]).toContain("single string");
  });

  it("fails an English pinned key held as plural forms in one catalog", () => {
    const english = manifest({ ...only, locales: ["en"] });
    const failures = failuresOf(
      [...complete().filter((entry) => entry.locale === "en"), leaf("en", "a.help", "A folder.", "other", "mobile")],
      english,
    );
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("Catalog of en key a.help:");
  });

  describe("on the real manifest and catalogs", () => {
    const real = (): BrandManifest => JSON.parse(readFileSync(join(ROOT, "scripts/e6-brand-manifest.json"), "utf8"));
    const pinnedKeys = () => {
      const { vaultName, githubAppKeys } = real();
      return [...vaultName.sentenceKeys, ...vaultName.labelKeys, ...githubAppKeys];
    };

    it("passes in all 15 locales", () => {
      expect(glossaryVerdict(readEffectiveCatalogs(real().locales).leaves, real()).failures).toEqual([]);
    });

    /** The app's own catalog loaders, with one locale's keys changed; `undefined` takes a key out. */
    type Changes = ReadonlyMap<string, Messages[string] | undefined>;
    const reshaped = (locale: string, changes: Changes): CatalogFamily[] =>
      CATALOG_FAMILIES.map((family) => ({
        name: family.name,
        load: (asked) => {
          const loaded = family.load(asked);
          if (asked !== locale || typeof loaded !== "object" || loaded === null) return loaded;
          return Object.fromEntries(
            Object.entries(loaded).flatMap(([key, value]) => {
              if (!changes.has(key)) return [[key, value]];
              const next = changes.get(key);
              return next === undefined ? [] : [[key, next]];
            }),
          );
        },
      }));
    const shapeFailures = (locale: string, changes: Changes) =>
      glossaryVerdict(readEffectiveCatalogs(["en", locale], reshaped(locale, changes)).leaves, {
        ...real(),
        locales: ["en", locale],
      }).failures;

    it("fails Reviewer's three shapes through the app's loaders", () => {
      const forms = { one: "Compartido con E6 Code", other: "Compartido con E6 Code" };
      const shapes: readonly (readonly [string, Changes])[] = [
        ["es", new Map([["connector.bitwarden.setup", undefined]])],
        [
          "nl",
          new Map([
            ["mobile.server.connectors.bitwarden.howItWorks", undefined],
            ["mobile.server.connectors.bitwarden.folderName", undefined],
          ]),
        ],
        ["es", new Map([["connector.bitwarden.folderName", forms]])],
      ];
      for (const [locale, changes] of shapes) {
        const keys = [...changes.keys()];
        const failures = shapeFailures(locale, changes);
        expect(failures, keys.join()).toHaveLength(keys.length);
        for (const key of keys) expect(failures.join("\n"), key).toContain(`Catalog of ${locale} key ${key}:`);
      }
    });

    it("fails every pinned key that any translation drops, makes plural or takes out of one of its catalogs", () => {
      const { leaves } = readEffectiveCatalogs(real().locales);
      const keys = pinnedKeys();
      // Only the pinned keys' entries: the other values matter only to the English search for unpinned mentions.
      const pinned = new Set(keys);
      const held = leaves.filter((entry) => pinned.has(entry.key));
      const english = held.filter((entry) => entry.locale === "en");
      let cases = 0;
      let catalogCases = 0;
      for (const locale of TRANSLATED_LOCALES.filter((candidate) => candidate !== "en")) {
        const own = [...english, ...held.filter((entry) => entry.locale === locale)];
        const judged = (changed: typeof own) =>
          glossaryVerdict(changed, { ...real(), locales: ["en", locale] }).failures;
        for (const key of keys) {
          const target = own.find((entry) => entry.locale === locale && entry.key === key);
          expect(target, `${locale} ${key}`).toBeDefined();
          if (target === undefined) continue;
          const swapped = (...next: typeof own) => own.flatMap((entry) => (entry === target ? next : [entry]));
          const shapes = [swapped(), swapped({ ...target, leaf: "one" }, { ...target, leaf: "other" })];
          for (const changed of shapes) {
            const failures = judged(changed);
            expect(failures, `${locale} ${key}`).toHaveLength(1);
            expect(failures[0], `${locale} ${key}`).toContain(`Catalog of ${locale} key ${key}:`);
            cases += 1;
          }
          const catalogs = [target.family, ...(target.alsoIn ?? [])];
          if (catalogs.length === 1) continue;
          for (const taken of catalogs) {
            const [family, ...alsoIn] = catalogs.filter((name) => name !== taken);
            if (family === undefined) continue;
            const failures = judged(swapped({ ...target, family, alsoIn }));
            expect(failures, `${locale} ${key} without ${taken}`).toHaveLength(1);
            expect(failures[0], `${locale} ${key} without ${taken}`).toContain(taken);
            catalogCases += 1;
          }
        }
      }
      // 14 translations, 23 keys, 2 shapes; 9 of the keys are served by 3 catalogs each.
      expect(cases).toBe(14 * 23 * 2);
      expect(catalogCases).toBe(14 * 9 * 3);
    });
  });
});

describe("the onboarding wordmark is in the app-name set (D1)", () => {
  const listed = manifest({
    wordmarks: [
      { file: "packages/ui/src/a.tsx", text: "E6 Code 2", reason: "Onboarding: the installed app's identity." },
      { file: "packages/ui/src/b.tsx", text: "E6 Code", reason: "Not onboarding." },
    ],
  });
  const screens = { "packages/ui/src/a.tsx": ["E6 Code 2"], "packages/ui/src/b.tsx": ["E6 Code"] };

  it("reads what each wordmark element renders: a constant of the file, a literal or plain text", () => {
    const source = `const PRODUCT_NAME = "E6 Code 2";
const OTHER = "E6 Code";
export const A = () => <div title={OTHER}><span class="account-login-wordmark">{PRODUCT_NAME}</span>
  <span class="big account-login-wordmark">{"E6 Code"}</span><b class="account-login-wordmark">E6 Code 2</b>
  <i class="account-login-wordmark">{props.name}</i><i class="account-login-title">{OTHER}</i></div>;`;
    expect(wordmarkTexts(source, "a.tsx")).toEqual(["E6 Code 2", "E6 Code", "E6 Code 2", null]);
    expect(wordmarkTexts('export const B = () => <span class="other">E6 Code</span>;', "b.tsx")).toEqual([]);
  });

  it("passes when each screen that draws the wordmark is listed once with the text it shows", () => {
    expect(wordmarkVerdict(screens, listed).failures).toEqual([]);
  });

  it("fails an onboarding wordmark that says E6 Code, one of two that differs, and one that is not a constant", () => {
    for (const texts of [["E6 Code"], ["E6 Code 2", "E6 Code"], [null]]) {
      const failures = wordmarkVerdict({ ...screens, "packages/ui/src/a.tsx": texts }, listed).failures.join("\n");
      expect(failures, String(texts)).toContain("packages/ui/src/a.tsx");
    }
  });

  it("fails a new screen that draws the wordmark without being listed, and a listed file that draws none", () => {
    expect(
      wordmarkVerdict({ ...screens, "src/renderer/src/c.tsx": ["E6 Code 2"] }, listed).failures.join("\n"),
    ).toContain("src/renderer/src/c.tsx");
    expect(wordmarkVerdict({ "packages/ui/src/a.tsx": ["E6 Code 2"] }, listed).failures.join("\n")).toContain("stale");
  });

  it("lists every onboarding screen of the app as E6 Code 2", () => {
    const real: BrandManifest = JSON.parse(readFileSync(join(ROOT, "scripts/e6-brand-manifest.json"), "utf8"));
    const onboarding = (real.wordmarks ?? []).filter((entry) => entry.text === "E6 Code 2").map((entry) => entry.file);
    expect([...onboarding].sort()).toEqual([
      "packages/ui/src/features/account/AccountLogin.tsx",
      "packages/ui/src/features/account/LanguageWheel.tsx",
      "packages/ui/src/features/account/LocalProfileStep.tsx",
      "src/renderer/src/features/onboarding/SetupReadError.tsx",
    ]);
  });
});
