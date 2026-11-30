import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  ASSETS_MANIFEST_PATH,
  assetVerdict,
  BLOUB_LIST_PATH,
  BLOUB_LIST_SHA256,
  BLOUB_PICTURES_PATH,
  BLOUB_PICTURES_SHA256,
  builtFindings,
  configuredEntries,
  DENYLIST_PATH,
  DENYLIST_SHA256,
  dataUriContents,
  heldFailures,
  missingBuildFiles,
  PICTURES_PATH,
  PICTURES_SHA256,
  packageFindings,
  parseDenylist,
  ROOT,
  readAssetsManifest,
  readDenylists,
  SIGNATURES,
  SOURCE_FOLDERS,
  sourceFindings,
} from "./e6-brand-assets-check";
import { imageHash } from "./e6-image-hash";

/**
 * T11 (BRAND-1, LIC-1): no OpenBot logo, avatar or artwork ships. The check compares file contents with the Designer's
 * hash denylist, in the repository and in a build, also inside `data:` URIs, and looks for the shapes and file names
 * of OpenBot art in built text files. What is not yet replaced is listed exactly and only shrinks.
 */

const hashOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const art = Buffer.from("an OpenBot picture");
const NAME = "packages/ui/src/assets/plush/ball-lilac.webp";

const chunk = (type: string, data: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, check]);
};
/** A 1 by 1 red PNG, with whatever metadata and compression it is given. */
const onePixel = (extra: Buffer[] = [], level = 9) => {
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    ...extra,
    chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0, 255]), { level })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};
/** The same file with a text chunk right after its header: the picture is the same, the file is not. */
const withNote = (png: Buffer) =>
  Buffer.concat([png.subarray(0, 33), chunk("tEXt", Buffer.from("Comment\0changed")), png.subarray(33)]);

const OLD_PICTURE = "build/old.png";
const deny = {
  files: new Map([[hashOf(art), NAME]]),
  pictures: new Map([[`${imageHash(onePixel())}`, OLD_PICTURE]]),
};
const file = (path: string, content: string | Buffer = "x") => ({
  path,
  bytes: typeof content === "string" ? Buffer.from(content) : content,
});

/** The files that the Vite config builds. */
const ENTRIES = [
  "main/agent-database-host.js",
  "main/index.js",
  "main/start.js",
  "main/voice-speech-host.js",
  "main/voice-transcription-host.js",
  "preload/browserPage.cjs",
  "preload/index.cjs",
  "preload/teamWebrtc.cjs",
  "renderer/browser-pip-controls.html",
  "renderer/browser-pip.html",
  "renderer/browser-window.html",
  "renderer/helper.html",
  "renderer/index.html",
  "renderer/server-setup.html",
  "renderer/team-webrtc.html",
];
const PAGE =
  '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>E6 Code 2</title><script type="module" crossorigin src="./assets/index-a1B2_c-4.js"></script>' +
  '<link rel="stylesheet" crossorigin href="./assets/styles-a1B2_c-4.css"><link rel="icon" href="data:,">';

/** A complete build with nothing of OpenBot's in it. */
const bundles = () => [
  ...ENTRIES.map((path) => file(path, path.endsWith(".html") ? PAGE : "x")),
  file("renderer/assets/index-a1B2_c-4.js"),
  file("renderer/assets/styles-a1B2_c-4.css"),
];
const without = (...paths: string[]) => bundles().filter((entry) => !paths.includes(entry.path));

const TITLE = "This product includes Blobatar 0.2.0.";

describe("the denylist", () => {
  const text = readFileSync(join(ROOT, DENYLIST_PATH), "utf8");

  it("is the Designer's file, unchanged: 82 entries", () => {
    expect(hashOf(Buffer.from(text))).toBe(DENYLIST_SHA256);
    expect(DENYLIST_SHA256).toBe("b7788af2b7f42053f28236b52f2675ea49e638ef0262dcaa7affee18a31af578");
    expect(text.trim().split("\n")).toHaveLength(82);
    // Some art ships under more than one name, so there are fewer contents than names.
    expect(parseDenylist(text).size).toBe(77);
  });

  it("names a content by its first desktop path, and refuses a line it cannot read", () => {
    const same = "a".repeat(64);
    expect(parseDenylist(`${same}  apps/mobile/a.png\n${same}  build/a.png\n`).get(same)).toBe("build/a.png");
    expect(() => parseDenylist(`${same} build/a.png\n`)).toThrow(/line 1/u);
    expect(() => parseDenylist("")).toThrow(/empty/u);
  });
});

