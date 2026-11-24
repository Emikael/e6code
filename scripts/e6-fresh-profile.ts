import { existsSync, lstatSync, realpathSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { developmentInstanceIdForWorktree, developmentUserDataName } from "../src/main/development-profile";
import { SKIP_SEED_ENV } from "./development-state-paths";

export interface FreshProfile {
  instanceId: string;
  userDataDir: string;
  env: Record<string, string>;
}

export function freshProfile(projectRoot: string, runId: string, appDataRoot: string): FreshProfile {
  const instanceId = developmentInstanceIdForWorktree(`${projectRoot}#fresh-profile-${runId}`);
  return {
    instanceId,
    userDataDir: join(appDataRoot, developmentUserDataName("app", instanceId)),
    env: { OPENBOT_DEV_INSTANCE_ID: instanceId, [SKIP_SEED_ENV]: "1" },
  };
}

export function removeFreshProfile(profile: FreshProfile, appDataRoot: string): { removed: boolean; detail: string } {
  const expected = join(appDataRoot, developmentUserDataName("app", profile.instanceId));
  if (profile.userDataDir !== expected || dirname(profile.userDataDir) !== appDataRoot) {
    return { removed: false, detail: `${profile.userDataDir} is not the folder this run created; left alone.` };
  }
  if (!existsSync(expected)) return { removed: false, detail: "The run left no profile folder." };
  if (lstatSync(expected).isSymbolicLink() || realpathSync(expected) !== expected) {
    return { removed: false, detail: `${expected} is a link; left alone.` };
  }
  rmSync(expected, { recursive: true, force: true });
  return { removed: true, detail: `Removed the fresh profile folder ${profile.instanceId}.` };
}
