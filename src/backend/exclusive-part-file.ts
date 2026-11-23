import { constants } from "node:fs";
import { type FileHandle, lstat, open, rm } from "node:fs/promises";
import { assertNotInstalledOpenBotPath } from "./app-home-folder";

const EXCLUSIVE_WRITE = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);

function failedWith(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export async function openExclusivePartFile(part: string): Promise<FileHandle> {
  await assertNotInstalledOpenBotPath(part);
  try {
    return await open(part, EXCLUSIVE_WRITE, 0o600);
  } catch (error) {
    if (!failedWith(error, "EEXIST")) throw error;
  }
  const existing = await lstat(part);
  if (!existing.isFile()) throw new Error(`${part} already exists and is not a plain file, so it was not replaced.`);
  await rm(part);
  return open(part, EXCLUSIVE_WRITE, 0o600);
}