describe("the picture denylist", () => {
  const designer = readFileSync(join(ROOT, DENYLIST_PATH), "utf8")
    .trim()
    .split("\n")
    .map((line) => ({ hash: line.slice(0, 64), path: line.slice(66) }));
  const text = readFileSync(join(ROOT, PICTURES_PATH), "utf8");
  const pictures = text
    .trim()
    .split("\n")
    .map((line) => ({ hash: line.slice(0, 64), path: line.slice(66) }));

  it("is unchanged, and has one entry for each PNG and WebP of the Designer's file: 72", () => {
    expect(hashOf(Buffer.from(text))).toBe(PICTURES_SHA256);
    expect(pictures.map((entry) => entry.path)).toEqual(
      designer.map((entry) => entry.path).filter((path) => /\.(?:png|webp)$/u.test(path)),
    );
    expect(pictures).toHaveLength(72);
    expect(pictures.every((entry) => /^[0-9a-f]{64}$/u.test(entry.hash))).toBe(true);
  });

  /** The parked apps and the Linux hosting files still hold old art; its picture hashes are proved on the files. */
  const kept = designer.filter(
    (entry) => /^(?:apps|scripts\/hosting)\//u.test(entry.path) && entry.path.endsWith(".png"),
  );

  it("matches the old PNGs that are still in the repository", () => {
    expect(kept.length).toBeGreaterThan(5);
    for (const { hash, path } of kept) {
      const bytes = readFileSync(join(ROOT, path));
      expect(hashOf(bytes), path).toBe(hash);
      expect(imageHash(bytes), path).toBe(pictures.find((entry) => entry.path === path)?.hash);
    }
  });

  it("finds a real old picture with one added text chunk and a neutral name", () => {
    const changed = withNote(readFileSync(join(ROOT, "scripts/hosting/desktop/openbot-logo.png")));
    const lists = {
      files: parseDenylist(readFileSync(join(ROOT, DENYLIST_PATH), "utf8")),
      pictures: parseDenylist(text),
    };
    expect(lists.files.has(hashOf(changed))).toBe(false);
    expect(sourceFindings([file("build/neutral.png", changed)], lists)).toEqual([
      expect.stringMatching(/^build\/neutral\.png \(same picture as /u),
    ]);
    expect(builtFindings([...bundles(), file("renderer/assets/neutral.png", changed)], lists)).toEqual([
      expect.stringMatching(/^image .* x1$/u),
    ]);
  });
});

describe("the Bloub list", () => {
  const text = readFileSync(join(ROOT, BLOUB_LIST_PATH), "utf8");
  const pictures = readFileSync(join(ROOT, BLOUB_PICTURES_PATH), "utf8");
  const paths = (list: string) =>
    list
      .trim()
      .split("\n")
      .map((line) => line.slice(66));

  it("is the Designer's file, unchanged: the 45 pictures that the Bloub package brought", () => {
    expect(hashOf(Buffer.from(text))).toBe(BLOUB_LIST_SHA256);
    expect(BLOUB_LIST_SHA256).toBe("5ef6a303fed1ce75ce7f1a118f7cc8b7b84efd79feeb4a6bd0f7ae1a4aa4758c");
    expect(paths(text)).toHaveLength(45);
    expect(parseDenylist(text).size).toBe(45);
    expect(paths(text).filter((path) => !/^node_modules\/@norbert_bodziony\/bloub\/.+\.webp$/u.test(path))).toEqual([]);
  });

  it("has a picture hash for each, so another file of the same picture is found too", () => {
    expect(hashOf(Buffer.from(pictures))).toBe(BLOUB_PICTURES_SHA256);
    expect(paths(pictures)).toEqual(paths(text));
    expect(parseDenylist(pictures).size).toBe(45);
  });

  it("is read together with the Designer's list of OpenBot art, as one denylist", () => {
    const failures: string[] = [];
    const lists = readDenylists(failures);
    expect(failures).toEqual([]);
    for (const hash of parseDenylist(text).keys()) expect(lists.files.get(hash), hash).toContain("bloub");
    for (const hash of parseDenylist(pictures).keys()) expect(lists.pictures.get(hash), hash).toContain("bloub");
    expect(lists.files.size).toBe(77 + 45);
  });
});

describe("the blocks held for the legal read", () => {
  const manifest = readAssetsManifest(JSON.parse(readFileSync(join(ROOT, ASSETS_MANIFEST_PATH), "utf8")));
  const notice = readFileSync(join(ROOT, "NOTICE"), "utf8");

  const COPYRIGHT = "Copyright (c) 2026 Example Holder\n";
  const LICENCE =
    'MIT License\n\nPermission is hereby granted, including without limitation the rights\nto use it.\n\nTHE SOFTWARE IS PROVIDED "AS IS".\n';
  /** A held block as a NOTICE holds it, from its first line to the next product's. The text is an example. */
  const block = `${TITLE}\n${COPYRIGHT}\n${LICENCE}\n`;
  const sample = `A product\n\n${block}This product includes solid-recharts.\n\nCopyright (c) 2026 Another\n`;
  const record = {
    file: "NOTICE",
    title: TITLE,
    sha256: hashOf(Buffer.from(`${block.trimEnd()}\n`)),
    until: "G1" as const,
    reason: "An example.",
  };
  /** What the check says of the example record when `NOTICE` reads like this. */
  const judged = (content: string) => heldFailures([record], () => content);
  const without = (part: string) => {
    expect(sample, part).toContain(part);
    return sample.replace(part, "");
  };

  it("hold nothing since the G1 legal read, which removed the Blobatar credit", () => {
    expect(manifest.held).toEqual([]);
    expect(notice).not.toContain("Blobatar");
    expect(heldFailures(manifest.held, () => notice)).toEqual([]);
  });

  it("pass on a NOTICE whose record pins the whole block", () => {
    expect(judged(sample)).toEqual([]);
  });

  it("fail when anything of the block is removed or changed, also with the title left in place", () => {
    const changes = {
      "no copyright line": without(COPYRIGHT),
      "no licence text": without(LICENCE),
      "only the title": without(block.slice(TITLE.length + 1)),
      "no warranty paragraph": without(LICENCE.slice(LICENCE.indexOf("THE SOFTWARE IS PROVIDED"))),
      "another holder": sample.replace("2026 Example Holder", "2026 Someone"),
      "one word changed": sample.replace("including without limitation the rights", "including the rights"),
      "a line added to it": sample.replace(COPYRIGHT, `${COPYRIGHT}All rights reserved.\n`),
      "another product's line put inside it": sample.replace(COPYRIGHT, `${COPYRIGHT}This product includes X.\n`),
    };
    for (const [change, content] of Object.entries(changes))
      expect(judged(content), change).toEqual([
        `held: NOTICE has changed the block recorded for G1, which must stay as recorded until then: ${TITLE}`,
      ]);
  });

  it("fail when the block has gone, so that its record goes too", () => {
    expect(judged(without(block))).toEqual([
      `held: NOTICE no longer holds the block recorded for G1, so take the record off: ${TITLE}`,
    ]);
  });

  it("leave the rest of NOTICE free to change", () => {
    expect(judged(sample.replace("Copyright (c) 2026 Another", "Copyright (c) 2027"))).toEqual([]);
    expect(judged(`${sample}\nThis product includes another thing.\n`)).toEqual([]);
  });

  it("fail when NOTICE names Blobatar and no record holds it", () => {
    expect(heldFailures([], () => "Blobatar")).toEqual(["held: NOTICE names Blobatar and no record holds the block."]);
    expect(heldFailures([], () => "A")).toEqual([]);
  });
});

describe("the tracked files", () => {
  it("covers the rule's four asset folders and the folder that ships as the app's resources", () => {
    expect(SOURCE_FOLDERS).toEqual([
      "build/",
      "src/renderer/src/assets/",
      "src/renderer/stories/assets/",
      "packages/ui/src/assets/",
      "resources/",
    ]);
    const builder = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
    // What the package takes from the repository as an extra resource is checked, but for exactly two folders: the voice
    // runtime, which a build generates and nothing tracks, and the hosting files, which only the Linux package takes
    // (out of release 1; they hold the old desktop logo).
    const shipped = [...builder.matchAll(/^ {2,}- from: (?!node_modules\/)(\S+)/gmu)].map(([, from]) => `${from}`);
    const unchecked = shipped.filter((from) => !SOURCE_FOLDERS.some((folder) => from.startsWith(folder)));
    expect(shipped.length - unchecked.length).toBeGreaterThan(10);
    expect([...new Set(unchecked)].sort()).toEqual([".openbot-build/voice/runtime", "scripts/hosting"]);
    expect(builder.slice(0, builder.indexOf("\nlinux:"))).not.toContain("from: scripts/hosting");
  });

  it("finds the shapes and titles in a text file of every covered folder, changed or renamed", () => {
    const old = "<svg xmlns='http://www.w3.org/2000/svg'><title>OpenBot</title><path d='M0 0'/></svg>";
    for (const folder of SOURCE_FOLDERS)
      expect(sourceFindings([file(`${folder}changed.svg`, old)], deny), folder).toEqual([
        `signature ${folder}changed.svg icon title x1`,
      ]);
    expect(sourceFindings([file("resources/a/felt-x-ball.json", '{ "d": "43.55 93.61 64.69 81.41" }')], deny)).toEqual([
      "signature resources/a/felt-x-ball.json eye points x1",
      "signature resources/a/felt-x-ball.json felt-x-ball x1",
    ]);
    // The bytes of a picture or another binary file are not text.
    expect(sourceFindings([file("build/a.bin", "\u0000felt-x-ball")], deny)).toEqual([]);
  });

  it("finds denylisted contents in every covered folder, under any file name", () => {
    const found = sourceFindings(
      SOURCE_FOLDERS.map((folder) => file(`${folder}renamed.png`, art)),
      deny,
    );
    expect(found).toEqual(
      SOURCE_FOLDERS.map((folder) => `${folder}renamed.png (packages/ui/src/assets/plush/ball-lilac.webp)`).sort(),
    );
  });

  it("leaves other contents, and the folders that the rule does not cover", () => {
    expect(sourceFindings([file("build/e6.png", "an E6 picture")], deny)).toEqual([]);
    expect(sourceFindings([file("apps/mobile/assets/a.png", art), file("docs/a.png", art)], deny)).toEqual([]);
  });
});

describe("the desktop packages", () => {
  type PackageJson = Readonly<{
    dependencies?: Dependencies;
    devDependencies?: Dependencies;
    optionalDependencies?: Dependencies;
    peerDependencies?: Dependencies;
    workspaces?: Readonly<{ catalog: Dependencies }>;
  }>;
  type Dependencies = Readonly<{ [name: string]: string }>;
  const manifest = (path: string, json: PackageJson) => ({ path, text: JSON.stringify(json) });
  const bloub: Dependencies = { "@norbert_bodziony/bloub": "catalog:" };

  it("fails a root or workspace package that depends on Bloub in any way", () => {
    for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"])
      expect(packageFindings([manifest("packages/ui/package.json", { [field]: bloub })]), field).toEqual([
        "packages/ui/package.json",
      ]);
    expect(packageFindings([manifest("package.json", { dependencies: bloub })])).toEqual(["package.json"]);
  });

  it("allows the parked apps and the version catalog that they read", () => {
    expect(
      packageFindings([
        manifest("apps/mobile/package.json", { dependencies: bloub }),
        manifest("apps/legacy-openbot-art/package.json", { dependencies: bloub }),
        manifest("package.json", { workspaces: { catalog: bloub }, dependencies: { effect: "catalog:" } }),
      ]),
    ).toEqual([]);
  });
});

describe("a complete build", () => {
  it("holds exactly the entries that the Vite config names", async () => {
    expect(await configuredEntries()).toEqual(ENTRIES);
    expect(missingBuildFiles(bundles(), ENTRIES)).toEqual([]);
  });

  it("is refused without any one of those entries", () => {
    for (const entry of ENTRIES) expect(missingBuildFiles(without(entry), ENTRIES), entry).toContain(entry);
    // A dev run writes the main and preload bundles into `out/`, and no renderer.
    const dev = bundles().filter((entry) => !entry.path.startsWith("renderer/"));
    expect(missingBuildFiles(dev, ENTRIES)).toEqual(ENTRIES.filter((entry) => entry.startsWith("renderer/")));
  });

  it("is refused when a file that a page names is missing, whatever other scripts are there", () => {
    const partial = [...without("renderer/assets/index-a1B2_c-4.js"), file("renderer/assets/other-a1B2_c-4.js")];
    expect(missingBuildFiles(partial, ENTRIES)).toEqual(
      ENTRIES.filter((entry) => entry.endsWith(".html")).map(
        (page) => `renderer/assets/index-a1B2_c-4.js (named by ${page})`,
      ),
    );
  });

  it("reads every relative src and href of a page, however it is written, and leaves the others", () => {
    const page = `<script src='assets/a.js?v=1'></script><img src=/assets/b.png#x><link
      href = "../renderer/assets/c.css"><a href="https://e6code.example/x">x</a><a href="#top">t</a>
      <img src="data:image/gif;base64,R0lGOD"><a href="//host/y">y</a><a href="mailto:a@b.example">m</a>
      <img data-src="assets/not-a-reference.png">`;
    const built = [...without("renderer/helper.html"), file("renderer/helper.html", page)];
    expect(missingBuildFiles(built, ENTRIES)).toEqual(
      ["renderer/assets/a.js", "renderer/assets/b.png", "renderer/assets/c.css"].map(
        (target) => `${target} (named by renderer/helper.html)`,
      ),
    );
  });

  it("is refused when a configured page loads no script", () => {
    const built = [...without("renderer/index.html"), file("renderer/index.html", "<title>E6 Code 2</title>")];
    expect(missingBuildFiles(built, ENTRIES)).toEqual(["renderer/index.html (loads no script)"]);
  });
});

describe("a build", () => {
  it("passes when nothing of OpenBot's is in it", () => {
    expect(builtFindings(bundles(), deny)).toEqual([]);
  });

  it("finds a denylisted file wherever it is, whatever its name", () => {
    expect(builtFindings([...bundles(), file("renderer/assets/picture-Xy.webp", art)], deny)).toEqual([
      "file packages/ui/src/assets/plush/ball-lilac.webp x1",
    ]);
  });

  it("counts denylisted contents, so a second copy of listed art does not pass", () => {
    const uri = `data:image/webp;base64,${art.toString("base64")}`;
    const found = builtFindings(
      [
        ...bundles(),
        file("renderer/assets/a.webp", art),
        file("main/b.webp", art),
        file("renderer/assets/c.js", `const a = "${uri}", b = "${uri}";`),
      ],
      deny,
    );
    expect(found).toEqual([
      "file packages/ui/src/assets/plush/ball-lilac.webp x2",
      "inline packages/ui/src/assets/plush/ball-lilac.webp x2",
    ]);
    expect(assetVerdict("built", found, ["file packages/ui/src/assets/plush/ball-lilac.webp x1"], false)).toHaveLength(
      3,
    );
  });

  it("finds denylisted contents inside a base64 data URI, in script, style and page files", () => {
    const uri = `data:image/webp;base64,${art.toString("base64")}`;
    for (const [path, text] of [
      ["renderer/assets/a.js", `const a = "${uri}";`],
      ["renderer/assets/a.css", `.a { background: url(${uri}) }`],
      ["renderer/index.html", `<img src='${uri}'>`],
    ] as const)
      expect(builtFindings([...bundles(), file(path, text)], deny), path).toEqual([
        "inline packages/ui/src/assets/plush/ball-lilac.webp x1",
      ]);
  });

  it("decodes a percent-encoded SVG data URI that keeps its own quotes, and searches it", () => {
    const svg = "<svg xmlns='http://www.w3.org/2000/svg'><title>OpenBot</title></svg>";
    const encoded = svg.replaceAll("<", "%3c").replaceAll(">", "%3e").replaceAll(" ", "%20");
    const script = `const icon = "data:image/svg+xml,${encoded}";`;
    expect(dataUriContents(script).map(String)).toEqual([svg]);
    expect(builtFindings([...bundles(), file("renderer/assets/b.js", script)], deny)).toEqual([
      "signature renderer/assets/b.js icon title x1",
    ]);
  });

  it("decodes every literal form of a data URI before it compares the contents", () => {
    const old = Buffer.from("an OpenBot picture\u0000\u00ff and more of it");
    const names = { files: new Map([[hashOf(old), NAME]]), pictures: new Map<string, string>() };
    const base64 = old.toString("base64");
    const bare = base64.replace(/=+$/u, "");
    const escapedSymbols = base64.replace(/[+/=]/gu, (symbol) => `%${symbol.charCodeAt(0).toString(16)}`);
    const everyByte = (bytes: Buffer) => [...bytes].map((byte) => `%${byte.toString(16).padStart(2, "0")}`).join("");
    const forms: Readonly<Record<string, string>> = {
      plain: `"data:image/webp;base64,${base64}"`,
      "no padding": `"data:image/webp;base64,${bare}"`,
      "escaped symbols": `"data:image/webp;base64,${escapedSymbols}"`,
      "every character escaped": `"data:image/webp;base64,${everyByte(Buffer.from(base64))}"`,
      "bytes escaped, no base64": `"data:image/webp,${everyByte(old)}"`,
      "upper case": `"DATA:IMAGE/WEBP;BASE64,${base64}"`,
      parameters: `"data:image/webp;name=a.webp; charset=utf-8; base64,${base64}"`,
      "no type": `"data:;base64,${base64}"`,
      "wrapped over lines": `<img src="data:image/webp;base64,${base64.slice(0, 20)}\n   ${base64.slice(20)}">`,
      "line breaks written as escapes": `"data:image/webp;base64,${base64.slice(0, 20)}\\n${base64.slice(20)}"`,
      "an escaped slash": `"data:image/webp;base64,${base64.replaceAll("/", "\\/")}"`,
      "an escaped quote around it": `"<img src=\\"data:image/webp;base64,${bare}\\" alt=x>"`,
      "unquoted in url()": `.a{background:url(data:image/webp;base64,${base64})}`,
      "unquoted attribute": `<img src=data:image/webp;base64,${bare} alt=x>`,
      "a srcset": `<img srcset="data:image/webp;base64,${bare} 2x, other.png 1x">`,
    };
    for (const [form, text] of Object.entries(forms))
      expect(builtFindings([...bundles(), file("renderer/assets/a.js", text)], names), form).toEqual([
        `inline ${NAME} x1`,
      ]);
  });

  it("reads the character references of a page or a drawing, as a browser does", () => {
    const base64 = art.toString("base64");
    const rest = base64.slice(1);
    const first = base64.charCodeAt(0);
    const forms: Readonly<Record<string, string>> = {
      "a numeric reference": `<img src="data:image/webp;base64,&#${first};${rest}">`,
      "a hex reference with no semicolon": `<img src="data:image/webp;base64,&#x${first.toString(16)}${rest}">`,
      "named references in the scheme": `<img src="data&colon;image&sol;webp&semi;base64&comma;${base64}">`,
      "a reference in the scheme's name": `<img src="&#100;ata:image/webp;base64,${base64}">`,
      "a line break inside the scheme": `<img src="da&#10;ta:image/webp;base64,${base64}">`,
      "an unquoted value, wrapped by a reference": `<img src=data:image/webp;base64,${base64.slice(0, 8)}&#32;${base64.slice(8)}>`,
      "a style attribute": `<div style="background:url(&quot;data&colon;image/webp;base64,${base64}&quot;)">`,
      "a style element in a drawing": `<svg><style>a{background:url(data&#58;image/webp;base64,${base64})}</style></svg>`,
      "a drawing's reference": `<svg xmlns="http://www.w3.org/2000/svg"><image href="&#100;ata:image/webp;base64,${base64}"/></svg>`,
      "inside a template": `<template><img src="&#100;ata:image/webp;base64,${base64}"></template>`,
      "a srcset": `<img srcset="x.png 1x, data:image/webp;base64,&#${first};${rest} 2x">`,
    };
    for (const [form, markup] of Object.entries(forms)) {
      expect(builtFindings([...bundles(), file("renderer/assets/a.html", markup)], deny), form).toEqual([
        `inline ${NAME} x1`,
      ]);
      expect(sourceFindings([file("resources/a.svg", markup)], deny), form).toEqual([
        `resources/a.svg (inline ${NAME})`,
      ]);
    }
  });

  it("reads them also in a drawing that a data URI holds", () => {
    const drawing = `<svg><image href="&#100;ata:image/webp;base64,${art.toString("base64")}"/></svg>`;
    const script = `const a = "data:image/svg+xml;base64,${Buffer.from(drawing).toString("base64")}";`;
    expect(builtFindings([...bundles(), file("renderer/assets/a.js", script)], deny)).toEqual([`inline ${NAME} x1`]);
  });

  it("finds a shape or a title that is written with character references", () => {
    expect(
      builtFindings([...bundles(), file("renderer/assets/a.svg", "<svg><title>Open&#66;ot</title></svg>")], deny),
    ).toEqual(["signature renderer/assets/a.svg icon title x1"]);
    expect(
      builtFindings(
        [...bundles(), file("renderer/assets/a.svg", '<svg><path d="43.55 93.61 64.69&#32;81.41"/></svg>')],
        deny,
      ),
    ).toEqual(["signature renderer/assets/a.svg eye points x1"]);
  });

  it("counts once what the text and the parsed page both hold, and each further use", () => {
    const uri = `data:image/webp;base64,${art.toString("base64")}`;
    const referenced = uri.replace("data:", "&#100;ata:");
    const page = (body: string) => builtFindings([...bundles(), file("renderer/assets/a.html", body)], deny);
    expect(page(`<img src="${uri}" alt="felt-x-ball">`)).toEqual([
      `inline ${NAME} x1`,
      "signature renderer/assets/a.html felt-x-ball x1",
    ]);
    expect(page(`<img src="${uri}"><img src="${referenced}">`)).toEqual([`inline ${NAME} x2`]);
    // Two literal uses, one of them a comment before the page, and a third that only the parsed page shows.
    expect(page('<!-- felt-x-ball --><p title="felt-x-ball">felt&#45;x-ball</p>')).toEqual([
      "signature renderer/assets/a.html felt-x-ball x3",
    ]);
    expect(page(`<!-- ${uri} --><img src="${referenced}">`)).toEqual([`inline ${NAME} x2`]);
  });

  it("fails an animated picture, as a file or inline", () => {
    const animated = onePixel([chunk("acTL", Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]))]);
    expect(sourceFindings([file("build/neutral.png", animated)], deny)).toEqual([
      "build/neutral.png (unreadable picture)",
    ]);
    expect(
      builtFindings(
        [
          ...bundles(),
          file("renderer/assets/neutral.png", animated),
          file("renderer/assets/a.js", `"data:image/png;base64,${animated.toString("base64")}"`),
        ],
        deny,
      ),
    ).toEqual(["unreadable renderer/assets/a.js x1", "unreadable renderer/assets/neutral.png x1"]);
  });

  it("decodes a data URI that is inside another one", () => {
    const inner = `data:image/webp;base64,${art.toString("base64")}`;
    const outer = `<svg xmlns='http://www.w3.org/2000/svg'><image href='${inner}'/></svg>`;
    const script = `const a = "data:image/svg+xml;base64,${Buffer.from(outer).toString("base64")}";`;
    expect(builtFindings([...bundles(), file("renderer/assets/a.js", script)], deny)).toEqual([`inline ${NAME} x1`]);
  });

  it("finds old art by its picture, when only the metadata or the compression changed", () => {
    const note = withNote(onePixel());
    const stored = onePixel([], 0);
    const uri = `data:image/png;base64,${note.toString("base64")}`;
    expect(
      builtFindings(
        [
          ...bundles(),
          file("renderer/assets/neutral.png", note),
          file("renderer/assets/other.bin", stored),
          file("renderer/assets/a.js", `const a = "${uri}";`),
        ],
        deny,
      ),
    ).toEqual([`image ${OLD_PICTURE} x2`, `inline-image ${OLD_PICTURE} x1`]);
    expect(sourceFindings([file("build/neutral.png", note)], deny)).toEqual([
      `build/neutral.png (same picture as ${OLD_PICTURE})`,
    ]);
    expect(sourceFindings([file("resources/a.svg", `<svg><image href="${uri}"/></svg>`)], deny)).toEqual([
      `resources/a.svg (inline, same picture as ${OLD_PICTURE})`,
    ]);
  });

  it("names a file that is denylisted as it is only once", () => {
    const both = { files: new Map([[hashOf(onePixel()), NAME]]), pictures: deny.pictures };
    expect(builtFindings([...bundles(), file("renderer/assets/a.png", onePixel())], both)).toEqual([`file ${NAME} x1`]);
  });

  it("fails a picture that it cannot read, as a file or inline", () => {
    const cut = onePixel().subarray(0, 40);
    const built = [
      ...bundles(),
      file("renderer/assets/cut-a1B2_c-4.png", cut),
      file("renderer/assets/a.js", `"data:image/png;base64,${cut.toString("base64")}"`),
    ];
    expect(builtFindings(built, deny)).toEqual([
      "unreadable renderer/assets/a.js x1",
      "unreadable renderer/assets/cut-*.png x1",
    ]);
    expect(sourceFindings([file("build/cut.png", cut)], deny)).toEqual(["build/cut.png (unreadable picture)"]);
  });

  it("counts each shape per file, so another file or another use does not hide behind a listed one", () => {
    const shape = '"felt-x-ball"';
    const found = (...files: ReturnType<typeof file>[]) => builtFindings([...bundles(), ...files], deny);
    const listed = found(file("renderer/assets/index-AAAAaaaa.js", shape));
    expect(listed).toEqual(["signature renderer/assets/index-*.js felt-x-ball x1"]);
    // A rebuild renames the chunk, and the entry stays.
    expect(found(file("renderer/assets/index-Zz_-9999.js", shape))).toEqual(listed);
    for (const [change, more] of Object.entries({
      "a second file": [file("renderer/assets/index-AAAAaaaa.js", shape), file("renderer/assets/second.js", shape)],
      "a second chunk of the same name": [
        file("renderer/assets/index-AAAAaaaa.js", shape),
        file("renderer/assets/index-BBBBbbbb.js", shape),
      ],
      "a second use": [file("renderer/assets/index-AAAAaaaa.js", `${shape} + ${shape}`)],
    }))
      expect(assetVerdict("built", found(...more), listed, false), change).not.toEqual([]);
  });

  it("keeps the parts of a name that are not a build's hash", () => {
    expect(
      builtFindings(
        [...bundles(), file("renderer/felt-x-ball-controls.html", ""), file("main/chunks/felt-x-ball-a1B2_c-4.js")],
        deny,
      ),
    ).toEqual([
      "signature main/chunks/felt-x-ball-*.js felt-x-ball x1",
      "signature renderer/felt-x-ball-controls.html felt-x-ball x1",
    ]);
  });

  it("lists exactly these shapes and names", () => {
    expect(SIGNATURES.map((signature) => signature.id)).toEqual([
      "eye points",
      "wordmark",
      "tray title",
      "icon title",
      "body-lilac",
      "fishing-still",
      "fishing.webm",
      "felt-pill-",
      "felt-x-ball",
      "ball-lilac",
      "ball-mint",
      "ball-pink",
      "eye-left.webp",
      "openbot-logo-production",
      "openbot-logo-dev",
      "openbot-logo-preview",
      "bloub",
    ]);
  });

  it("finds each shape in a built text file, with the bundle it is in", () => {
    const samples: Readonly<Record<string, string>> = {
      "eye points": 'left: "43.55 93.61 64.69 81.41 36.48 108.04"',
      wordmark: '<path d="M67.92 2.1Q48.08 2.1 34 15Z"/>',
      "tray title": "<title>OpenBot menu bar icon</title>",
      "icon title": "<svg><title>OpenBot</title></svg>",
      "body-lilac": 'new URL("body-lilac-BVE0.webp", base)',
      "fishing-still": 'new URL("fishing-still-CS4.webp", base)',
      "fishing.webm": "// assets/plush/fishing.webm",
      "felt-pill-": 'url("./felt-pill-amber-jr.webp")',
      "felt-x-ball": 'url("./felt-x-ball-Q1.webp")',
      "ball-lilac": 'url("./ball-lilac-Bp2.webp")',
      "ball-mint": 'url("./ball-mint-Zz.webp")',
      "ball-pink": 'url("./ball-pink-9a.webp")',
      "eye-left.webp": "// assets/plush/eye-left.webp",
      "openbot-logo-production": 'url("./openbot-logo-production-Ab1_-2.png")',
      "openbot-logo-dev": 'const name = "openbot-logo-dev";',
      "openbot-logo-preview": '"assets/openbot-logo-preview-9f.webp"',
      bloub: "export function liveActivityBloubFile() {}",
    };
    expect(Object.keys(samples)).toEqual(SIGNATURES.map((signature) => signature.id));
    for (const [id, sample] of Object.entries(samples))
      for (const area of ["main", "preload", "renderer"])
        expect(builtFindings([...bundles(), file(`${area}/extra.js`, sample)], deny), `${area} ${id}`).toContain(
          `signature ${area}/extra.js ${id} x1`,
        );
  });

  it("exempts a kept colour token only where it is a CSS custom property", () => {
    const uses = [
      ":root { --openbot-logo-production: #d6adf2; --openbot-logo-production-eye : #040007 }",
      ":root{--openbot-logo-dev:#e3b866;--openbot-logo-preview:#61c985}",
      ".a { fill: var(--openbot-logo-dev); color: var( --openbot-logo-preview , #000) }",
      '<div style="--openbot-logo-production: red">',
      'root.style.setProperty("--openbot-logo-production", color);',
      "root.style.removeProperty('--openbot-logo-production-eye');",
      'const colors = { logo: token("--openbot-logo-production") };',
    ];
    for (const use of uses)
      expect(builtFindings([...bundles(), file("renderer/assets/a.css", use)], deny), use).toEqual([]);
  });

  it("finds the old logo names everywhere else, also behind two hyphens", () => {
    const others = [
      ".a { background: url(--openbot-logo-production.png) }",
      ".a { background: url(--openbot-logo-production) }",
      '.a { background: url("--openbot-logo-dev") }',
      '<img src="--openbot-logo-preview">',
      'new URL("--openbot-logo-production.png", base)',
      'new URL("./--openbot-logo-dev", base)',
      '"assets/--openbot-logo-dev:2x"',
      "see --openbot-logo-production here",
      "// the `--openbot-logo-dev` token",
      "--openbot-logo-production-macos-safe-area",
      '"--openbot-logo-dev-Ab1_-2xy.png"',
      "var(--openbot-logo-dev.png)",
      '"openbot-logo-production"',
      ".openbot-logo-dev {}",
      "-openbot-logo-preview: red",
      "---openbot-logo-preview: red",
    ];
    for (const other of others)
      expect(builtFindings([...bundles(), file("renderer/assets/a.css", other)], deny), other).toHaveLength(1);
  });

  it("never exempts a file name", () => {
    expect(builtFindings([...bundles(), file("renderer/assets/--openbot-logo-production.png", "x")], deny)).toEqual([
      "signature renderer/assets/--openbot-logo-production.png openbot-logo-production x1",
    ]);
    expect(builtFindings([...bundles(), file("renderer/assets/--openbot-logo-dev", "x")], deny)).toHaveLength(1);
  });

  it("finds an art file name on a file whose contents changed", () => {
    expect(
      builtFindings([...bundles(), file("renderer/assets/felt-pill-lilac-a1B2_c-4.webp", "recoloured")], deny),
    ).toEqual(["signature renderer/assets/felt-pill-lilac-*.webp felt-pill- x1"]);
  });
});

