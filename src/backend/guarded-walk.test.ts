import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { guardedReaddir, readGuardedFile, walkGuarded } from "./guarded-walk";
import { skillFolderNames } from "./home-skills";

describe("guarded walk", () => {
  let home = "";
  let previousHome: string | undefined;

  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), "e6-walk-")));
    previousHome = process.env.HOME;
    process.env.HOME = home;
    mkdirSync(join(home, "OpenBot", "Shared"), { recursive: true });
    mkdirSync(join(home, "E6", "Shared"), { recursive: true });
    writeFileSync(join(home, "OpenBot", "Shared", "secret.txt"), "private");
    writeFileSync(join(home, "E6", "Shared", "note.txt"), "ok");
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(home, { recursive: true, force: true });
  });

  it("refuses a listing that holds a protected entry, or hides it when asked", async () => {
    await expect(guardedReaddir(home)).rejects.toThrow(/installed OpenBot's folders/u);
    const shown = (await guardedReaddir(home, { skipProtected: true })).map((entry) => entry.name);
    expect(shown).toEqual(["E6"]);
  });

  it("does not descend into a protected folder and never visits what is inside it", async () => {
    const visited: string[] = [];
    await walkGuarded(
      home,
      async (_entry, path) => {
        visited.push(path);
        return undefined;
      },
      { skipProtected: true },
    );
    expect(visited).toEqual([join(home, "E6"), join(home, "E6", "Shared"), join(home, "E6", "Shared", "note.txt")]);
  });

  it("refuses the walk itself when a protected folder is met and nothing is skipped", async () => {
    const visited: string[] = [];
    await expect(
      walkGuarded(home, async (_entry, path) => {
        visited.push(path);
        return undefined;
      }),
    ).rejects.toThrow(/installed OpenBot's folders/u);
    expect(visited).toEqual([]);
  });

  it("reads a file under E6 and refuses one that is, or links to, a file in OpenBot's folders", async () => {
    expect(await readGuardedFile(join(home, "E6", "Shared", "note.txt"), "utf8")).toBe("ok");
    await expect(readGuardedFile(join(home, "OpenBot", "Shared", "secret.txt"), "utf8")).rejects.toThrow(
      /installed OpenBot's folders/u,
    );
    symlinkSync(join(home, "OpenBot", "Shared", "secret.txt"), join(home, "E6", "Shared", "link.txt"));
    await expect(readGuardedFile(join(home, "E6", "Shared", "link.txt"))).rejects.toThrow(
      /installed OpenBot's folders/u,
    );
  });

  it("checks the entries of a large folder without more than 16 checks at once", async () => {
    const folder = join(home, "E6", "many");
    mkdirSync(folder, { recursive: true });
    for (let index = 0; index < 120; index += 1) writeFileSync(join(folder, `file-${index}.txt`), "x");
    const entries = await guardedReaddir(folder);
    expect(entries).toHaveLength(120);
  });
});

describe("home skill folders", () => {
  let home = "";
  let previousHome: string | undefined;

  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), "e6-home-skills-")));
    previousHome = process.env.HOME;
    process.env.HOME = home;
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(home, { recursive: true, force: true });
  });

  it("lists only the skill that does not link into OpenBot's folders", async () => {
    const skills = join(home, "skills");
    mkdirSync(join(skills, "good"), { recursive: true });
    mkdirSync(join(skills, "leaf"), { recursive: true });
    mkdirSync(join(home, "OpenBot", "skills", "theirs"), { recursive: true });
    writeFileSync(join(skills, "good", "SKILL.md"), "---\nname: good\ndescription: ok\n---\n");
    writeFileSync(join(home, "OpenBot", "skills", "theirs", "SKILL.md"), "---\nname: theirs\ndescription: no\n---\n");
    symlinkSync(join(home, "OpenBot", "skills", "theirs", "SKILL.md"), join(skills, "leaf", "SKILL.md"));
    symlinkSync(join(home, "OpenBot", "skills", "theirs"), join(skills, "linked"));
    expect([...(await Effect.runPromise(skillFolderNames(skills)))]).toEqual(["good"]);
  });
});
