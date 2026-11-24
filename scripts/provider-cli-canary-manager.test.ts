import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { isBlockedRuntimeVersion } from "../src/main/provider-runtime-releases";
import { canaryManagerOptions, expectedRuntimeVersion, loadCanaryBlockedVersions } from "./provider-cli-canary-manager";

const ROOT = "/tmp/e6-canary-manager-test";

describe("the provider CLI canary's runtime manager", () => {
  it("is built with the blocklist, so outside Vite it does not fall back to an empty list", async () => {
    const options = await Effect.runPromise(canaryManagerOptions(ROOT));
    expect(options.root).toBe(ROOT);
    expect(options.blockedVersions).toBeDefined();
    expect(options.blockedVersions && isBlockedRuntimeVersion(options.blockedVersions, "opencode", "2.3.2")).toBe(true);
    expect(options.blockedVersions && isBlockedRuntimeVersion(options.blockedVersions, "opencode", "2.3.3")).toBe(
      false,
    );
  });

  it("takes any listed version: a blocked release is blocked for the manager", async () => {
    const options = await Effect.runPromise(
      canaryManagerOptions(ROOT, { schemaVersion: 1, blocked: { codex: ["9.9.9"] } }),
    );
    expect(options.blockedVersions && isBlockedRuntimeVersion(options.blockedVersions, "codex", "9.9.9")).toBe(true);
    expect(options.blockedVersions && isBlockedRuntimeVersion(options.blockedVersions, "codex", "9.9.8")).toBe(false);
    expect(options.blockedVersions && isBlockedRuntimeVersion(options.blockedVersions, "opencode", "2.3.2")).toBe(
      false,
    );
  });

  it("stops the canary on a blocklist it cannot read instead of running with an empty one", async () => {
    await expect(Effect.runPromise(loadCanaryBlockedVersions({ schemaVersion: 3 }))).rejects.toBeDefined();
    await expect(Effect.runPromise(canaryManagerOptions(ROOT, "nope"))).rejects.toBeDefined();
  });

  it("does not select a blocked newest release: it expects the pinned one", async () => {
    const blocked = await Effect.runPromise(
      loadCanaryBlockedVersions({ schemaVersion: 1, blocked: { opencode: ["2.9.0"] } }),
    );
    expect(expectedRuntimeVersion(blocked, "opencode", "2.3.0", "2.9.0")).toBe("2.3.0");
    expect(expectedRuntimeVersion(blocked, "opencode", "2.3.0", "2.9.1")).toBe("2.9.1");
    expect(expectedRuntimeVersion(blocked, "opencode", "2.9.5", "2.9.1")).toBe("2.9.5");
  });

  it("is what the canary script uses: it builds its manager from these options and parses nothing itself", () => {
    const source = readFileSync(join(import.meta.dirname, "provider-cli-canary.ts"), "utf8");
    expect(source).toContain("canaryManagerOptions(");
    expect(source).toContain("expectedRuntimeVersion(");
    expect(source).not.toMatch(/new ProviderRuntimeManager\(\{\s*root:[^}]*\}\)/u);
    expect(source).not.toContain("parseBlockedVersions");
  });
});
