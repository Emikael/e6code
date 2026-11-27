import { readFileSync } from "node:fs";
import { join } from "node:path";
import { APP_LOGO_COLORS } from "@openbot/contracts/app-logo-color";
import { describe, expect, it } from "vitest";
import { dockAndTrayImages, verifyImages } from "./e6-dock-tray-evidence";

/**
 * T11 (11g): the Dock and the menu bar cannot be photographed by a run (no screen capture), so their evidence is the
 * exact image files that the app loads: the paths come from the app's own functions, for a development run and for a
 * packaged app (through electron-builder.yml), and each file's hash is the Designer's.
 */

const ROOT = join(import.meta.dirname, "..");
const builder = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
const handoff = readFileSync(join(ROOT, "scripts/e6-brand-assets-handoff.sha256"), "utf8");
const readFile = (path: string) => readFileSync(join(ROOT, path));

describe("the images of the Dock and the menu bar", () => {
  const images = dockAndTrayImages(ROOT, builder);

  it("are each build's Dock icon, each logo colour's, the two menu bar pictures and the bundle icon", () => {
    const named = images.map((image) => image.name).sort();
    expect(named).toEqual(
      [
        "dock dev",
        "dock preview",
        "dock production",
        ...APP_LOGO_COLORS.filter((color) => color !== "white").map((color) => `dock colour ${color}`),
        "menu bar",
        "menu bar @2x",
        "bundle icon",
      ].sort(),
    );
  });

  it("are the Designer's files, both in a development run and in a packaged app", () => {
    const rows = verifyImages(images, handoff, readFile);
    expect(rows.filter((row) => row.problem !== null)).toEqual([]);
    expect(rows).toHaveLength(images.length);
    expect(rows.every((row) => /^[0-9a-f]{64}$/u.test(row.sha256))).toBe(true);
  });

  it("fail when a file is not the Designer's", () => {
    const changed = (path: string) =>
      path === "build/macos/tray/trayTemplate.png" ? Buffer.from("another picture") : readFile(path);
    expect(verifyImages(images, handoff, changed).flatMap((row) => (row.problem === null ? [] : [row.name]))).toEqual([
      "menu bar",
    ]);
  });

  it("fail when the packaged app would not hold a file, or would hold another one", () => {
    const without = builder.replace(
      "    - from: build/icon-dev-macos-safe-area.png\n      to: icons/icon-dev-macos-safe-area.png\n",
      "",
    );
    const swapped = builder.replace(
      "    - from: build/icon-dev-macos-safe-area.png\n",
      "    - from: build/icon-preview-macos-safe-area.png\n",
    );
    for (const config of [without, swapped]) {
      expect(config).not.toBe(builder);
      const failed = verifyImages(dockAndTrayImages(ROOT, config), handoff, readFile).filter(
        (row) => row.problem !== null,
      );
      expect(failed.map((row) => row.name)).toEqual(["dock dev"]);
    }
  });
});
