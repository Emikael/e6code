import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./e6-brand-assets-check";

/**
 * T11 (11b): the app's icons, logo colour icons, menu bar icon, DMG background and renderer logos are the files of the
 * Designer's handoff, byte for byte. `e6-brand-assets-handoff.sha256` lists their hashes, taken from the handoff.
 */

const handoff = new Map(
  readFileSync(join(ROOT, "scripts/e6-brand-assets-handoff.sha256"), "utf8")
    .trim()
    .split("\n")
    .map((line) => {
      const [hash, path] = line.split("  ");
      return [path ?? "", hash ?? ""] as const;
    }),
);

const hashOf = (path: string) =>
  existsSync(join(ROOT, path))
    ? createHash("sha256")
        .update(readFileSync(join(ROOT, path)))
        .digest("hex")
    : "missing";

const filesIn = (folder: string) =>
  readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== ".DS_Store")
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();

describe("the E6 assets from the Designer's handoff", () => {
  it("lists 57 files: 36 build files, 18 icon project files and 3 renderer logos", () => {
    expect(handoff.size).toBe(57);
  });

  it("are all in the repository, unchanged", () => {
    const differing = [...handoff].filter(([path, hash]) => hashOf(path) !== hash).map(([path]) => path);
    expect(differing).toEqual([]);
  });

  it("are all that the icon, logo colour and menu bar folders hold", () => {
    for (const folder of [
      "build/logo-colors",
      "build/macos/tray",
      "build/icon-production.icon",
      "build/icon-dev.icon",
      "build/icon-preview.icon",
    ])
      expect(filesIn(folder), folder).toEqual(
        [...handoff.keys()].filter((path) => path.startsWith(`${folder}/`)).sort(),
      );
  });

  it("replace the old renderer logos", () => {
    expect(filesIn("src/renderer/src/assets").filter((path) => path.includes("logo-"))).toEqual(
      [...handoff.keys()].filter((path) => path.startsWith("src/renderer/src/assets/")).sort(),
    );
  });
});
