import { spawnSync } from "node:child_process";
import { createOpenBotLogger } from "@openbot/logging";

const logger = createOpenBotLogger("install-git-hooks");

const repositoryRoot = runGit(["rev-parse", "--show-toplevel"]);
if (repositoryRoot === undefined) {
  logger.info("Skipping Git hook setup because this directory is not a Git repository.");
  process.exit(0);
}

const perWorktree = runGit(["config", "--type=bool", "--get", "extensions.worktreeConfig"], repositoryRoot) === "true";
const gitDirectory = runGit(["rev-parse", "--path-format=absolute", "--git-dir"], repositoryRoot);
const commonDirectory = runGit(["rev-parse", "--path-format=absolute", "--git-common-dir"], repositoryRoot);
const linkedWorktree = gitDirectory !== undefined && commonDirectory !== undefined && gitDirectory !== commonDirectory;

if (linkedWorktree && !perWorktree) {
  logger.error(
    "This is a linked worktree and extensions.worktreeConfig is off, so core.hooksPath would be written to the config that every worktree shares. Run `git config extensions.worktreeConfig true` once, then install again.",
  );
  process.exit(1);
}

const result = spawnSync("git", ["config", ...(perWorktree ? ["--worktree"] : []), "core.hooksPath", ".githooks"], {
  cwd: repositoryRoot,
  stdio: "inherit",
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

logger.info("Git hooks enabled from .githooks.");

function runGit(args: string[], cwd?: string): string | undefined {
  const result = spawnSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    ...(cwd === undefined ? {} : { cwd }),
  });
  if (result.status !== 0) return undefined;
  return result.stdout?.trim() || undefined;
}
