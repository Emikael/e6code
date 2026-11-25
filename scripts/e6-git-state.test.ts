import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type GitState, readGitState, sameCommitAndClean } from "./e6-git-state";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const GIT_ENVIRONMENT = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };

function git(directory: string, ...args: string[]): string {
  return execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", env: GIT_ENVIRONMENT });
}

function repository(): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "e6-git-state-")));
  directories.push(directory);
  git(directory, "init", "-q");
  git(directory, "config", "user.email", "test@example.test");
  git(directory, "config", "user.name", "Test");
  git(directory, "config", "commit.gpgsign", "false");
  writeFileSync(join(directory, "tracked.txt"), "one\n");
  git(directory, "add", "tracked.txt");
  git(directory, "commit", "-q", "-m", "first", "--no-verify");
  return directory;
}

const state = (change: Partial<GitState> = {}): GitState => ({
  commit: "a".repeat(40),
  clean: true,
  trackedChanges: 0,
  untracked: [],
  ...change,
});

describe("the git state of a worktree", () => {
  it("is the HEAD commit and a clean tree for a committed repository", () => {
    const directory = repository();
    const result = readGitState(directory);
    expect(result.commit).toBe(git(directory, "rev-parse", "HEAD").trim());
    expect(result).toMatchObject({ clean: true, trackedChanges: 0, untracked: [] });
  });

  it("is not clean when a tracked file is modified, staged or deleted", () => {
    const directory = repository();
    writeFileSync(join(directory, "tracked.txt"), "two\n");
    expect(readGitState(directory)).toMatchObject({ clean: false, trackedChanges: 1 });
    git(directory, "add", "tracked.txt");
    expect(readGitState(directory)).toMatchObject({ clean: false, trackedChanges: 1 });
    git(directory, "checkout", "-q", "HEAD", "--", "tracked.txt");
    rmSync(join(directory, "tracked.txt"));
    expect(readGitState(directory)).toMatchObject({ clean: false, trackedChanges: 1 });
  });

  it("lists untracked files without making the tree dirty, since an untracked file is not in the commit", () => {
    const directory = repository();
    mkdirSync(join(directory, ".serena"));
    writeFileSync(join(directory, ".serena", "cache"), "x");
    writeFileSync(join(directory, "notes.txt"), "x");
    const result = readGitState(directory);
    expect(result.clean).toBe(true);
    expect(result.untracked).toEqual([".serena/", "notes.txt"]);
  });

  it("limits the list of untracked files", () => {
    const directory = repository();
    for (let index = 0; index < 30; index += 1)
      writeFileSync(join(directory, `u${String(index).padStart(2, "0")}.txt`), "x");
    expect(readGitState(directory).untracked.length).toBeLessThanOrEqual(10);
  });

  it("is unknown and not clean when git cannot tell, as in a folder that is no repository", () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), "e6-no-git-")));
    directories.push(directory);
    expect(readGitState(directory)).toEqual({ commit: "unknown", clean: false, trackedChanges: 0, untracked: [] });
  });

  it("is unknown when git cannot be run at all", () => {
    const result = readGitState("/nonexistent-directory-for-git-state", () => {
      throw new Error("spawn git ENOENT");
    });
    expect(result).toMatchObject({ commit: "unknown", clean: false });
  });
});

describe("two states that prove one head", () => {
  it("are the same known commit, with a clean tree at both ends", () => {
    expect(sameCommitAndClean(state(), state())).toBe(true);
  });

  it("are not when the commit changed, the tree was dirty at either end, or the commit is unknown", () => {
    expect(sameCommitAndClean(state(), state({ commit: "b".repeat(40) }))).toBe(false);
    expect(sameCommitAndClean(state({ clean: false }), state())).toBe(false);
    expect(sameCommitAndClean(state(), state({ clean: false }))).toBe(false);
    expect(sameCommitAndClean(state({ commit: "unknown" }), state({ commit: "unknown" }))).toBe(false);
  });
});
