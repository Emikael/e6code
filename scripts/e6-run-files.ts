import { closeSync, constants, lstatSync, mkdirSync, openSync, realpathSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export class RunFileError extends Error {}

const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/u;
const REPORT_NAME = /^report(?:-[a-z]+)?(?:-\d+)?\.json$/u;
export const BUILD_DIRECTORY = ".openbot-build";
export const RUN_ROOT_DIRECTORY = "e6-no-upstream";
export const REQUEST_LOG_FILE = "requests.jsonl";
export const RUNNER_LOG_FILE = "dev.log";
export const REPORT_FILE = "report.json";

export function isRunId(value: string): boolean {
  return RUN_ID.test(value);
}

function checkedFolder(parent: string, name: string, create: boolean): string {
  const path = join(parent, name);
  let info: ReturnType<typeof lstatSync>;
  try {
    info = lstatSync(path);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT") || !create) {
      throw new RunFileError(`${path} does not exist.`);
    }
    mkdirSync(path, { mode: 0o700 });
    info = lstatSync(path);
  }
  if (info.isSymbolicLink() || !info.isDirectory()) throw new RunFileError(`${path} is a link or not a folder.`);
  return path;
}

export function runRoot(worktree: string, create: boolean): string {
  let real: string;
  try {
    real = realpathSync(worktree);
  } catch (error) {
    throw new RunFileError(
      `The worktree ${worktree} cannot be resolved: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const buildFolder = checkedFolder(real, BUILD_DIRECTORY, create);
  const root = checkedFolder(buildFolder, RUN_ROOT_DIRECTORY, create);
  if (realpathSync(root) !== join(real, BUILD_DIRECTORY, RUN_ROOT_DIRECTORY)) {
    throw new RunFileError(`${root} does not resolve to a place inside the worktree ${real}.`);
  }
  return root;
}

export function createRunDirectory(worktree: string, runId: string): string {
  if (!isRunId(runId)) throw new RunFileError(`"${runId}" is not a valid run id.`);
  const root = runRoot(worktree, true);
  const directory = join(root, runId);
  mkdirSync(directory, { mode: 0o700 });
  return checkedFolder(root, runId, false);
}

export function writeExclusive(path: string, content: string): void {
  const descriptor = openSync(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0),
    0o600,
  );
  try {
    if (content !== "") writeSync(descriptor, content);
  } finally {
    closeSync(descriptor);
  }
}

export function writeNewFile(directory: string, stem: string, content: string): string {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const path = join(directory, attempt === 0 ? `${stem}.json` : `${stem}-${attempt}.json`);
    try {
      writeExclusive(path, content);
      return path;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
  }
  throw new RunFileError(`No free file name for ${stem} in ${directory}.`);
}

export interface RunInput {
  runDirectory: string;
  reportPath: string;
  requestLogPath: string;
}

function regularFile(path: string): string {
  const info = lstatSync(path);
  if (info.isSymbolicLink() || !info.isFile()) throw new RunFileError(`${path} is not a regular file.`);
  return realpathSync(path);
}

export function resolveRunInput(worktree: string, input: string): RunInput {
  const root = runRoot(worktree, false);
  const absolute = resolve(input);
  const runDirectoryName = basename(dirname(absolute));
  const fileName = basename(absolute);
  if (!isRunId(runDirectoryName) || !REPORT_NAME.test(fileName)) {
    throw new RunFileError(`${input} is not a report inside a run directory of ${root}.`);
  }
  const runDirectory = checkedFolder(root, runDirectoryName, false);
  const candidate = join(runDirectory, fileName);
  let reportPath: string;
  try {
    reportPath = regularFile(candidate);
    if (realpathSync(absolute) !== reportPath) {
      throw new RunFileError(`${input} is not the report ${candidate} of this worktree.`);
    }
  } catch (error) {
    if (error instanceof RunFileError) throw error;
    throw new RunFileError(`${input} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  const requestLogPath = join(runDirectory, REQUEST_LOG_FILE);
  try {
    regularFile(requestLogPath);
  } catch {
    throw new RunFileError(`The run directory ${runDirectory} has no ${REQUEST_LOG_FILE}.`);
  }
  return { runDirectory, reportPath, requestLogPath };
}
