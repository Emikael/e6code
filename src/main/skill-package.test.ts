import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Cause, Effect, Exit } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { archiveDirectory } from "./skill-package";

describe("skill folder archive", () => {
  let home = "";
  let previousHome: string | undefined;

  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), "e6-skill-")));
    previousHome = process.env.HOME;
    process.env.HOME = home;
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(home, { recursive: true, force: true });
  });

  const failure = (exit: Exit.Exit<unknown, unknown>) => (Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "");

  it("refuses a chosen parent folder that holds OpenBot's folder, before it reads a file inside", async () => {
    writeFileSync(join(home, "SKILL.md"), "---\nname: probe\ndescription: probe\n---\n");
    mkdirSync(join(home, "OpenBot", "Shared"), { recursive: true });
    writeFileSync(join(home, "OpenBot", "Shared", "secret.txt"), "private");
    const exit = await Effect.runPromiseExit(archiveDirectory(home));
    expect(failure(exit)).toMatch(/installed OpenBot's folders/u);
  });

  it("archives a normal skill folder", async () => {
    const folder = join(home, "E6", "skill");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "SKILL.md"), "---\nname: probe\ndescription: probe\n---\n");
    const bytes = await Effect.runPromise(archiveDirectory(folder));
    expect(bytes.byteLength).toBeGreaterThan(0);
  });
});
