import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(import.meta.dirname, "install-git-hooks.ts");

function git(cwd: string, ...args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout.trim() };
}

function install(cwd: string): { status: number | null; output: string } {
  const result = spawnSync("bun", [SCRIPT], { cwd, encoding: "utf8" });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe("install-git-hooks", () => {
  let root = "";
  let main = "";
  let linked = "";

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "e6-hooks-")));
    main = join(root, "main");
    linked = join(root, "linked");
    mkdirSync(main);
    git(main, "init", "-q", "-b", "main");
    git(main, "config", "user.email", "test@example.com");
    git(main, "config", "user.name", "Test");
    writeFileSync(join(main, "file.txt"), "x");
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "first");
    git(main, "worktree", "add", "-q", linked, "-b", "side");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("reads yes and on as true and writes the hooks path for the worktree only", () => {
    git(main, "config", "extensions.worktreeConfig", "yes");
    const outcome = install(linked);
    expect(outcome.status).toBe(0);
    expect(git(linked, "config", "--worktree", "--get", "core.hooksPath").stdout).toBe(".githooks");
    expect(git(main, "config", "--local", "--get", "core.hooksPath").status).not.toBe(0);
  });

  it("refuses to write the shared config from a linked worktree", () => {
    const outcome = install(linked);
    expect(outcome.status).not.toBe(0);
    expect(outcome.output).toContain("extensions.worktreeConfig");
    expect(git(main, "config", "--local", "--get", "core.hooksPath").status).not.toBe(0);
  });

  it("writes the shared config in an ordinary checkout", () => {
    const outcome = install(main);
    expect(outcome.status).toBe(0);
    expect(git(main, "config", "--local", "--get", "core.hooksPath").stdout).toBe(".githooks");
  });
});
