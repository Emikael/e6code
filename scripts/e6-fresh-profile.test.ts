import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { developmentProfileToSeed } from "./dev-services";
import { SKIP_SEED_ENV } from "./development-state-paths";
import {
  type FreshProfileCleanup,
  freshProfileNames,
  removeFreshProfile,
  reserveFreshProfile,
} from "./e6-fresh-profile";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function appData(): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "e6-fresh-")));
  directories.push(directory);
  return directory;
}

const READY: FreshProfileCleanup = { ownershipEstablished: true, stopSucceeded: true, survivorsClear: true };

describe("freshProfileNames", () => {
  it("gives each run its own instance id and folder name, and an environment that skips the seed", () => {
    const first = freshProfileNames("/work/tree", "run-1", "/data");
    const second = freshProfileNames("/work/tree", "run-2", "/data");
    expect(first.instanceId).toMatch(/^wt-[a-f0-9]{64}$/u);
    expect(first.instanceId).not.toBe(second.instanceId);
    expect(first.userDataDir).toBe(`/data/E6 Code 2 Dev ${first.instanceId}`);
    expect(first.env).toEqual({ OPENBOT_DEV_INSTANCE_ID: first.instanceId, [SKIP_SEED_ENV]: "1" });
  });

  it("differs from the profile that the worktree normally opens", () => {
    expect(freshProfileNames("/work/tree", "run-1", "/data").instanceId).not.toBe(
      freshProfileNames("/work/tree", "", "/data").instanceId,
    );
  });
});

describe("developmentProfileToSeed", () => {
  const app = (env: NodeJS.ProcessEnv): Parameters<typeof developmentProfileToSeed>[0] => [
    { name: "app", env, cwd: "/work/tree", executable: "x", args: [] },
  ];

  it("seeds a new profile as before", () => {
    expect(developmentProfileToSeed(app({}), () => false)).not.toBeNull();
  });

  it("does not seed when the run asks for a fresh, unseeded profile", () => {
    expect(developmentProfileToSeed(app({ [SKIP_SEED_ENV]: "1" }), () => false)).toBeNull();
  });
});

describe("reserveFreshProfile", () => {
  it("creates the folder privately and records its identity", () => {
    const root = appData();
    const profile = reserveFreshProfile("/work/tree", "run-1", root);
    expect(profile.identity.ino).toBeGreaterThan(0);
    expect(realpathSync(profile.userDataDir)).toBe(profile.userDataDir);
  });

  it("refuses a folder that already exists, so it cannot claim something it did not create", () => {
    const root = appData();
    const names = freshProfileNames("/work/tree", "run-1", root);
    mkdirSync(names.userDataDir);
    writeFileSync(join(names.userDataDir, "keep.txt"), "mine");
    expect(() => reserveFreshProfile("/work/tree", "run-1", root)).toThrow();
  });

  it("refuses a link planted at the folder's name, without following it", () => {
    const root = appData();
    const names = freshProfileNames("/work/tree", "run-1", root);
    const target = join(root, "elsewhere");
    mkdirSync(target);
    symlinkSync(target, names.userDataDir);
    expect(() => reserveFreshProfile("/work/tree", "run-1", root)).toThrow();
    expect(realpathSync(target)).toBe(target);
  });

  it("refuses an app data root that is itself a link", () => {
    const root = appData();
    const link = join(root, "link");
    mkdirSync(join(root, "real"));
    symlinkSync(join(root, "real"), link);
    expect(() => reserveFreshProfile("/work/tree", "run-1", link)).toThrow();
  });
});

