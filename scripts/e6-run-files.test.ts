import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUILD_DIRECTORY,
  createRunDirectory,
  isRunId,
  REPORT_FILE,
  REQUEST_LOG_FILE,
  RUN_ROOT_DIRECTORY,
  resolveRunInput,
  runRoot,
  writeExclusive,
  writeNewFile,
} from "./e6-run-files";

const RUN = "0f3c9d2e-4b1a-4c55-9a87-2f6d1e0b7c34";
const directories: string[] = [];

function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), "e6-run-files-"));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function prepare(worktree: string, runId = RUN): string {
  const directory = createRunDirectory(worktree, runId);
  writeExclusive(join(directory, REQUEST_LOG_FILE), "");
  writeExclusive(join(directory, REPORT_FILE), '{"a":1}\n');
  return directory;
}

describe("run directory and exclusive files", () => {
  it("creates the folders under the real worktree, a run directory once, and never reuses one", () => {
    const worktree = temporary();
    const directory = createRunDirectory(worktree, RUN);
    expect(directory.endsWith(join(BUILD_DIRECTORY, RUN_ROOT_DIRECTORY, RUN))).toBe(true);
    expect(() => createRunDirectory(worktree, RUN)).toThrow();
  });

  it("works through a worktree path that is itself a link, and writes inside the real worktree", () => {
    const real = temporary();
    const alias = join(temporary(), "alias");
    symlinkSync(real, alias);
    const directory = createRunDirectory(alias, RUN);
    expect(readdirSync(join(real, BUILD_DIRECTORY, RUN_ROOT_DIRECTORY))).toEqual([RUN]);
    expect(directory.startsWith(join(realpathSync(real), BUILD_DIRECTORY))).toBe(true);
  });

  it("refuses a run id that could leave the root", () => {
    const worktree = temporary();
    for (const bad of ["../x", "a/b", "short", "", "x".repeat(80), ".hidden-run-id"]) {
      expect(isRunId(bad)).toBe(false);
      expect(() => createRunDirectory(worktree, bad)).toThrow();
    }
  });

  it("creates a file exclusively and refuses to overwrite or follow a link", () => {
    const base = temporary();
    const target = join(base, "target.txt");
    writeFileSync(target, "keep");
    writeExclusive(join(base, "new.txt"), "one");
    expect(() => writeExclusive(join(base, "new.txt"), "two")).toThrow();
    expect(readFileSync(join(base, "new.txt"), "utf8")).toBe("one");
    symlinkSync(target, join(base, "link.txt"));
    expect(() => writeExclusive(join(base, "link.txt"), "x")).toThrow();
    expect(readFileSync(target, "utf8")).toBe("keep");
  });

  it("writes a new file with the next free name and never replaces an old one", () => {
    const base = temporary();
    const first = writeNewFile(base, "report-reanalyzed", "one");
    const second = writeNewFile(base, "report-reanalyzed", "two");
    expect(first.endsWith("report-reanalyzed.json")).toBe(true);
    expect(second.endsWith("report-reanalyzed-1.json")).toBe(true);
    expect(readFileSync(first, "utf8")).toBe("one");
    expect(readFileSync(second, "utf8")).toBe("two");
  });
});

