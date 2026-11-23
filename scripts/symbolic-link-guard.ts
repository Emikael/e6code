import { lstat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { isMissingFileError } from "../src/backend/file-errors";

export async function symbolicLinkOnPath(base: string, target: string): Promise<string | null> {
  let current = base;
  for (const part of relative(base, target).split(sep).filter(Boolean)) {
    current = join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) return current;
    } catch (error) {
      if (isMissingFileError(error)) return null;
      throw error;
    }
  }
  return null;
}

export async function refuseSymbolicLinkOnPath(base: string, target: string): Promise<void> {
  const link = await symbolicLinkOnPath(base, target);
  if (link !== null) throw new Error(`Refusing to read or delete through the symbolic link ${link}.`);
}