describe("the pending list", () => {
  it("passes only when what is found is exactly what is listed", () => {
    expect(assetVerdict("source", ["a", "b"], ["b", "a"], false)).toEqual([]);
    expect(assetVerdict("source", ["a", "new"], ["a"], false)).toEqual(["source: not listed: new"]);
    expect(assetVerdict("source", ["a"], ["a", "gone"], false)).toEqual([
      "source: listed but not found, so take it off the list: gone",
    ]);
    expect(assetVerdict("source", ["a"], ["a", "a"], false)).toEqual(["source: listed twice: a"]);
  });

  it("fails --final while anything is pending, and passes it when nothing is", () => {
    expect(assetVerdict("built", ["a"], ["a"], true)).toEqual(["built: --final: 1 still pending."]);
    expect(assetVerdict("built", [], [], true)).toEqual([]);
  });

  it("is a manifest with exactly three lists, and the blocks held for the legal read", () => {
    const manifest = { version: 1, pending: { source: [], packages: [], built: [] }, held: [] };
    expect(readAssetsManifest(manifest)).toEqual(manifest);
    for (const bad of [
      { version: 1, pending: { source: [], packages: [] }, held: [] },
      { version: 1, pending: manifest.pending },
      { ...manifest, held: [{ file: "NOTICE", title: "Blobatar", sha256: "x", until: "never", reason: "x" }] },
      // A record that does not pin the whole block.
      { ...manifest, held: [{ file: "NOTICE", title: "Blobatar", until: "G1", reason: "x" }] },
      { ...manifest, allowed: [] },
      { version: 1, pending: { ...manifest.pending, ignore: [] } },
    ])
      expect(() => readAssetsManifest(bad)).toThrow();
  });
});

describe("the wiring", () => {
  it("runs the check from check:assets, which CI calls", () => {
    const scripts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts;
    expect(scripts["check:assets"]).toBe("bun scripts/check-image-assets.ts && bun scripts/e6-brand-assets-check.ts");
    expect(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8")).toContain("run: bun run check:assets");
  });
});
