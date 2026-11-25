// @vitest-environment node

import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  listManagedSkillsForChat,
  type ManagedSkillRemovalHooks,
  ManagedSkillService,
  OWNERSHIP_MARKER,
} from "./managed-skill-service";

const SLUG = "openbot-site-hosting";
const SKILL = `---\nname: ${SLUG}\ndescription: Host a site.\n---\n\nUse the site tools.\n`;
const OWNED = `${JSON.stringify({ managedBy: "openbot", slug: SLUG, version: 1 })}\n`;
const FOLDERS = [".agents/skills", ".claude/skills"] as const;

let root: string;
let workspace: string;
let source: string;
let failures: string[];

const agent = (workspacePath: string) => Object.create({ id: "agent-1", provider: "claude", workspacePath });
const run = (effect: Effect.Effect<unknown>) => Effect.runPromise(effect);
const dirOf = (folder: string, base = workspace) => join(base, folder, SLUG);
const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

async function place(folder: string, files: Record<string, string>, base = workspace): Promise<void> {
  await mkdir(dirOf(folder, base), { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(join(dirOf(folder, base), name), text);
}

function service(hidden: boolean, hooks: ManagedSkillRemovalHooks = {}): ManagedSkillService {
  return new ManagedSkillService(
    source,
    () => undefined,
    (target, error) => failures.push(`${target}: ${error instanceof Error ? error.message : String(error)}`),
    SLUG,
    hidden,
    hooks,
  );
}

/** Names left in a skills folder that are not the skill itself: a leftover quarantine folder shows here. */
async function leftovers(folder: string): Promise<string[]> {
  return (await readdir(join(workspace, folder)).catch(() => [])).filter((name) => name !== SLUG);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "e6-managed-skill-"));
  workspace = join(root, "workspace");
  await mkdir(workspace, { recursive: true });
  source = join(root, "SKILL.md");
  await writeFile(source, SKILL);
  failures = [];
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the site-hosting managed skill while hosted sites are hidden", () => {
  it("writes nothing into a workspace that has no copy yet", async () => {
    await run(service(true).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) expect(await exists(dirOf(folder))).toBe(false);
    expect(await exists(join(workspace, ".openbot"))).toBe(false);
  });

  it("removes a copy that is byte-identical to the bundled skill, leaves nothing behind, and lists it no more", async () => {
    for (const folder of FOLDERS) await place(folder, { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    expect((await Effect.runPromise(listManagedSkillsForChat(agent(workspace)))).map((skill) => skill.slug)).toEqual([
      SLUG,
    ]);
    await run(service(true).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) {
      expect(await exists(dirOf(folder)), folder).toBe(false);
      expect(await leftovers(folder), folder).toEqual([]);
    }
    expect(await exists(join(workspace, ".openbot"))).toBe(false);
    expect(await Effect.runPromise(listManagedSkillsForChat(agent(workspace)))).toEqual([]);
    expect(failures).toEqual([]);
  });

  it("brings the bundled bytes back when the entry is flipped (the normal sync regenerates them), and lists it again", async () => {
    for (const folder of FOLDERS) await place(folder, { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    await run(service(true).syncAll([agent(workspace)]));
    await run(service(false).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) {
      expect(await readFile(join(dirOf(folder), "SKILL.md"), "utf8"), folder).toBe(SKILL);
      expect(await readFile(join(dirOf(folder), OWNERSHIP_MARKER), "utf8"), folder).toBe(OWNED);
    }
    expect((await Effect.runPromise(listManagedSkillsForChat(agent(workspace)))).map((skill) => skill.slug)).toEqual([
      SLUG,
    ]);
  });

  it("never even starts to move a copy that is not identical to the bundled skill", async () => {
    const checked: string[] = [];
    const hooks: ManagedSkillRemovalHooks = { afterCheck: (directory) => void checked.push(directory) };
    await place(".agents/skills", { "SKILL.md": `${SKILL}\nMy own change.\n`, [OWNERSHIP_MARKER]: OWNED });
    await place(".claude/skills", { "SKILL.md": SKILL });
    await run(service(true, hooks).syncAll([agent(workspace)]));
    expect(checked).toEqual([]);
    for (const folder of FOLDERS) expect(await leftovers(folder), folder).toEqual([]);
  });

  it("keeps an edited copy, an unmarked copy, a copy with an extra file or an extra symlink, and edits are not lost", async () => {
    await place(".agents/skills", { "SKILL.md": `${SKILL}\nMy own change.\n`, [OWNERSHIP_MARKER]: OWNED });
    await place(".claude/skills", { "SKILL.md": SKILL });
    await run(service(true).syncAll([agent(workspace)]));
    expect(await readFile(join(dirOf(".agents/skills"), "SKILL.md"), "utf8")).toBe(`${SKILL}\nMy own change.\n`);
    expect(await readFile(join(dirOf(".claude/skills"), "SKILL.md"), "utf8")).toBe(SKILL);
    await rm(dirOf(".agents/skills"), { recursive: true });
    await place(".agents/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED, "notes.md": "mine" });
    await run(service(true).syncAll([agent(workspace)]));
    expect(await readFile(join(dirOf(".agents/skills"), "notes.md"), "utf8")).toBe("mine");
    await rm(dirOf(".agents/skills"), { recursive: true });
    await place(".agents/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    await symlink(root, join(dirOf(".agents/skills"), "link"));
    await run(service(true).syncAll([agent(workspace)]));
    expect((await lstat(join(dirOf(".agents/skills"), "link"))).isSymbolicLink()).toBe(true);
  });

  it("does not follow or remove a symlinked skill directory, SKILL.md or marker", async () => {
    const elsewhere = join(root, "elsewhere");
    await mkdir(elsewhere);
    await writeFile(join(elsewhere, "SKILL.md"), SKILL);
    await writeFile(join(elsewhere, OWNERSHIP_MARKER), OWNED);
    await mkdir(join(workspace, ".agents/skills"), { recursive: true });
    await symlink(elsewhere, dirOf(".agents/skills"));
    await mkdir(dirOf(".claude/skills"), { recursive: true });
    await symlink(join(elsewhere, "SKILL.md"), join(dirOf(".claude/skills"), "SKILL.md"));
    await writeFile(join(dirOf(".claude/skills"), OWNERSHIP_MARKER), OWNED);
    await run(service(true).syncAll([agent(workspace)]));
    expect((await lstat(dirOf(".agents/skills"))).isSymbolicLink()).toBe(true);
    expect(await readFile(join(elsewhere, "SKILL.md"), "utf8")).toBe(SKILL);
    expect(await readFile(join(elsewhere, OWNERSHIP_MARKER), "utf8")).toBe(OWNED);
    expect((await lstat(join(dirOf(".claude/skills"), "SKILL.md"))).isSymbolicLink()).toBe(true);
  });

  it("does not follow a symlinked parent (.agents, skills) to a matching copy outside the workspace", async () => {
    const outside = join(root, "outside");
    await place(".agents/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED }, outside);
    await place(".claude/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED }, outside);
    await symlink(join(outside, ".agents"), join(workspace, ".agents"));
    await mkdir(join(workspace, ".claude"), { recursive: true });
    await symlink(join(outside, ".claude/skills"), join(workspace, ".claude/skills"));
    await run(service(true).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) {
      expect(await readFile(join(dirOf(folder, outside), "SKILL.md"), "utf8"), folder).toBe(SKILL);
      expect(await readFile(join(dirOf(folder, outside), OWNERSHIP_MARKER), "utf8"), folder).toBe(OWNED);
    }
    expect((await lstat(join(workspace, ".agents"))).isSymbolicLink()).toBe(true);
    expect((await lstat(join(workspace, ".claude/skills"))).isSymbolicLink()).toBe(true);
  });

  it("keeps an edit that is made between the check and the rename (the copy is given back as it is)", async () => {
    for (const folder of FOLDERS) await place(folder, { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    const hooks: ManagedSkillRemovalHooks = {
      afterCheck: async (directory) => {
        await writeFile(join(directory, "SKILL.md"), `${SKILL}\nEdited in the gap.\n`);
      },
    };
    await run(service(true, hooks).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) {
      expect(await readFile(join(dirOf(folder), "SKILL.md"), "utf8"), folder).toBe(`${SKILL}\nEdited in the gap.\n`);
      expect(await leftovers(folder), folder).toEqual([]);
    }
  });

  it("never replaces a folder that appears at the original name in the gap: the quarantined copy stays and is reported", async () => {
    for (const folder of FOLDERS) await place(folder, { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    const hooks: ManagedSkillRemovalHooks = {
      afterCheck: async (directory) => {
        await writeFile(join(directory, "SKILL.md"), `${SKILL}\nEdited in the gap.\n`);
      },
      afterRename: async (original) => {
        await mkdir(original);
        await writeFile(join(original, "SKILL.md"), "A new folder of the user's.");
      },
    };
    await run(service(true, hooks).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) {
      expect(await readFile(join(dirOf(folder), "SKILL.md"), "utf8"), folder).toBe("A new folder of the user's.");
      const left = await leftovers(folder);
      expect(left, folder).toHaveLength(1);
      expect(await readFile(join(workspace, folder, left[0] ?? "", "SKILL.md"), "utf8")).toBe(
        `${SKILL}\nEdited in the gap.\n`,
      );
    }
    expect(failures).toHaveLength(2);
    expect(failures[0]).toMatch(/quarantine/u);
  });

  it("does not replace even an empty folder that appears at the original name in the gap", async () => {
    for (const folder of FOLDERS) await place(folder, { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    const hooks: ManagedSkillRemovalHooks = {
      afterCheck: async (directory) => {
        await writeFile(join(directory, "SKILL.md"), `${SKILL}\nEdited in the gap.\n`);
      },
      afterRename: async (original) => {
        await mkdir(original);
      },
    };
    await run(service(true, hooks).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) {
      expect(await readdir(dirOf(folder)), folder).toEqual([]);
      const left = await leftovers(folder);
      expect(left, folder).toHaveLength(1);
      expect(await readFile(join(workspace, folder, left[0] ?? "", "SKILL.md"), "utf8")).toBe(
        `${SKILL}\nEdited in the gap.\n`,
      );
    }
  });

  it("keeps the other managed skills of the same service class untouched (they are other slugs)", async () => {
    const other = join(workspace, ".agents/skills", "openbot-data");
    await mkdir(other, { recursive: true });
    await writeFile(join(other, "SKILL.md"), "other");
    await run(service(true).syncAll([agent(workspace)]));
    expect(await readFile(join(other, "SKILL.md"), "utf8")).toBe("other");
  });
});
