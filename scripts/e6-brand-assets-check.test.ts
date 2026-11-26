import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assetVerdict,
  builtFindings,
  DENYLIST_PATH,
  DENYLIST_SHA256,
  dataUriContents,
  missingBundles,
  packageFindings,
  parseDenylist,
  ROOT,
  readAssetsManifest,
  SIGNATURES,
  SOURCE_FOLDERS,
  sourceFindings,
} from "./e6-brand-assets-check";

/**
 * T11 (BRAND-1, LIC-1): no OpenBot logo, avatar or artwork ships. The check compares file contents with the Designer's
 * hash denylist, in the repository and in a build, also inside `data:` URIs, and looks for the shapes and file names
 * of OpenBot art in built text files. What is not yet replaced is listed exactly and only shrinks.
 */

const hashOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const art = Buffer.from("an OpenBot picture");
const deny = new Map([[hashOf(art), "packages/ui/src/assets/plush/ball-lilac.webp"]]);
const file = (path: string, content: string | Buffer = "x") => ({
  path,
  bytes: typeof content === "string" ? Buffer.from(content) : content,
});

/** A complete build with nothing of OpenBot's in it. */
const bundles = () => [
  file("main/index.js"),
  file("main/start.js"),
  file("preload/index.cjs"),
  file("renderer/index.html", "<title>E6 Code 2</title>"),
  file("renderer/assets/index-a1.js"),
];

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

describe("a build", () => {
  it("is refused unless it holds the main, preload and renderer bundles", () => {
    expect(missingBundles(bundles().map((entry) => entry.path))).toEqual([]);
    expect(missingBundles([])).toHaveLength(5);
    // A dev run writes the main and preload bundles into `out/`, and no renderer.
    const dev = ["main/index.js", "main/start.js", "preload/index.cjs"];
    expect(missingBundles(dev)).toEqual(["renderer/index.html", "renderer/assets/*.js"]);
  });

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
      "signature renderer icon title",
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
    };
    expect(Object.keys(samples)).toEqual(SIGNATURES.map((signature) => signature.id));
    for (const [id, sample] of Object.entries(samples))
      for (const area of ["main", "preload", "renderer"])
        expect(builtFindings([...bundles(), file(`${area}/extra.js`, sample)], deny), `${area} ${id}`).toContain(
          `signature ${area} ${id}`,
        );
  });

  it("exempts only the kept colour tokens from the old logo names", () => {
    const css =
      ":root { --openbot-logo-production: #d6adf2; --openbot-logo-production-eye: #040007; --openbot-logo-dev: #e3b866; --openbot-logo-preview: #61c985 } .a { fill: var(--openbot-logo-dev) }";
    expect(builtFindings([...bundles(), file("renderer/assets/a.css", css)], deny)).toEqual([]);
    for (const other of ['"openbot-logo-production"', ".openbot-logo-dev {}", "-openbot-logo-preview"])
      expect(builtFindings([...bundles(), file("renderer/assets/a.css", other)], deny), other).toHaveLength(1);
  });

  it("finds an art file name on a file whose contents changed", () => {
    expect(builtFindings([...bundles(), file("renderer/assets/felt-pill-lilac-Q1.webp", "recoloured")], deny)).toEqual([
      "signature renderer felt-pill-",
    ]);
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

  it("is a manifest with exactly three lists", () => {
    const manifest = { version: 1, pending: { source: [], packages: [], built: [] } };
    expect(readAssetsManifest(manifest)).toEqual(manifest);
    for (const bad of [
      { version: 1, pending: { source: [], packages: [] } },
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
