import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, posix, relative, resolve, sep } from "node:path";
import { APP_LOGO_COLORS, DEFAULT_APP_LOGO_COLOR } from "@openbot/contracts/app-logo-color";
import { createOpenBotLogger } from "@openbot/logging";
import { Schema } from "effect";
import { parse } from "yaml";
import { resolveAppIconPath, resolveLogoColorIconPath, resolveMenuBarIconPath } from "../src/main/app-icon";

/**
 * T11 (BRAND-1, 11g): the evidence for the Dock and the menu bar. A run takes no screen capture, so this takes the
 * exact image files that the app loads, with the paths from the app's own functions: for a development run, and for a
 * packaged macOS app through electron-builder.yml. Each file's hash must be the one in the Designer's handoff. Then,
 * in a hidden window, it draws them at Dock and menu-bar size. The drawing shows the files, not how macOS renders
 * them, and not the tint that a development run puts on its Dock icon. The real Dock and menu bar stay a manual check.
 *
 *   bun scripts/e6-dock-tray-evidence.ts <new-directory>
 */

export const ROOT = resolve(import.meta.dirname, "..");
const HANDOFF = "scripts/e6-brand-assets-handoff.sha256";
/** A made-up place for a packaged app's resources, to turn the app's own paths into names inside it. */
const RESOURCES = "/Resources";

export type DockTraySurface = "dock" | "menu-bar" | "bundle-icon";

export interface DockTrayImage {
  name: string;
  surface: DockTraySurface;
  /** The file a development run loads, relative to the repository. */
  file: string;
  /** The repository file that electron-builder puts where a packaged app looks for it, or null when none is. */
  packaged: string | null;
}

const Resource = Schema.Union([
  Schema.String,
  Schema.Struct({
    from: Schema.String,
    to: Schema.optional(Schema.String),
    filter: Schema.optional(Schema.Array(Schema.String)),
  }),
]);
const decodeBuilder = Schema.decodeUnknownSync(
  Schema.Struct({
    extraResources: Schema.optional(Schema.Array(Resource)),
    mac: Schema.optional(Schema.Struct({ extraResources: Schema.optional(Schema.Array(Resource)) })),
  }),
);

/** The repository file behind a path of a packaged macOS app's resources: an entry names a file or a folder. */
function packagedSource(builderYaml: string, path: string): string | null {
  const config = decodeBuilder(parse(builderYaml));
  const entries = [...(config.extraResources ?? []), ...(config.mac?.extraResources ?? [])];
  for (const entry of entries) {
    if (typeof entry === "string" || entry.to === undefined) continue;
    if (entry.to === path) return entry.from;
    if (!path.startsWith(`${entry.to}/`)) continue;
    // The only filter these folders use takes the PNG files.
    if (entry.filter && !(entry.filter.includes("*.png") && path.endsWith(".png"))) continue;
    return posix.join(entry.from, path.slice(entry.to.length + 1));
  }
  return null;
}

const inside = (root: string, path: string): string => relative(root, path).split(sep).join("/");

export function dockAndTrayImages(root: string, builderYaml: string): DockTrayImage[] {
  const image = (name: string, surface: DockTraySurface, path: (isPackaged: boolean) => string): DockTrayImage => ({
    name,
    surface,
    file: inside(root, path(false)),
    packaged: packagedSource(builderYaml, inside(RESOURCES, path(true))),
  });
  const from = (isPackaged: boolean) => ({ isPackaged, resourcesPath: RESOURCES, sourceRoot: root });
  const dock = (["production", "dev", "preview"] as const).map((variant) =>
    image(`dock ${variant}`, "dock", (isPackaged) =>
      resolveAppIconPath({ variant, platform: "darwin", ...from(isPackaged) }),
    ),
  );
  const colours = APP_LOGO_COLORS.filter((color) => color !== DEFAULT_APP_LOGO_COLOR).map((color) =>
    image(`dock colour ${color}`, "dock", (isPackaged) =>
      resolveLogoColorIconPath({ color, platform: "darwin", ...from(isPackaged) }),
    ),
  );
  // macOS takes the @2x file beside the one the app names.
  const menuBar = ["", "@2x"].map((scale) =>
    image(scale === "" ? "menu bar" : `menu bar ${scale}`, "menu-bar", (isPackaged) =>
      resolveMenuBarIconPath(from(isPackaged)).replace(/\.png$/u, `${scale}.png`),
    ),
  );
  // A packaged production app leaves the Dock to its bundle's icon until a person picks a colour. It is a compiled
  // asset catalog: it can be compared, and not drawn here.
  const bundle: DockTrayImage = {
    name: "bundle icon",
    surface: "bundle-icon",
    file: "build/macos/Assets.car",
    packaged: packagedSource(builderYaml, "Assets.car"),
  };
  return [...dock, ...colours, ...menuBar, bundle];
}

export interface DockTrayRow extends DockTrayImage {
  sha256: string;
  problem: string | null;
}

export function verifyImages(
  images: readonly DockTrayImage[],
  handoff: string,
  read: (path: string) => Buffer,
): DockTrayRow[] {
  const pinned = new Map(
    handoff
      .trim()
      .split("\n")
      .map((line) => [line.slice(66), line.slice(0, 64)] as const),
  );
  return images.map((image) => {
    const sha256 = createHash("sha256").update(read(image.file)).digest("hex");
    const problem =
      image.packaged === null
        ? "a packaged app would not hold it"
        : image.packaged !== image.file
          ? `a packaged app would hold ${image.packaged} instead`
          : pinned.get(image.file) !== sha256
            ? "it is not the Designer's file"
            : null;
    return { ...image, sha256, problem };
  });
}

if (import.meta.main) {
  const logger = createOpenBotLogger("e6-dock-tray-evidence");
  const directory = resolve(process.argv[2] ?? "");
  if (process.argv[2] === undefined) throw new Error("Give a new directory for the evidence.");
  // Fails when the directory exists, so that no earlier evidence is overwritten.
  mkdirSync(directory);
  const builderYaml = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
  const rows = verifyImages(dockAndTrayImages(ROOT, builderYaml), readFileSync(join(ROOT, HANDOFF), "utf8"), (path) =>
    readFileSync(join(ROOT, path)),
  );
  writeFileSync(
    join(directory, "files.md"),
    [
      "| Image | File | SHA-256 | Result |",
      "|---|---|---|---|",
      ...rows.map(
        (row) => `| ${row.name} | \`${row.file}\` | \`${row.sha256}\` | ${row.problem ?? "the Designer's"} |`,
      ),
      "",
    ].join("\n"),
  );
  const drawn = rows
    .filter((row) => row.surface !== "bundle-icon")
    .map((row) => ({ name: row.name, surface: row.surface, path: join(ROOT, row.file) }));
  writeFileSync(join(directory, "images.json"), JSON.stringify(drawn));
  const electron: string = createRequire(import.meta.url)("electron");
  const sheet = spawnSync(electron, [join(ROOT, "scripts/e6-dock-tray-sheet.cjs"), directory], {
    stdio: "inherit",
    timeout: 60_000,
  });
  const failed = rows.filter((row) => row.problem !== null);
  if (failed.length > 0 || sheet.status !== 0) {
    logger.error(`FAILED: ${failed.length} file(s) wrong; the drawing ended with ${sheet.status}.`);
    process.exit(1);
  }
  logger.info(`PASSED: ${rows.length} files are the Designer's. Evidence: ${directory}`);
}
