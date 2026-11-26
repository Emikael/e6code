import { existsSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { APP_LOGO_COLORS, DEFAULT_APP_LOGO_COLOR } from "@openbot/contracts/app-logo-color";
import { describe, expect, it } from "vitest";
import { resolveLogoColorIconPath } from "./app-icon";

/** T11 (11b): every logo colour choice has its icon in the repository, from where the package takes it. */

const sourceRoot = resolve(import.meta.dirname, "../..");
const iconPath = (color: (typeof APP_LOGO_COLORS)[number], platform: NodeJS.Platform) =>
  resolveLogoColorIconPath({ color, platform, isPackaged: false, resourcesPath: "", sourceRoot });

describe("the icon of each logo colour", () => {
  it("defaults to the paper tile, which is the production icon", () => {
    expect(DEFAULT_APP_LOGO_COLOR).toBe("white");
    expect(iconPath("white", "darwin")).toBe(join(sourceRoot, "build", "icon-production-macos-safe-area.png"));
  });

  it("exists for every choice, on macOS and elsewhere", () => {
    const missing = APP_LOGO_COLORS.flatMap((color) =>
      (["darwin", "linux"] as const).map((platform) => iconPath(color, platform)),
    ).filter((path) => !existsSync(path));
    expect(missing).toEqual([]);
  });

  it("is all that the logo colour folder holds", () => {
    const used = APP_LOGO_COLORS.filter((color) => color !== DEFAULT_APP_LOGO_COLOR).flatMap((color) =>
      (["darwin", "linux"] as const).map((platform) => basename(iconPath(color, platform))),
    );
    expect(readdirSync(join(sourceRoot, "build/logo-colors")).sort()).toEqual(used.sort());
  });
});
