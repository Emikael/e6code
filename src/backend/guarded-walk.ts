import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  assertNotInstalledOpenBotPath,
  authorizedRealPath,
  InstalledOpenBotPathRefused,
  isInstalledOpenBotPath,
} from "./app-home-folder";

const CHECKS_AT_ONCE = 16;

async function mapLimit<Item, Result>(
  items: readonly Item[],
  limit: number,
  work: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const queue = items.entries();
  const results: Result[] = [];
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (const [index, item] of queue) results[index] = await work(item);
    }),
  );
  return results;
}

export interface GuardedWalkOptions {
  skipProtected?: boolean;
}

export async function guardedReaddir(directory: string, options: GuardedWalkOptions = {}): Promise<Dirent[]> {
  await assertNotInstalledOpenBotPath(directory);
  const entries = await readdir(directory, { withFileTypes: true });
  const protectedEntries = await mapLimit(entries, CHECKS_AT_ONCE, (entry) =>
    isInstalledOpenBotPath(join(directory, entry.name)),
  );
  const kept: Dirent[] = [];
  for (const [index, entry] of entries.entries()) {
    if (protectedEntries[index] !== true) {
      kept.push(entry);
    } else if (options.skipProtected !== true) {
      throw new InstalledOpenBotPathRefused(join(directory, entry.name));
    }
  }
  return kept;
}

export async function statGuarded(path: string) {
  return stat(await authorizedRealPath(path));
}

export async function readGuardedFile(path: string): Promise<Buffer>;
export async function readGuardedFile(path: string, encoding: BufferEncoding): Promise<string>;
export async function readGuardedFile(path: string, encoding?: BufferEncoding): Promise<Buffer | string> {
  const real = await authorizedRealPath(path);
  return encoding === undefined ? readFile(real) : readFile(real, encoding);
}

export async function walkGuarded(
  root: string,
  visit: (entry: Dirent, path: string) => Promise<boolean | undefined>,
  options: GuardedWalkOptions = {},
): Promise<void> {
  for (const entry of await guardedReaddir(root, options)) {
    const path = join(root, entry.name);
    const descend = await visit(entry, path);
    if (entry.isDirectory() && descend !== false) await walkGuarded(path, visit, options);
  }
}
