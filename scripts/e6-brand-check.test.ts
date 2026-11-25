import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TRANSLATED_LOCALES } from "../packages/i18n/src/locale";
import {
  APP_NAME_PLACES_FORMS,
  type BrandManifest,
  catalogVerdict,
  codeVerdict,
  countForms,
  extractStrings,
  flattenMessages,
  licenseVerdict,
  manifestVerdict,
  plainVerdict,
  ROOT,
  readCatalogLeaves,
  removeTokens,
  rootsVerdict,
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
    allowedCatalog: [],
    allowedCode: [],
    pendingCatalog: {},
    pendingCode: {},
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

const leaf = (locale: string, file: string, key: string, value: string, leafName = "") => ({
  locale,
  file,
  key,
  leaf: leafName,
  value,
});

describe("the forms of the name", () => {
  it("counts every shown form and nothing else", () => {
    expect(countForms("OpenBot, Open Bot, OPENBOT_X, openbot.run, @openbot, open-bot, open_bot")).toBe(7);
    expect(countForms("E6 Code. An open bottle. Reopen botany.")).toBe(0);
    expect(countForms("OpenBotAppLock")).toBe(1);
    expect(countForms("")).toBe(0);
  });

  it("removes an allowed token literally, once per occurrence, and reports how many it found", () => {
    const result = removeTokens("Use openbot.tool_search then openbot.tool_search, not OpenBot.", {
      "openbot.tool_search": 2,
    });
    expect(result.found).toEqual({ "openbot.tool_search": 2 });
    expect(countForms(result.rest)).toBe(1);
  });
});

describe("flattening a catalog file", () => {
  it("reads strings and plural objects with their leaf names", () => {
    const leaves = flattenMessages("en", "a.ts", { "a.b": "One", "a.c": { one: "x", other: "y" } });
    expect(leaves.map((l) => [l.key, l.leaf, l.value])).toEqual([
      ["a.b", "", "One"],
      ["a.c", "one", "x"],
      ["a.c", "other", "y"],
    ]);
  });
});

describe("catalogVerdict", () => {
  const clean = LOCALES.map((l) => leaf(l, "app.ts", "app.title", l === "en" ? "E6 Code" : "x"));

  it("passes a clean catalog", () => {
    expect(catalogVerdict(clean, manifest()).failures).toEqual([]);
  });

  it("fails an empty scan and a locale with nothing read", () => {
    expect(catalogVerdict([], manifest()).failures.join("\n")).toMatch(/read nothing/iu);
    expect(catalogVerdict(clean.slice(1), manifest()).failures.join("\n")).toContain("en");
  });

  it("fails an unlisted hit and names the locale, file and key but never the text", () => {
    const failures = catalogVerdict(
      [...clean, leaf("en", "app.ts", "app.x", "Quit OpenBot SECRET-WORDS")],
      manifest(),
    ).failures.join("\n");
    expect(failures).toContain("en");
    expect(failures).toContain("app.ts");
    expect(failures).not.toContain("SECRET-WORDS");
  });

  it("accepts the ledger exactly and fails a stale or different ledger entry", () => {
    const leaves = [
      ...clean,
      leaf("en", "app.ts", "app.x", "E6 Code"),
      leaf("de", "app.ts", "app.x", "OpenBot und OpenBot"),
    ];
    expect(catalogVerdict(leaves, manifest({ pendingCatalog: { de: { "app.ts": 2 } } })).failures).toEqual([]);
    expect(catalogVerdict(leaves, manifest({ pendingCatalog: { de: { "app.ts": 3 } } })).failures.join("\n")).toMatch(
      /mismatch/iu,
    );
    expect(catalogVerdict(leaves, manifest({ pendingCatalog: { de: { "app.ts": 1 } } })).failures.join("\n")).toMatch(
      /mismatch/iu,
    );
    expect(catalogVerdict(clean, manifest({ pendingCatalog: { de: { "app.ts": 2 } } })).failures.join("\n")).toMatch(
      /stale/iu,
    );
  });

  it("never lets the source locale be pending", () => {
    const leaves = [...clean, leaf("en", "app.ts", "app.x", "OpenBot")];
    expect(catalogVerdict(leaves, manifest({ pendingCatalog: { en: { "app.ts": 1 } } })).failures.join("\n")).toMatch(
      /source locale/iu,
    );
  });

  it("allows an identifier only through an exact token entry, with the same count in every locale", () => {
    const entry = {
      key: "err.tool",
      tokens: { "openbot.tool_search": 1 },
      class: "d-ident" as const,
      reason: "A tool name.",
    };
    const ok = [...clean, ...LOCALES.map((l) => leaf(l, "e.ts", "err.tool", "Call openbot.tool_search first."))];
    expect(catalogVerdict(ok, manifest({ allowedCatalog: [entry] })).failures).toEqual([]);
    const withName = [
      ...clean,
      ...LOCALES.map((l) => leaf(l, "e.ts", "err.tool", "OpenBot: call openbot.tool_search first.")),
    ];
    expect(catalogVerdict(withName, manifest({ allowedCatalog: [entry] })).failures.join("\n")).toContain("err.tool");
    const dropped = [
      ...clean,
      ...LOCALES.map((l) =>
        leaf(l, "e.ts", "err.tool", l === "de" ? "Call it first." : "Call openbot.tool_search first."),
      ),
    ];
    expect(catalogVerdict(dropped, manifest({ allowedCatalog: [entry] })).failures.join("\n")).toMatch(/de/u);
  });

  it("fails an allowed entry that no catalog holds", () => {
    const entry = { key: "gone.key", tokens: { "openbot.x": 1 }, class: "d-ident" as const, reason: "Old." };
    expect(catalogVerdict(clean, manifest({ allowedCatalog: [entry] })).failures.join("\n")).toMatch(/stale/iu);
  });

  it("fails a key that a locale holds and English does not", () => {
    expect(catalogVerdict([...clean, leaf("de", "app.ts", "only.de", "x")], manifest()).failures.join("\n")).toMatch(
      /not in English/iu,
    );
  });
});

describe("the E6 Code 2 places", () => {
  const base = LOCALES.map((l) => leaf(l, "menu.ts", "menu.quit", "Quit E6 Code 2"));
  it("accepts exactly the listed keys", () => {
    expect(catalogVerdict(base, manifest()).failures).toEqual([]);
  });
  it("fails a key outside the list and a listed key that lacks the app name", () => {
    expect(
      catalogVerdict([...base, leaf("en", "menu.ts", "menu.other", "Open E6 Code 2")], manifest()).failures.join("\n"),
    ).toContain("menu.other");
    expect(
      catalogVerdict([leaf("en", "menu.ts", "menu.quit", "Quit E6 Code"), ...base.slice(1)], manifest()).failures.join(
        "\n",
      ),
    ).toContain("menu.quit");
  });
  it("lets a locale list its temporary exceptions exactly", () => {
    const leaves = [...base.filter((l) => l.locale !== "de"), leaf("de", "menu.ts", "menu.quit", "E6 Code beenden")];
    expect(catalogVerdict(leaves, manifest()).failures.join("\n")).toContain("menu.quit");
    expect(catalogVerdict(leaves, manifest({ pendingAppName: { de: ["menu.quit"] } })).failures).toEqual([]);
  });
  it("knows the forms it looks for", () => {
    expect(APP_NAME_PLACES_FORMS).toEqual(["E6 Code 2"]);
  });
});

describe("extractStrings", () => {
  it("reads strings, template text and JSX text, and skips comments, types, imports and regexes", async () => {
    const source = `
import { x } from "@openbot/ui";
// comment OpenBot
/* block OpenBot */
type T = "OpenBot-type";
const a = "Quit OpenBot";
const b = \`Hello \${name} OpenBot \${nested(\`in OpenBot \${z}\`)}\`;
const re = /OpenBot\\//i;
export const C = () => <div aria-label="OpenBot logo" title={"T"}>Update OpenBot <b>x</b> {t("k")}</div>;
`;
    const strings = await extractStrings(source, "a.tsx");
    const withForms = strings.filter((s) => countForms(s) > 0);
    expect([...withForms].sort()).toEqual(
      [" OpenBot ", "OpenBot logo", "Quit OpenBot", "Update OpenBot ", "in OpenBot "].sort(),
    );
    expect(strings).not.toContain("@openbot/ui");
  });
});

describe("codeVerdict", () => {
  const files = { "src/main/a.ts": ["Quit OpenBot", "plain"], "src/main/b.ts": ["X-OpenBot-Timestamp"] };
  it("passes with an exact ledger and exact allowed strings", () => {
    const m = manifest({
      pendingCode: { "src/main/a.ts": 1 },
      allowedCode: [
        { file: "src/main/b.ts", text: "X-OpenBot-Timestamp", count: 1, class: "d-ident", reason: "A header." },
      ],
    });
    expect(codeVerdict(files, m).failures).toEqual([]);
  });
  it("fails an unlisted file, a stale ledger entry, a count mismatch and a stale allowed string", () => {
    const header = {
      file: "src/main/b.ts",
      text: "X-OpenBot-Timestamp",
      count: 1,
      class: "d-ident" as const,
      reason: "A header.",
    };
    const m = manifest({ allowedCode: [header] });
    expect(codeVerdict(files, m).failures.join("\n")).toContain("src/main/a.ts");
    expect(
      codeVerdict(
        { ...files, "src/main/a.ts": ["plain"] },
        manifest({ pendingCode: { "src/main/a.ts": 1 }, allowedCode: m.allowedCode }),
      ).failures.join("\n"),
    ).toMatch(/stale/iu);
    expect(
      codeVerdict(files, manifest({ pendingCode: { "src/main/a.ts": 2 }, allowedCode: m.allowedCode })).failures.join(
        "\n",
      ),
    ).toMatch(/mismatch/iu);
    expect(
      codeVerdict(
        files,
        manifest({ pendingCode: { "src/main/a.ts": 1 }, allowedCode: [{ ...header, count: 2 }] }),
      ).failures.join("\n"),
    ).toMatch(/mismatch/iu);
    expect(
      codeVerdict(
        files,
        manifest({ pendingCode: { "src/main/a.ts": 1 }, allowedCode: [{ ...header, text: "gone" }] }),
      ).failures.join("\n"),
    ).toMatch(/stale/iu);
  });
  it("fails an empty scan", () => {
    expect(codeVerdict({}, manifest()).failures.join("\n")).toMatch(/read nothing/iu);
  });
  it("never prints the text of a hit", () => {
    expect(
      codeVerdict({ "src/main/a.ts": ["Quit OpenBot SECRET-WORDS"] }, manifest()).failures.join("\n"),
    ).not.toContain("SECRET-WORDS");
  });
});

describe("allowed code strings by hash (long identifier strings)", () => {
  const long = `const slot = Symbol.for("openbot.pi.mcpServers"); ${"x".repeat(200)}`;
  const entry = {
    file: "src/main/a.ts",
    textSha256: createHash("sha256").update(long).digest("hex"),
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

  it("needs a text, or a hash with its start, and not both", () => {
    const neither = { file: "a.ts", count: 1, class: "d-ident", reason: "x" };
    expect(manifestVerdict({ ...manifest(), allowedCode: [neither] }, LOCALES).failures.join("\n")).toMatch(/text/iu);
    const both = { ...neither, text: "x", textSha256: "abc", textStart: "x" };
    expect(manifestVerdict({ ...manifest(), allowedCode: [both] }, LOCALES).failures.join("\n")).toMatch(/text/iu);
    expect(manifestVerdict({ ...manifest(), allowedCode: [entry] }, LOCALES).failures).toEqual([]);
  });
});

describe("plainVerdict", () => {
  it("counts the forms outside HTML comments and uses the same ledger", () => {
    expect(
      plainVerdict(
        { "src/renderer/index.html": "<title>OpenBot</title><!-- OpenBot -->" },
        manifest({ pendingPlain: { "src/renderer/index.html": 1 } }),
      ).failures,
    ).toEqual([]);
    expect(
      plainVerdict({ "src/renderer/index.html": "<title>OpenBot</title>" }, manifest()).failures.join("\n"),
    ).toContain("index.html");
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

  it("has an English catalog without the old name, except the exact identifier tokens of the manifest", async () => {
    const { leaves, problems } = await readCatalogLeaves(["en"]);
    expect(problems).toEqual([]);
    const english: BrandManifest = { ...real, locales: ["en"], pendingCatalog: {}, pendingAppName: {} };
    expect(catalogVerdict(leaves, english).failures).toEqual([]);
  });

  it("never lists the source locale as pending", () => {
    expect(Object.keys(real.pendingCatalog)).not.toContain("en");
    expect(Object.keys(real.pendingAppName)).not.toContain("en");
  });
});
