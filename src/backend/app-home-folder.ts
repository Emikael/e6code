import { readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { readdir, readlink, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { APP_HOME_FOLDER_NAME, INSTALLED_OPENBOT_HOME_FOLDER_NAME } from "@openbot/contracts/app-folders";

export { APP_HOME_FOLDER_NAME, INSTALLED_OPENBOT_HOME_FOLDER_NAME };

export class InstalledOpenBotPathRefused extends Error {
  constructor(readonly path: string) {
    super(
      `E6 Code 2 does not read or change the installed OpenBot's folders, so it refuses ${path}. Choose a path outside OpenBot's folders.`,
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

const HOME_FOLDER = /^openbot$/iu;
const PROFILE_FOLDER = /^openbot(?: dev(?: test client| host)?(?: (?:\d{4,5}|wt-[0-9a-f]{64}))?)?$/iu;
const APP_ID_ENTRY = /^app\.openbot\.(?:desktop|host)(?:[.-].+)?$/iu;
const CACHE_FOLDER = /^(?:openbot|openbot-updater|app\.openbot\.desktop(?:\..+)?)$/iu;
const LINUX_ENTRY = /^openbot(?:-(?:container|hosted|updater|dev|preview))?(?:\.(?:desktop|png))?$/iu;
const APP_BUNDLE = /^openbot(?: dev| preview)?\.app$/iu;
const HOST_COMMAND = /^openbot-host$/iu;
const ROOT_LISTING_MS = 2_000;

function currentEnvironment(): InstalledOpenBotEnvironment {
  return { home: homedir(), platform: process.platform, env: process.env };
}

function absoluteOr(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && isAbsolute(trimmed) ? trimmed : fallback;
}

function location(base: string, ...patterns: RegExp[]): InstalledOpenBotLocation {
  return { base, matches: (name) => patterns.some((pattern) => pattern.test(name)) };
}

export function installedOpenBotLocations(environment: InstalledOpenBotEnvironment): InstalledOpenBotLocation[] {
  const { home, env } = environment;
  const library = join(home, "Library");
  const configHomes = new Set([join(home, ".config"), absoluteOr(env.XDG_CONFIG_HOME, join(home, ".config"))]);
  const cacheHomes = new Set([join(home, ".cache"), absoluteOr(env.XDG_CACHE_HOME, join(home, ".cache"))]);
  const dataHomes = new Set([
    join(home, ".local", "share"),
    absoluteOr(env.XDG_DATA_HOME, join(home, ".local", "share")),
  ]);
  const locations: InstalledOpenBotLocation[] = [
    location(home, HOME_FOLDER),
    location(join(library, "Application Support"), PROFILE_FOLDER),
    location(join(library, "Caches"), CACHE_FOLDER),
    location(join(library, "Logs"), PROFILE_FOLDER),
    location(join(library, "Preferences"), APP_ID_ENTRY),
    location(join(library, "Saved Application State"), APP_ID_ENTRY),
    location(join(library, "HTTPStorages"), APP_ID_ENTRY),
    location(join(library, "WebKit"), APP_ID_ENTRY),
    location(join(library, "LaunchAgents"), APP_ID_ENTRY),
    location("/Library/Application Support", PROFILE_FOLDER),
    location("/Library/LaunchAgents", APP_ID_ENTRY),
    location("/Library/LaunchDaemons", APP_ID_ENTRY),
    location("/Applications", APP_BUNDLE),
    location(join(home, "Applications"), APP_BUNDLE),
    location("/usr/local/bin", HOST_COMMAND),
    location("/opt", HOME_FOLDER),
  ];
  for (const base of configHomes) {
    locations.push(location(base, PROFILE_FOLDER, LINUX_ENTRY), location(join(base, "autostart"), LINUX_ENTRY));
  }
  for (const base of cacheHomes) locations.push(location(base, LINUX_ENTRY));
  for (const base of dataHomes)
    locations.push(location(base, LINUX_ENTRY), location(join(base, "applications"), LINUX_ENTRY));
  for (const key of ["APPDATA", "LOCALAPPDATA"] as const) {
    const root = env[key]?.trim();
    if (!root) continue;
    locations.push(location(root, PROFILE_FOLDER));
    if (key === "LOCALAPPDATA") locations.push(location(join(root, "Programs"), PROFILE_FOLDER));
  }
  return locations;
}

function folded(path: string, platform: NodeJS.Platform): string {
  return platform === "darwin" || platform === "win32" ? path.toLowerCase() : path;
}

function firstNameBelow(base: string, target: string, platform: NodeJS.Platform): string | null {
  const relativePath = relative(folded(resolve(base), platform), folded(resolve(target), platform));
  if (relativePath === "" || relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath))
    return null;
  return relativePath.split(sep)[0] ?? null;
}

function insideOrEqual(root: string, target: string, platform: NodeJS.Platform): boolean {
  const relativePath = relative(folded(resolve(root), platform), folded(resolve(target), platform));
  return (
    relativePath === "" || (relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath))
  );
}

const MAX_LINK_DEPTH = 40;

async function realPath(path: string, depth = 0): Promise<string> {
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
          return join(await realPath(resolve(dirname(current), target), depth + 1), ...[...tail].reverse());
        }
      }
      if (dirname(current) === current) return start;
      tail.push(basename(current));
    }
  }
}

