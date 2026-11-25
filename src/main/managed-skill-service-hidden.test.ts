// @vitest-environment node

import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listManagedSkillsForChat, ManagedSkillService, OWNERSHIP_MARKER } from "./managed-skill-service";

const SLUG = "openbot-site-hosting";
const SKILL = `---\nname: ${SLUG}\ndescription: Host a site.\n---\n\nUse the site tools.\n`;
const OWNED = `${JSON.stringify({ managedBy: "openbot", slug: SLUG, version: 1 })}\n`;
const FOLDERS = [".agents/skills", ".claude/skills"] as const;

let root: string;
let workspace: string;
let source: string;

const agent = (workspacePath: string) => Object.create({ id: "agent-1", provider: "claude", workspacePath });
const run = (effect: Effect.Effect<unknown>) => Effect.runPromise(effect);
const dirOf = (folder: string) => join(workspace, folder, SLUG);
const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

async function place(folder: string, files: Record<string, string>): Promise<void> {
  await mkdir(dirOf(folder), { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(join(dirOf(folder), name), text);
}

function service(hidden: boolean): ManagedSkillService {
  return new ManagedSkillService(source, undefined, undefined, SLUG, hidden);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "e6-managed-skill-"));
  workspace = join(root, "workspace");
  await mkdir(workspace, { recursive: true });
  source = join(root, "SKILL.md");
  await writeFile(source, SKILL);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the site-hosting managed skill while hosted sites are hidden", () => {
  it("writes nothing into a workspace that has no copy yet", async () => {
    await run(service(true).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) expect(await exists(dirOf(folder))).toBe(false);
  });

  it("moves an app-owned, unedited copy out of provider discovery, keeping its bytes, and lists it no more", async () => {
    for (const folder of FOLDERS) await place(folder, { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    expect((await Effect.runPromise(listManagedSkillsForChat(agent(workspace)))).map((skill) => skill.slug)).toEqual([
      SLUG,
    ]);
    await run(service(true).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) expect(await exists(dirOf(folder)), folder).toBe(false);
    expect(await Effect.runPromise(listManagedSkillsForChat(agent(workspace)))).toEqual([]);
    const parked = join(workspace, ".openbot", "parked-skills");
    const copies = await readdir(parked);
    expect(copies.sort()).toEqual([".agents__skills", ".claude__skills"]);
    expect(await readFile(join(parked, ".agents__skills", SLUG, "SKILL.md"), "utf8")).toBe(SKILL);
    expect(await readFile(join(parked, ".agents__skills", SLUG, OWNERSHIP_MARKER), "utf8")).toBe(OWNED);
  });

  it("brings the very same files back when the entry is flipped, and lists the skill again", async () => {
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
    for (const parkedFolder of [".agents__skills", ".claude__skills"]) {
      expect(await readdir(join(workspace, ".openbot", "parked-skills", parkedFolder)), parkedFolder).toEqual([]);
    }
  });

  it("does not touch a user-edited copy, an unowned copy, or a copy with an extra file", async () => {
    await place(".agents/skills", { "SKILL.md": `${SKILL}\nMy own change.\n`, [OWNERSHIP_MARKER]: OWNED });
    await place(".claude/skills", { "SKILL.md": SKILL });
    await run(service(true).syncAll([agent(workspace)]));
    expect(await readFile(join(dirOf(".agents/skills"), "SKILL.md"), "utf8")).toBe(`${SKILL}\nMy own change.\n`);
    expect(await readFile(join(dirOf(".claude/skills"), "SKILL.md"), "utf8")).toBe(SKILL);
    expect(await exists(join(dirOf(".claude/skills"), OWNERSHIP_MARKER))).toBe(false);
    await rm(dirOf(".agents/skills"), { recursive: true });
    await place(".agents/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED, "notes.md": "mine" });
    await run(service(true).syncAll([agent(workspace)]));
    expect(await readFile(join(dirOf(".agents/skills"), "notes.md"), "utf8")).toBe("mine");
  });

  it("does not follow or remove a symlinked directory, SKILL.md or marker", async () => {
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
    expect(await exists(join(workspace, ".openbot", "parked-skills"))).toBe(false);
  });

  it("keeps the other managed skills of the same service class untouched (they are other slugs)", async () => {
    const other = join(workspace, ".agents/skills", "openbot-data");
    await mkdir(other, { recursive: true });
    await writeFile(join(other, "SKILL.md"), "other");
    await run(service(true).syncAll([agent(workspace)]));
    expect(await readFile(join(other, "SKILL.md"), "utf8")).toBe("other");
  });
});
