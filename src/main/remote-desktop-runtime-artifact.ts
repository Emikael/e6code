import { access } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { CENTRAL_SERVICES_AVAILABLE } from "./central-services-policy";
import { desktopCall } from "./remote-desktop-effects";

export interface RemoteDesktopRuntimePaths {
  sunshine: string;
  moonlightWebServer: string;
  moonlightStreamer: string;
}

interface ResolveRuntimeInput {
  isPackaged: boolean;
  resourcesPath: string;
  sourceRoot: string;
  platform: "darwin" | "win32" | "linux";
  architecture: string;
  overrideRoot?: string | undefined;
}
export const resolveRemoteDesktopRuntime = Effect.fn("RemoteDesktop.resolveRuntime")(function* (
  input: ResolveRuntimeInput,
) {
  const platformDirectory = input.platform;
  const architecture = input.architecture;
  const architectures = input.platform === "win32" ? ["x64"] : ["arm64", "x64"];
  if (!architectures.includes(architecture)) return null;
  const root = input.overrideRoot
    ? input.overrideRoot
    : input.isPackaged
      ? join(input.resourcesPath, "remote-desktop-runtime", platformDirectory, architecture)
      : join(input.sourceRoot, "build", "remote-desktop-runtime", platformDirectory, architecture);
  const suffix = input.platform === "win32" ? ".exe" : "";
  const paths = {
    sunshine:
      input.platform === "darwin"
        ? join(root, "Sunshine.app", "Contents", "MacOS", "Sunshine")
        : join(root, `sunshine${suffix}`),
    moonlightWebServer: join(root, `web-server${suffix}`),
    moonlightStreamer: join(root, `streamer${suffix}`),
  };
  return yield* Effect.forEach(Object.values(paths), (path) => desktopCall(() => access(path)), {
    concurrency: "unbounded",
  }).pipe(
    Effect.map(() => paths),
    Effect.catch(() => Effect.succeed(null)),
  );
});

/**
 * The runtime that remote desktop needs is not part of this build, and a user-supplied one would let Sunshine listen
 * beyond loopback. While central services are off, nothing is discovered and the override variable is not read.
 */
export function discoverRemoteDesktopRuntime(
  input: Omit<ResolveRuntimeInput, "overrideRoot">,
  env: Readonly<Record<string, string | undefined>>,
  centralServicesAvailable: boolean = CENTRAL_SERVICES_AVAILABLE,
) {
  if (!centralServicesAvailable) return Effect.succeed<RemoteDesktopRuntimePaths | null>(null);
  const overrideRoot = env.OPENBOT_REMOTE_DESKTOP_RUNTIME_PATH;
  return resolveRemoteDesktopRuntime(overrideRoot === undefined ? input : { ...input, overrideRoot });
}