function realPathSync(path: string, depth = 0): string {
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
          return join(realPathSync(resolve(dirname(current), target), depth + 1), ...[...tail].reverse());
        }
      }
      if (dirname(current) === current) return start;
      tail.push(basename(current));
    }
  }
}

interface RootListing {
  at: number;
  roots: string[];
  ids: Set<string>;
}

const rootListings = new Map<string, RootListing>();

function listingKey(environment: InstalledOpenBotEnvironment): string {
  const { env } = environment;
  return JSON.stringify([
    environment.home,
    environment.platform,
    env.XDG_CONFIG_HOME,
    env.XDG_CACHE_HOME,
    env.XDG_DATA_HOME,
    env.APPDATA,
    env.LOCALAPPDATA,
  ]);
}

function installedRoots(environment: InstalledOpenBotEnvironment, listing: string[][]): string[] {
  const locations = installedOpenBotLocations(environment);
  const roots: string[] = [];
  for (const [index, names] of listing.entries()) {
    const found = locations[index];
    if (!found) continue;
    for (const name of names) if (found.matches(name)) roots.push(join(found.base, name));
  }
  return roots;
}

async function namesIn(base: string): Promise<string[]> {
  try {
    return await readdir(base);
  } catch {
    return [];
  }
}

const baseListings = new Map<string, { at: number; bases: Map<string, string> }>();

async function realBases(environment: InstalledOpenBotEnvironment): Promise<Map<string, string>> {
  const key = listingKey(environment);
  const cached = baseListings.get(key);
  if (cached && Date.now() - cached.at < ROOT_LISTING_MS) return cached.bases;
  const bases = new Map(
    await Promise.all(
      installedOpenBotLocations(environment).map(async (entry) => [entry.base, await realPath(entry.base)] as const),
    ),
  );
  baseListings.set(key, { at: Date.now(), bases });
  return bases;
}

async function realRoots(environment: InstalledOpenBotEnvironment): Promise<RootListing> {
  const key = listingKey(environment);
  const cached = rootListings.get(key);
  if (cached && Date.now() - cached.at < ROOT_LISTING_MS) return cached;
  const listing = await Promise.all(installedOpenBotLocations(environment).map((entry) => namesIn(entry.base)));
  const lexical = installedRoots(environment, listing);
  const roots = await Promise.all(lexical.map((root) => realPath(root)));
  const identities = await Promise.all([...lexical, ...roots].map((root) => identityOf(root)));
  const entry: RootListing = { at: Date.now(), roots, ids: new Set(identities.filter((id) => id !== null)) };
  rootListings.set(key, entry);
  return entry;
}

function realRootsSync(environment: InstalledOpenBotEnvironment): RootListing {
  const key = listingKey(environment);
  const cached = rootListings.get(key);
  if (cached && Date.now() - cached.at < ROOT_LISTING_MS) return cached;
  const listing = installedOpenBotLocations(environment).map((entry) => {
    try {
      return readdirSync(entry.base);
    } catch {
      return [];
    }
  });
  const lexical = installedRoots(environment, listing);
  const roots = lexical.map((root) => realPathSync(root));
  const ids = new Set(
    [...lexical, ...roots].map((root) => identityOfSync(root)).filter((id): id is string => id !== null),
  );
  const entry: RootListing = { at: Date.now(), roots, ids };
  rootListings.set(key, entry);
  return entry;
}