describe("removeFreshProfile", () => {
  function reserved() {
    const root = appData();
    const profile = reserveFreshProfile("/work/tree", "run-1", root);
    writeFileSync(join(profile.userDataDir, "state.json"), "{}");
    return { root, profile };
  }

  it("removes the folder it reserved, and only that, once ownership, stop and survivors are all clear", () => {
    const { root, profile } = reserved();
    const other = join(root, "E6 Code 2 Dev");
    mkdirSync(other);
    expect(removeFreshProfile(profile, root, READY).removed).toBe(true);
    expect(() => realpathSync(profile.userDataDir)).toThrow();
    expect(realpathSync(other)).toBe(other);
  });

  for (const [name, state] of [
    ["ownership was never established", { ...READY, ownershipEstablished: false }],
    ["the app stop failed", { ...READY, stopSucceeded: false }],
    ["a process of the app still runs", { ...READY, survivorsClear: false }],
  ] as const) {
    it(`leaves the folder and reports its path when ${name}`, () => {
      const { root, profile } = reserved();
      const result = removeFreshProfile(profile, root, state);
      expect(result.removed).toBe(false);
      expect(result.detail).toContain(profile.userDataDir);
      expect(realpathSync(profile.userDataDir)).toBe(profile.userDataDir);
    });
  }

  it("leaves a folder whose identity changed, because it is not the one this run reserved", () => {
    const { root, profile } = reserved();
    const moved = join(root, "moved");
    renameSync(profile.userDataDir, moved);
    mkdirSync(profile.userDataDir);
    writeFileSync(join(profile.userDataDir, "theirs.txt"), "not mine");
    const result = removeFreshProfile(
      { ...profile, identity: { ...profile.identity, ino: profile.identity.ino + 12345 } },
      root,
      READY,
    );
    expect(result.removed).toBe(false);
    expect(result.detail).toContain(profile.userDataDir);
    expect(realpathSync(join(profile.userDataDir, "theirs.txt"))).toBeTruthy();
  });

  it("leaves a link that replaced the folder, and what it points to", () => {
    const { root, profile } = reserved();
    const target = join(root, "target");
    mkdirSync(target);
    writeFileSync(join(target, "keep.txt"), "mine");
    rmSync(profile.userDataDir, { recursive: true });
    symlinkSync(target, profile.userDataDir);
    const result = removeFreshProfile(profile, root, READY);
    expect(result.removed).toBe(false);
    expect(realpathSync(join(target, "keep.txt"))).toBeTruthy();
  });

  it("leaves the folder when the app data root was renamed and a link to it put at the old path", () => {
    const base = appData();
    const root = join(base, "data");
    mkdirSync(root);
    const profile = reserveFreshProfile("/work/tree", "run-1", root);
    const moved = join(base, "moved");
    renameSync(root, moved);
    symlinkSync(moved, root);
    const result = removeFreshProfile(profile, root, READY);
    expect(result.removed).toBe(false);
    expect(result.detail).toContain(profile.userDataDir);
    expect(realpathSync(join(moved, `E6 Code 2 Dev ${profile.instanceId}`))).toBeTruthy();
  });

  it("leaves the folder when the root was replaced by another folder at the same path", () => {
    const base = appData();
    const root = join(base, "data");
    mkdirSync(root);
    const profile = reserveFreshProfile("/work/tree", "run-1", root);
    const moved = join(base, "moved");
    renameSync(root, moved);
    mkdirSync(root);
    mkdirSync(join(root, `E6 Code 2 Dev ${profile.instanceId}`));
    const result = removeFreshProfile(profile, root, READY);
    expect(result.removed).toBe(false);
    expect(realpathSync(join(moved, `E6 Code 2 Dev ${profile.instanceId}`))).toBeTruthy();
  });

  it("leaves a folder that is not where it was reserved", () => {
    const { root, profile } = reserved();
    const result = removeFreshProfile({ ...profile, userDataDir: join(root, "E6 Code 2 Dev") }, root, READY);
    expect(result.removed).toBe(false);
    expect(realpathSync(profile.userDataDir)).toBe(profile.userDataDir);
  });

  it("says so when there is nothing to remove", () => {
    const { root, profile } = reserved();
    rmSync(profile.userDataDir, { recursive: true });
    expect(removeFreshProfile(profile, root, READY).removed).toBe(false);
  });
});
