import type { ManagedProviderId } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import blocklistValue from "../provider-runtime-blocklist.json";
import { olderVersion } from "../src/backend/cli";
import type { ProviderRuntimeManagerOptions } from "../src/main/provider-runtime-manager";
import {
  type BlockedVersions,
  isBlockedRuntimeVersion,
  parseBlockedVersions,
} from "../src/main/provider-runtime-releases";

export function loadCanaryBlockedVersions(value: unknown = blocklistValue) {
  return parseBlockedVersions(value);
}

export function canaryManagerOptions(root: string, value: unknown = blocklistValue) {
  return loadCanaryBlockedVersions(value).pipe(
    Effect.map((blockedVersions): ProviderRuntimeManagerOptions => ({ root, blockedVersions })),
  );
}

export function expectedRuntimeVersion(
  blocked: BlockedVersions,
  provider: ManagedProviderId,
  pinned: string,
  newest: string,
): string {
  return isBlockedRuntimeVersion(blocked, provider, newest) || !olderVersion(pinned, newest) ? pinned : newest;
}
