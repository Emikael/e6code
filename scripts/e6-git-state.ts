import { execFileSync } from "node:child_process";

export interface GitState {
  /** The HEAD commit, or "unknown" when git could not say. */
  commit: string;
  /** No tracked file differs from the commit. Untracked files are not part of a commit, so they do not count. */
  clean: boolean;
  trackedChanges: number;
  /** The untracked paths git would list, at most ten, for a reader to see what else was in the tree. */
  untracked: string[];
}

export const UNKNOWN_GIT_STATE: GitState = { commit: "unknown", clean: false, trackedChanges: 0, untracked: [] };

export const GIT_COMMIT = /^[0-9a-f]{40}$/u;
export const GIT_UNTRACKED_LIMIT = 10;

export type Git = (args: string[]) => string;

const realGit =
  (root: string): Git =>
  (args) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 15_000, maxBuffer: 16 * 1024 * 1024 });

/**
 * The commit that a worktree is at and whether its tracked files match it. When git cannot tell, the state is unknown
 * and not clean, so a proof that needs a clean head never rests on a guess.
 */
export function readGitState(root: string, git: Git = realGit(root)): GitState {
  try {
    const commit = git(["rev-parse", "HEAD"]).trim();
    if (!GIT_COMMIT.test(commit)) return UNKNOWN_GIT_STATE;
    const changes = git(["status", "--porcelain=v1", "--untracked-files=no"])
      .split("\n")
      .filter((line) => line.trim() !== "");
    const untracked = git(["ls-files", "--others", "--exclude-standard", "--directory"])
      .split("\n")
      .filter((line) => line.trim() !== "")
      .slice(0, GIT_UNTRACKED_LIMIT);
    return { commit, clean: changes.length === 0, trackedChanges: changes.length, untracked };
  } catch {
    return UNKNOWN_GIT_STATE;
  }
}

/** Two readings that prove one head: the same known commit, and no tracked change at either end. */
export function sameCommitAndClean(start: GitState, end: GitState): boolean {
  return GIT_COMMIT.test(start.commit) && start.commit === end.commit && start.clean && end.clean;
}
