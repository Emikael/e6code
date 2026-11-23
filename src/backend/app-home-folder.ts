import { readlinkSync, realpathSync } from "node:fs";
import { readlink, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { APP_HOME_FOLDER_NAME, INSTALLED_OPENBOT_HOME_FOLDER_NAME } from "@openbot/contracts/app-folders";

export { APP_HOME_FOLDER_NAME, INSTALLED_OPENBOT_HOME_FOLDER_NAME };

export class InstalledOpenBotPathRefused extends Error {
  constructor(readonly path: string) {
    super(
      `E6 Code does not read or change the installed OpenBot's folders, so it refuses ${path}. Choose a path outside OpenBot's folders.`,
    );
  }
}

interface InstalledOpenBotLocation {
  base: string;
  matches: (name: string) => boolean;
}

export interface InstalledOpenBotEnvironment {
  home: string;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
}

const startingWith = (prefix: string) => (name: string) => name.toLowerCase().startsWith(prefix);
const containing = (part: string) => (name: string) => name.toLowerCase().includes(part);
const OPENBOT_NAME = startingWith("openbot");
const OPENBOT_APP_ID = startingWith("app.openbot");

function currentEnvironment(): InstalledOpenBotEnvironment {
  return { home: homedir(), platform: process.platform, env: process.env };
}

function absoluteOr(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && isAbsolute(trimmed) ? trimmed : fallback;
}

export function installedOpenBotLocations(environment: InstalledOpenBotEnvironment): InstalledOpenBotLocation[] {
  const { home, env } = environment;
  const library = join(home, "Library");
  const configHome = absoluteOr(env.XDG_CONFIG_HOME, join(home, ".config"));
  const cacheHome = absoluteOr(env.XDG_CACHE_HOME, join(home, ".cache"));
  const dataHome = absoluteOr(env.XDG_DATA_HOME, join(home, ".local", "share"));
  const locations: InstalledOpenBotLocation[] = [
    { base: home, matches: (name) => name.toLowerCase() === INSTALLED_OPENBOT_HOME_FOLDER_NAME.toLowerCase() },
    { base: join(library, "Application Support"), matches: OPENBOT_NAME },
    { base: join(library, "Caches"), matches: containing("openbot") },
    { base: join(library, "Logs"), matches: OPENBOT_NAME },
    { base: join(library, "Preferences"), matches: OPENBOT_APP_ID },
    { base: join(library, "Saved Application State"), matches: OPENBOT_APP_ID },
    { base: join(library, "HTTPStorages"), matches: OPENBOT_APP_ID },
    { base: join(library, "WebKit"), matches: OPENBOT_APP_ID },
    { base: join(library, "LaunchAgents"), matches: OPENBOT_APP_ID },
    { base: "/Library/Application Support", matches: OPENBOT_NAME },
    { base: "/Library/LaunchAgents", matches: OPENBOT_APP_ID },
    { base: "/Library/LaunchDaemons", matches: OPENBOT_APP_ID },
    { base: "/Applications", matches: OPENBOT_NAME },
    { base: join(home, "Applications"), matches: OPENBOT_NAME },
    { base: "/usr/local/bin", matches: startingWith("openbot-host") },
    { base: configHome, matches: OPENBOT_NAME },
    { base: join(configHome, "autostart"), matches: OPENBOT_NAME },
    { base: cacheHome, matches: OPENBOT_NAME },
    { base: dataHome, matches: OPENBOT_NAME },
    { base: join(dataHome, "applications"), matches: OPENBOT_NAME },
    { base: "/opt", matches: OPENBOT_NAME },
  ];
  for (const key of ["APPDATA", "LOCALAPPDATA"] as const) {
    const root = env[key]?.trim();
    if (!root) continue;
    locations.push({ base: root, matches: OPENBOT_NAME });
    if (key === "LOCALAPPDATA") locations.push({ base: join(root, "Programs"), matches: OPENBOT_NAME });
  }
  return locations;
}

function firstNameBelow(base: string, target: string, platform: NodeJS.Platform): string | null {
  const folded = (path: string) => (platform === "darwin" || platform === "win32" ? path.toLowerCase() : path);
  const relativePath = relative(folded(resolve(base)), folded(resolve(target)));
  if (relativePath === "" || relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath))
    return null;
  return relativePath.split(sep)[0] ?? null;
}

function targetIsInside(
  locations: readonly InstalledOpenBotLocation[],
  baseVariants: (base: string) => readonly string[],
  targets: readonly string[],
  platform: NodeJS.Platform,
): boolean {
  return locations.some((location) =>
    baseVariants(location.base).some((base) =>
      targets.some((target) => {
        const name = firstNameBelow(base, target, platform);
        return name !== null && location.matches(name);
      }),
    ),
  );
}

const MAX_LINK_DEPTH = 40;

async function realPathOrNearestParent(path: string, depth = 0): Promise<string> {
  const start = resolve(path);
  const tail: string[] = [];
  for (let current = start; ; current = dirname(current)) {
    try {
      return join(await realpath(current), ...[...tail].reverse());
    } catch (error) {
      if (!(error instanceof Error && "code" in error)) throw error;
      if (error.code === "ENOENT" && depth < MAX_LINK_DEPTH) {
        const target = await readlink(current).catch(() => null);
        if (target !== null) {
          const followed = await realPathOrNearestParent(resolve(dirname(current), target), depth + 1);
          return join(followed, ...[...tail].reverse());
        }
      }
      if (dirname(current) === current) return start;
      tail.push(basename(current));
    }
  }
}

function realPathOrNearestParentSync(path: string, depth = 0): string {
  const start = resolve(path);
  const tail: string[] = [];
  for (let current = start; ; current = dirname(current)) {
    try {
      return join(realpathSync(current), ...[...tail].reverse());
    } catch (error) {
      if (!(error instanceof Error && "code" in error)) throw error;
      if (error.code === "ENOENT" && depth < MAX_LINK_DEPTH) {
        let target: string | null = null;
        try {
          target = readlinkSync(current);
        } catch {
          target = null;
        }
        if (target !== null) {
          const followed = realPathOrNearestParentSync(resolve(dirname(current), target), depth + 1);
          return join(followed, ...[...tail].reverse());
        }
      }
      if (dirname(current) === current) return start;
      tail.push(basename(current));
    }
  }
}

export async function isInstalledOpenBotPath(
  path: string,
  environment: InstalledOpenBotEnvironment = currentEnvironment(),
): Promise<boolean> {
  const locations = installedOpenBotLocations(environment);
  const realBases = new Map(
    await Promise.all(
      locations.map(async (location) => [location.base, await realPathOrNearestParent(location.base)] as const),
    ),
  );
  const targets = [resolve(path), await realPathOrNearestParent(path)];
  return targetIsInside(locations, (base) => [base, realBases.get(base) ?? base], targets, environment.platform);
}

export function isInstalledOpenBotPathSync(
  path: string,
  environment: InstalledOpenBotEnvironment = currentEnvironment(),
): boolean {
  const locations = installedOpenBotLocations(environment);
  const targets = [resolve(path), realPathOrNearestParentSync(path)];
  return targetIsInside(locations, (base) => [base, realPathOrNearestParentSync(base)], targets, environment.platform);
}

export async function assertNotInstalledOpenBotPath(path: string): Promise<void> {
  if (await isInstalledOpenBotPath(path)) throw new InstalledOpenBotPathRefused(path);
}

export function assertNotInstalledOpenBotPathSync(path: string): void {
  if (isInstalledOpenBotPathSync(path)) throw new InstalledOpenBotPathRefused(path);
}