function namedUnderProtectedBase(
  environment: InstalledOpenBotEnvironment,
  targets: readonly string[],
  baseVariants: (base: string) => readonly string[],
): boolean {
  return installedOpenBotLocations(environment).some((entry) =>
    baseVariants(entry.base).some((base) =>
      targets.some((target) => {
        const name = firstNameBelow(base, target, environment.platform);
        return name !== null && entry.matches(name);
      }),
    ),
  );
}

function identityKey(info: { dev: bigint; ino: bigint }): string | null {
  return info.ino === 0n ? null : `${info.dev}:${info.ino}`;
}

async function identityOf(path: string): Promise<string | null> {
  try {
    return identityKey(await stat(path, { bigint: true }));
  } catch {
    return null;
  }
}

function identityOfSync(path: string): string | null {
  try {
    return identityKey(statSync(path, { bigint: true }));
  } catch {
    return null;
  }
}

function ancestorsOf(path: string): string[] {
  const chain: string[] = [];
  for (let current = resolve(path); ; current = dirname(current)) {
    chain.push(current);
    if (dirname(current) === current) return chain;
  }
}

export async function isUnderIdentity(
  path: string,
  identities: ReadonlySet<string>,
  identify: (path: string) => Promise<string | null> = identityOf,
): Promise<boolean> {
  for (const ancestor of ancestorsOf(path)) {
    const id = await identify(ancestor);
    if (id !== null && identities.has(id)) return true;
  }
  return false;
}

function isUnderIdentitySync(path: string, identities: ReadonlySet<string>): boolean {
  return ancestorsOf(path).some((ancestor) => {
    const id = identityOfSync(ancestor);
    return id !== null && identities.has(id);
  });
}

const DATA_VOLUME = "/System/Volumes/Data";

function withoutDataVolume(path: string, platform: NodeJS.Platform): string[] {
  const resolved = resolve(path);
  return platform === "darwin" && resolved.startsWith(`${DATA_VOLUME}/`) ? [resolved.slice(DATA_VOLUME.length)] : [];
}

export async function isInstalledOpenBotPath(
  path: string,
  environment: InstalledOpenBotEnvironment = currentEnvironment(),
): Promise<boolean> {
  const real = await realPath(path);
  const targets = [
    resolve(path),
    real,
    ...withoutDataVolume(path, environment.platform),
    ...withoutDataVolume(real, environment.platform),
  ];
  const bases = await realBases(environment);
  if (namedUnderProtectedBase(environment, targets, (base) => [base, bases.get(base) ?? base])) return true;
  const { roots, ids } = await realRoots(environment);
  if (roots.some((root) => targets.some((target) => insideOrEqual(root, target, environment.platform)))) return true;
  return (await isUnderIdentity(path, ids)) || (await isUnderIdentity(real, ids));
}

export function isInstalledOpenBotPathSync(
  path: string,
  environment: InstalledOpenBotEnvironment = currentEnvironment(),
): boolean {
  const real = realPathSync(path);
  const targets = [
    resolve(path),
    real,
    ...withoutDataVolume(path, environment.platform),
    ...withoutDataVolume(real, environment.platform),
  ];
  if (namedUnderProtectedBase(environment, targets, (base) => [base, realPathSync(base)])) return true;
  const { roots, ids } = realRootsSync(environment);
  if (roots.some((root) => targets.some((target) => insideOrEqual(root, target, environment.platform)))) return true;
  return isUnderIdentitySync(path, ids) || isUnderIdentitySync(real, ids);
}

export async function authorizedRealPath(path: string): Promise<string> {
  await assertNotInstalledOpenBotPath(path);
  return realPath(path);
}

export async function assertNotInstalledOpenBotPath(path: string): Promise<void> {
  if (await isInstalledOpenBotPath(path)) throw new InstalledOpenBotPathRefused(path);
}

export function assertNotInstalledOpenBotPathSync(path: string): void {
  if (isInstalledOpenBotPathSync(path)) throw new InstalledOpenBotPathRefused(path);
}
