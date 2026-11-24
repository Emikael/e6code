import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRunDirectory,
  isRunId,
  REPORT_FILE,
  REQUEST_LOG_FILE,
  resolveRunInput,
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

function prepare(root: string, runId = RUN): string {
  const directory = createRunDirectory(root, runId);
  writeExclusive(join(directory, REQUEST_LOG_FILE), "");
  writeExclusive(join(directory, REPORT_FILE), '{"a":1}\n');
  return directory;
}

describe("run directory and exclusive files", () => {
  it("creates a run directory once and never reuses one", () => {
    const root = join(temporary(), "out");
    const directory = createRunDirectory(root, RUN);
    expect(directory.endsWith(RUN)).toBe(true);
    expect(() => createRunDirectory(root, RUN)).toThrow();
  });

  it("refuses a run id that could leave the root", () => {
    const root = temporary();
    for (const bad of ["../x", "a/b", "short", "", "x".repeat(80), ".hidden-run-id"]) {
      expect(isRunId(bad)).toBe(false);
      expect(() => createRunDirectory(root, bad)).toThrow();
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

describe("resolveRunInput", () => {
  it("accepts a report inside a run directory and finds its log beside it", () => {
    const root = temporary();
    const directory = prepare(root);
    const found = resolveRunInput(root, join(directory, REPORT_FILE));
    expect(found.runDirectory).toBe(directory);
    expect(found.requestLogPath).toBe(join(directory, REQUEST_LOG_FILE));
  });

  it("accepts the reanalyzed reports it wrote itself", () => {
    const root = temporary();
    const directory = prepare(root);
    const written = writeNewFile(directory, "report-reanalyzed", "{}");
    expect(resolveRunInput(root, written).reportPath).toBe(written);
  });

  it("refuses a file outside the run directories", () => {
    const root = temporary();
    prepare(root);
    const outside = join(temporary(), "report.json");
    writeFileSync(outside, "{}");
    expect(() => resolveRunInput(root, outside)).toThrow("not a report inside a run directory");
    writeFileSync(join(root, "report.json"), "{}");
    expect(() => resolveRunInput(root, join(root, "report.json"))).toThrow();
  });

  it("refuses a file that is not named like a report, which includes a name without .json", () => {
    const root = temporary();
    const directory = prepare(root);
    writeFileSync(join(directory, "report"), "{}");
    writeFileSync(join(directory, "notes.json"), "{}");
    expect(() => resolveRunInput(root, join(directory, "report"))).toThrow();
    expect(() => resolveRunInput(root, join(directory, "notes.json"))).toThrow();
    expect(() => resolveRunInput(root, join(directory, REQUEST_LOG_FILE))).toThrow();
  });

  it("refuses a link that points outside the root, and a nested directory", () => {
    const root = temporary();
    const directory = prepare(root);
    const outside = join(temporary(), "secret.json");
    writeFileSync(outside, "{}");
    symlinkSync(outside, join(directory, "report-link.json"));
    expect(() => resolveRunInput(root, join(directory, "report-link.json"))).toThrow("not a regular file");
    mkdirSync(join(directory, "nested"));
    writeFileSync(join(directory, "nested", REPORT_FILE), "{}");
    expect(() => resolveRunInput(root, join(directory, "nested", REPORT_FILE))).toThrow();
  });

  it("refuses a run directory that is a link to somewhere else", () => {
    const root = temporary();
    const elsewhere = temporary();
    writeFileSync(join(elsewhere, REPORT_FILE), "{}");
    writeFileSync(join(elsewhere, REQUEST_LOG_FILE), "");
    symlinkSync(elsewhere, join(root, RUN));
    expect(() => resolveRunInput(root, join(root, RUN, REPORT_FILE))).toThrow();
  });

  it("refuses a run directory without a request log", () => {
    const root = temporary();
    const directory = createRunDirectory(root, RUN);
    writeExclusive(join(directory, REPORT_FILE), "{}");
    expect(() => resolveRunInput(root, join(directory, REPORT_FILE))).toThrow("has no requests.jsonl");
  });

  it("never lets a reanalysis overwrite its input, whatever the input is called", () => {
    const root = temporary();
    const directory = prepare(root);
    const input = join(directory, REPORT_FILE);
    const found = resolveRunInput(root, input);
    const written = writeNewFile(found.runDirectory, "report-reanalyzed", "{}");
    expect(written).not.toBe(found.reportPath);
    expect(readFileSync(input, "utf8")).toBe('{"a":1}\n');
  });
});
