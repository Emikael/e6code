// @vitest-environment node

import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listManagedSkillsForChat, ManagedSkillService, OWNERSHIP_MARKER } from "./managed-skill-service";

/** The file-system calls that remove or move something. HIDE-1 code must never make one on a workspace path. */
const destructive = vi.hoisted(() => {
  const calls: string[] = [];
  return { calls };
});
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  const watch =
    <Args extends unknown[], Result>(name: string, fn: (...args: Args) => Promise<Result>) =>
    (...args: Args) => {
      destructive.calls.push(`${name} ${String(args[0])}`);
      return fn(...args);
    };
  return {
    ...real,
    rm: watch("rm", real.rm),
    unlink: watch("unlink", real.unlink),
    rmdir: watch("rmdir", real.rmdir),
    rename: watch("rename", real.rename),
  };
});

const SLUG = "openbot-site-hosting";
const SKILL = `---\nname: ${SLUG}\ndescription: Host a site.\n---\n\nUse the site tools.\n`;
const OWNED = `${JSON.stringify({ managedBy: "openbot", slug: SLUG, version: 1 })}\n`;
const FOLDERS = [".agents/skills", ".claude/skills"] as const;

let root: string;
let workspace: string;
let source: string;
let kept: string[];

const agent = (workspacePath: string) => Object.create({ id: "agent-1", provider: "claude", workspacePath });
const run = (effect: Effect.Effect<unknown>) => Effect.runPromise(effect);
const dirOf = (folder: string, base = workspace) => join(base, folder, SLUG);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

async function place(folder: string, files: Record<string, string>, base = workspace): Promise<void> {
  await mkdir(dirOf(folder, base), { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(join(dirOf(folder, base), name), text);
}

/** A hash of every file and link under a folder, so "unchanged" means the bytes and the shape. */
async function fingerprint(folder: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(path: string, label: string): Promise<void> {
    const stats = await lstat(path);
    if (stats.isSymbolicLink()) out.push(`${label} -> link`);
    else if (stats.isDirectory())
      for (const name of (await readdir(path)).sort()) await walk(join(path, name), `${label}/${name}`);
    else out.push(`${label} ${hash(await readFile(path, "utf8"))}`);
  }
  await walk(folder, ".");
  return out;
}

function service(hidden: boolean): ManagedSkillService {
  return new ManagedSkillService(source, undefined, undefined, SLUG, hidden, (target) => kept.push(target));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "e6-managed-skill-"));
  workspace = join(root, "workspace");
  await mkdir(workspace, { recursive: true });
  source = join(root, "SKILL.md");
  await writeFile(source, SKILL);
  kept = [];
  destructive.calls.length = 0;
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the site-hosting managed skill while hosted sites are hidden", () => {
  it("writes nothing into a fresh workspace", async () => {
    await run(service(true).syncAll([agent(workspace)]));
    await run(service(true).syncAgent(agent(workspace)));
    expect(await readdir(workspace)).toEqual([]);
    expect(kept).toEqual([]);
  });

  it("writes the bundled bytes and the marker once the entry is flipped", async () => {
    await run(service(false).syncAll([agent(workspace)]));
    for (const folder of FOLDERS) {
      expect(await readFile(join(dirOf(folder), "SKILL.md"), "utf8"), folder).toBe(SKILL);
      expect(await readFile(join(dirOf(folder), OWNERSHIP_MARKER), "utf8"), folder).toBe(OWNED);
    }
  });

  it("leaves a copy that is already there exactly as it is: identical, edited or symlinked (hash before and after, not followed)", async () => {
    const elsewhere = join(root, "elsewhere");
    await mkdir(elsewhere);
    await writeFile(join(elsewhere, "SKILL.md"), SKILL);
    await writeFile(join(elsewhere, OWNERSHIP_MARKER), OWNED);
    await place(".agents/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    await place(".claude/skills", { "SKILL.md": `${SKILL}\nMy own change.\n`, [OWNERSHIP_MARKER]: OWNED });
    const linked = join(workspace, "linked");
    await mkdir(join(linked, ".agents/skills"), { recursive: true });
    await symlink(elsewhere, dirOf(".agents/skills", linked));
    await mkdir(join(linked, ".claude/skills", SLUG), { recursive: true });
    await symlink(join(elsewhere, "SKILL.md"), join(dirOf(".claude/skills", linked), "SKILL.md"));
    const before = [await fingerprint(workspace), await fingerprint(elsewhere)];
    await run(service(true).syncAll([agent(workspace), agent(linked)]));
    await run(service(true).syncAgent(agent(workspace)));
    expect([await fingerprint(workspace), await fingerprint(elsewhere)]).toEqual(before);
  });

  it("says so, once per workspace that has a copy, and not for one that has none", async () => {
    await place(".agents/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    await place(".claude/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    const empty = join(root, "empty");
    await mkdir(empty);
    await run(service(true).syncAll([agent(workspace), agent(empty)]));
    expect(kept).toEqual([workspace]);
  });

  it("calls no rm, unlink, rmdir or rename on a workspace path", async () => {
    await place(".agents/skills", { "SKILL.md": SKILL, [OWNERSHIP_MARKER]: OWNED });
    await run(service(true).syncAll([agent(workspace)]));
    await run(service(true).syncAgent(agent(workspace)));
    expect(destructive.calls.filter((call) => call.includes(workspace))).toEqual([]);
  });

  it("is missing from the managed skill lists while hidden, even with a copy in the workspace, and listed when flipped", async () => {
    await run(service(false).syncAll([agent(workspace)]));
    expect((await Effect.runPromise(listManagedSkillsForChat(agent(workspace)))).map((skill) => skill.slug)).toEqual(
      [],
    );
    expect(
      (await Effect.runPromise(listManagedSkillsForChat(agent(workspace), []))).map((skill) => skill.slug),
    ).toEqual([SLUG]);
  });

  it("keeps the other managed skills of the same service class untouched (they are other slugs)", async () => {
    const other = join(workspace, ".agents/skills", "openbot-data");
    await mkdir(other, { recursive: true });
    await writeFile(join(other, "SKILL.md"), "other");
    await run(service(true).syncAll([agent(workspace)]));
    expect(await readFile(join(other, "SKILL.md"), "utf8")).toBe("other");
    expect(await exists(dirOf(".agents/skills"))).toBe(false);
  });
});
