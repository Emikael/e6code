import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { developmentProfileToSeed } from "./dev-services";
import { SKIP_SEED_ENV } from "./development-state-paths";
import { freshProfile, removeFreshProfile } from "./e6-fresh-profile";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function appData(): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "e6-fresh-")));
  directories.push(directory);
  return directory;
}

describe("freshProfile", () => {
  it("gives each run its own instance id, folder name and an environment that skips the seed", () => {
    const first = freshProfile("/work/tree", "run-1", "/data");
    const second = freshProfile("/work/tree", "run-2", "/data");
    expect(first.instanceId).toMatch(/^wt-[a-f0-9]{64}$/u);
    expect(first.instanceId).not.toBe(second.instanceId);
    expect(first.userDataDir).toBe(`/data/E6 Code 2 Dev ${first.instanceId}`);
    expect(first.env).toEqual({ OPENBOT_DEV_INSTANCE_ID: first.instanceId, [SKIP_SEED_ENV]: "1" });
  });

  it("differs from the profile that the worktree normally opens", () => {
    expect(freshProfile("/work/tree", "run-1", "/data").instanceId).not.toBe(
      freshProfile("/work/tree", "", "/data").instanceId,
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

describe("removeFreshProfile", () => {
  it("removes the folder that the run created and nothing else", () => {
    const root = appData();
    const profile = freshProfile("/work/tree", "run-1", root);
    mkdirSync(profile.userDataDir);
    writeFileSync(join(profile.userDataDir, "state.json"), "{}");
    const other = join(root, "E6 Code 2 Dev");
    mkdirSync(other);
    expect(removeFreshProfile(profile, root)).toEqual({ removed: true, detail: expect.any(String) });
    expect(() => realpathSync(profile.userDataDir)).toThrow();
    expect(realpathSync(other)).toBe(other);
  });

  it("refuses a folder outside the app data root or with another name", () => {
    const root = appData();
    const profile = freshProfile("/work/tree", "run-1", root);
    expect(removeFreshProfile({ ...profile, userDataDir: join(root, "E6 Code 2 Dev") }, root).removed).toBe(false);
    expect(removeFreshProfile({ ...profile, userDataDir: join(root, "..", "elsewhere") }, root).removed).toBe(false);
  });

  it("says so when there is nothing to remove", () => {
    const root = appData();
    expect(removeFreshProfile(freshProfile("/work/tree", "run-1", root), root).removed).toBe(false);
  });
});
