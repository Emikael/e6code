import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assertNotInstalledOpenBotPath } from "./app-home-folder";

const EXCLUSIVE_WRITE = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
const STAGING_ATTEMPTS = 8;

export interface StagingFile {
  path: string;
  handle: FileHandle;
}

function failedWith(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export async function createStagingFile(destination: string): Promise<StagingFile> {
  await assertNotInstalledOpenBotPath(destination);
  for (let attempt = 0; attempt < STAGING_ATTEMPTS; attempt += 1) {
    const path = join(dirname(destination), `.e6-${randomBytes(8).toString("hex")}.part`);
    await assertNotInstalledOpenBotPath(path);
    try {
      return { path, handle: await open(path, EXCLUSIVE_WRITE, 0o600) };
    } catch (error) {
      if (!failedWith(error, "EEXIST")) throw error;
    }
  }
  throw new Error(`Could not create a staging file next to ${destination}.`);
}
