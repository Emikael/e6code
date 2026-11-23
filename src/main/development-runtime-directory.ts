import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { InstalledOpenBotPathRefused, isInstalledOpenBotPathSync } from "../backend/app-home-folder";

export function devRuntimeDirectory(
  platform: NodeJS.Platform = process.platform,
  environment: NodeJS.ProcessEnv = process.env,
  homeDirectory = homedir(),
): string {
  const override = environment.OPENBOT_DEV_REGISTRY_DIR?.trim();
  if (override) {
    const path = platform === "win32" ? win32 : posix;
    if (!path.isAbsolute(override)) throw new Error("OPENBOT_DEV_REGISTRY_DIR must be an absolute path.");
    const normalized = path.normalize(override);
    if (isInstalledOpenBotPathSync(normalized, { home: homeDirectory, platform, env: environment })) {
      throw new InstalledOpenBotPathRefused(normalized);
    }
    return normalized;
  }
  if (platform === "win32") {
    const localAppData = environment.LOCALAPPDATA?.trim() || win32.join(homeDirectory, "AppData", "Local");
    return win32.join(localAppData, "E6 Code 2", "e6code2-dev-instances");
  }
  if (platform === "darwin") return posix.join(homeDirectory, "Library", "Caches", "E6 Code 2", "dev");
  const runtimeDirectory = environment.XDG_RUNTIME_DIR?.trim();
  if (runtimeDirectory && posix.isAbsolute(runtimeDirectory)) return posix.join(runtimeDirectory, "e6code2-dev");
  return posix.join(homeDirectory, ".cache", "e6code2", "dev");
}

export function developmentRemoteConnectionPath(
  environment: NodeJS.ProcessEnv = process.env,
  runtimeDirectory = devRuntimeDirectory(process.platform, environment),
): string {
  const stackId = environment.OPENBOT_DEV_STACK_ID?.trim();
  const name = stackId && /^\d+$/u.test(stackId) ? stackId : "default";
  const path = process.platform === "win32" ? win32 : posix;
  return path.join(runtimeDirectory, "remote", `connection-${name}.json`);
}
