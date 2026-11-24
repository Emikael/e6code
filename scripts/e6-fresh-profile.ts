import { lstatSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { developmentInstanceIdForWorktree, developmentUserDataName } from "../src/main/development-profile";
import { SKIP_SEED_ENV } from "./development-state-paths";

export interface FreshProfile {
  instanceId: string;
  userDataDir: string;
  env: Record<string, string>;
  identity: { dev: number; ino: number };
  root: { path: string; dev: number; ino: number };
}

export function freshProfileNames(projectRoot: string, runId: string, appDataRoot: string) {
  const instanceId = developmentInstanceIdForWorktree(`${projectRoot}#fresh-profile-${runId}`);
  return {
    instanceId,
    userDataDir: join(appDataRoot, developmentUserDataName("app", instanceId)),
    env: { OPENBOT_DEV_INSTANCE_ID: instanceId, [SKIP_SEED_ENV]: "1" },
  };
}

/**
 * Reserves the profile folder with an exclusive mkdir, which fails when anything is already there, a link included,
 * and records the folder's identity. Only a folder reserved here may be removed later.
 */
export function reserveFreshProfile(projectRoot: string, runId: string, appDataRoot: string): FreshProfile {
  if (realpathSync(appDataRoot) !== appDataRoot) {
    throw new Error(`${appDataRoot} is not a real folder path; no profile was reserved.`);
  }
  const rootStat = lstatSync(appDataRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error(`${appDataRoot} is not a plain folder; no profile was reserved.`);
  }
  const names = freshProfileNames(projectRoot, runId, appDataRoot);
  mkdirSync(names.userDataDir, { mode: 0o700 });
  const stat = lstatSync(names.userDataDir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`${names.userDataDir} is not a plain folder after it was reserved.`);
  }
  return {
    ...names,
    identity: { dev: stat.dev, ino: stat.ino },
    root: { path: appDataRoot, dev: rootStat.dev, ino: rootStat.ino },
  };
}

export interface FreshProfileCleanup {
  ownershipEstablished: boolean;
  stopSucceeded: boolean;
  survivorsClear: boolean;
}

export interface FreshProfileRemoval {
  removed: boolean;
  detail: string;
}

export function removeFreshProfile(
  profile: FreshProfile,
  appDataRoot: string,
  state: FreshProfileCleanup,
): FreshProfileRemoval {
  const keep = (reason: string): FreshProfileRemoval => ({
    removed: false,
    detail: `${reason} The folder was left for manual review: ${profile.userDataDir}`,
  });
  if (!state.ownershipEstablished) return keep("Ownership of the app was never established.");
  if (!state.stopSucceeded) return keep("The app stop did not succeed.");
  if (!state.survivorsClear) return keep("Some of the app's processes still run.");
  const expected = join(appDataRoot, developmentUserDataName("app", profile.instanceId));
  if (profile.userDataDir !== expected || dirname(profile.userDataDir) !== appDataRoot) {
    return keep("The folder is not where this run reserved it.");
  }
  let rootStat: ReturnType<typeof lstatSync>;
  try {
    rootStat = lstatSync(appDataRoot);
    if (
      rootStat.isSymbolicLink() ||
      !rootStat.isDirectory() ||
      realpathSync(appDataRoot) !== appDataRoot ||
      profile.root.path !== appDataRoot ||
      rootStat.dev !== profile.root.dev ||
      rootStat.ino !== profile.root.ino
    ) {
      return keep("The app data folder is not the one this run reserved the profile in.");
    }
  } catch {
    return keep("The app data folder cannot be checked.");
  }
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(expected);
  } catch {
    return { removed: false, detail: "The run left no profile folder." };
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) return keep("The folder is no longer a plain folder.");
  if (stat.dev !== profile.identity.dev || stat.ino !== profile.identity.ino) {
    return keep("The folder is not the one this run reserved (its identity changed).");
  }
  rmSync(expected, { recursive: true, force: true });
  return { removed: true, detail: `Removed the fresh profile folder ${profile.instanceId}.` };
}