describe("a link anywhere between the worktree and the run folder is refused, and nothing is written", () => {
  it("refuses a linked .openbot-build", () => {
    const worktree = temporary();
    const elsewhere = temporary();
    symlinkSync(elsewhere, join(worktree, BUILD_DIRECTORY));
    expect(() => createRunDirectory(worktree, RUN)).toThrow("link or not a folder");
    expect(() => runRoot(worktree, true)).toThrow();
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it("refuses a linked e6-no-upstream", () => {
    const worktree = temporary();
    const elsewhere = temporary();
    mkdirSync(join(worktree, BUILD_DIRECTORY));
    symlinkSync(elsewhere, join(worktree, BUILD_DIRECTORY, RUN_ROOT_DIRECTORY));
    expect(() => createRunDirectory(worktree, RUN)).toThrow("link or not a folder");
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it("refuses a linked run folder on creation and on reanalysis", () => {
    const worktree = temporary();
    const elsewhere = temporary();
    writeFileSync(join(elsewhere, REPORT_FILE), "{}");
    writeFileSync(join(elsewhere, REQUEST_LOG_FILE), "");
    const root = runRoot(worktree, true);
    symlinkSync(elsewhere, join(root, RUN));
    expect(() => createRunDirectory(worktree, RUN)).toThrow();
    expect(() => resolveRunInput(worktree, join(root, RUN, REPORT_FILE))).toThrow("link or not a folder");
    expect(readdirSync(elsewhere).sort()).toEqual([REPORT_FILE, REQUEST_LOG_FILE]);
  });

  it("refuses reanalysis when .openbot-build or e6-no-upstream is a link, before it reads anything", () => {
    const worktree = temporary();
    const elsewhere = temporary();
    mkdirSync(join(elsewhere, RUN_ROOT_DIRECTORY, RUN), { recursive: true });
    writeFileSync(join(elsewhere, RUN_ROOT_DIRECTORY, RUN, REPORT_FILE), "{}");
    writeFileSync(join(elsewhere, RUN_ROOT_DIRECTORY, RUN, REQUEST_LOG_FILE), "");
    symlinkSync(elsewhere, join(worktree, BUILD_DIRECTORY));
    expect(() =>
      resolveRunInput(worktree, join(worktree, BUILD_DIRECTORY, RUN_ROOT_DIRECTORY, RUN, REPORT_FILE)),
    ).toThrow("link or not a folder");
    const other = temporary();
    mkdirSync(join(other, BUILD_DIRECTORY));
    symlinkSync(join(elsewhere, RUN_ROOT_DIRECTORY), join(other, BUILD_DIRECTORY, RUN_ROOT_DIRECTORY));
    expect(() => resolveRunInput(other, join(other, BUILD_DIRECTORY, RUN_ROOT_DIRECTORY, RUN, REPORT_FILE))).toThrow(
      "link or not a folder",
    );
  });

  it("refuses .openbot-build that is a file", () => {
    const worktree = temporary();
    writeFileSync(join(worktree, BUILD_DIRECTORY), "x");
    expect(() => createRunDirectory(worktree, RUN)).toThrow("link or not a folder");
  });
});

describe("resolveRunInput", () => {
  it("accepts a report inside a run directory and finds its log beside it", () => {
    const worktree = temporary();
    const directory = prepare(worktree);
    const found = resolveRunInput(worktree, join(directory, REPORT_FILE));
    expect(found.runDirectory).toBe(directory);
    expect(found.requestLogPath).toBe(join(directory, REQUEST_LOG_FILE));
  });

  it("accepts the reanalyzed reports it wrote itself", () => {
    const worktree = temporary();
    const directory = prepare(worktree);
    const written = writeNewFile(directory, "report-reanalyzed", "{}");
    expect(resolveRunInput(worktree, written).reportPath).toBe(written);
  });

  it("refuses a file outside the run directories", () => {
    const worktree = temporary();
    prepare(worktree);
    const outside = join(temporary(), "report.json");
    writeFileSync(outside, "{}");
    expect(() => resolveRunInput(worktree, outside)).toThrow();
    const root = runRoot(worktree, false);
    writeFileSync(join(root, "report.json"), "{}");
    expect(() => resolveRunInput(worktree, join(root, "report.json"))).toThrow();
  });

  it("refuses a file that is not named like a report, which includes a name without .json", () => {
    const worktree = temporary();
    const directory = prepare(worktree);
    writeFileSync(join(directory, "report"), "{}");
    writeFileSync(join(directory, "notes.json"), "{}");
    expect(() => resolveRunInput(worktree, join(directory, "report"))).toThrow();
    expect(() => resolveRunInput(worktree, join(directory, "notes.json"))).toThrow();
    expect(() => resolveRunInput(worktree, join(directory, REQUEST_LOG_FILE))).toThrow();
  });

  it("refuses a report that is a link, and a nested directory", () => {
    const worktree = temporary();
    const directory = prepare(worktree);
    const outside = join(temporary(), "secret.json");
    writeFileSync(outside, "{}");
    symlinkSync(outside, join(directory, "report-link.json"));
    expect(() => resolveRunInput(worktree, join(directory, "report-link.json"))).toThrow("not a regular file");
    mkdirSync(join(directory, "nested"));
    writeFileSync(join(directory, "nested", REPORT_FILE), "{}");
    expect(() => resolveRunInput(worktree, join(directory, "nested", REPORT_FILE))).toThrow();
  });

  it("refuses a run directory without a request log", () => {
    const worktree = temporary();
    const directory = createRunDirectory(worktree, RUN);
    writeExclusive(join(directory, REPORT_FILE), "{}");
    expect(() => resolveRunInput(worktree, join(directory, REPORT_FILE))).toThrow("has no requests.jsonl");
  });

  it("never lets a reanalysis overwrite its input, whatever the input is called", () => {
    const worktree = temporary();
    const directory = prepare(worktree);
    const input = join(directory, REPORT_FILE);
    const found = resolveRunInput(worktree, input);
    const written = writeNewFile(found.runDirectory, "report-reanalyzed", "{}");
    expect(written).not.toBe(found.reportPath);
    expect(readFileSync(input, "utf8")).toBe('{"a":1}\n');
  });
});
