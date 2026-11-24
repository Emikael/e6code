import { closeSync, constants, lstatSync, mkdirSync, openSync, realpathSync, writeSync } from "node:fs";
import { join, relative, sep } from "node:path";

export class RunFileError extends Error {}

const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/u;
const REPORT_NAME = /^report(?:-[a-z]+)?(?:-\d+)?\.json$/u;
export const REQUEST_LOG_FILE = "requests.jsonl";
export const RUNNER_LOG_FILE = "dev.log";
export const REPORT_FILE = "report.json";

export function isRunId(value: string): boolean {
  return RUN_ID.test(value);
}

export function createRunDirectory(root: string, runId: string): string {
  if (!isRunId(runId)) throw new RunFileError(`"${runId}" is not a valid run id.`);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const directory = join(realpathSync(root), runId);
  mkdirSync(directory, { mode: 0o700 });
  return directory;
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

export function resolveRunInput(root: string, input: string): RunInput {
  let realRoot: string;
  let realInput: string;
  try {
    realRoot = realpathSync(root);
    realInput = regularFile(input);
  } catch (error) {
    if (error instanceof RunFileError) throw error;
    throw new RunFileError(`${input} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parts = relative(realRoot, realInput).split(sep);
  const [directoryName, fileName] = parts;
  if (
    parts.length !== 2 ||
    directoryName === undefined ||
    fileName === undefined ||
    !isRunId(directoryName) ||
    !REPORT_NAME.test(fileName)
  ) {
    throw new RunFileError(`${input} is not a report inside a run directory of ${realRoot}.`);
  }
  const runDirectory = join(realRoot, directoryName);
  const requestLogPath = join(runDirectory, REQUEST_LOG_FILE);
  try {
    regularFile(requestLogPath);
  } catch {
    throw new RunFileError(`The run directory ${runDirectory} has no ${REQUEST_LOG_FILE}.`);
  }
  return { runDirectory, reportPath: realInput, requestLogPath };
}
