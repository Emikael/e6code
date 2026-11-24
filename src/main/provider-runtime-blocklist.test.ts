import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MANAGED_RUNTIME_PROVIDERS, type ManagedProviderId } from "@openbot/contracts/ipc";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { bundledBlockedVersions, isBlockedRuntimeVersion, parseBlockedVersions } from "./provider-runtime-releases";

const ROOT = join(import.meta.dirname, "..", "..");
const BlocklistFile = Schema.Struct({
  schemaVersion: Schema.Number,
  blocked: Schema.Record(Schema.String, Schema.Array(Schema.String)),
});

describe("the blocklist of provider runtime versions", () => {
  it("is read from the copy that ships with the app, not fetched", async () => {
    const file = Schema.decodeUnknownSync(BlocklistFile)(
      JSON.parse(readFileSync(join(ROOT, "provider-runtime-blocklist.json"), "utf8")),
    );
    const blocked = await Effect.runPromise(bundledBlockedVersions());
    for (const provider of MANAGED_RUNTIME_PROVIDERS) {
      expect([...(blocked.get(provider) ?? [])].sort()).toEqual([...(file.blocked[provider] ?? [])].sort());
    }
    expect(blocked.get("opencode")).toEqual(new Set(["2.3.0", "2.3.1", "2.3.2"]));
  });

  it("makes no request: the loader has no fetch to call and the module names no feed host", () => {
    expect(bundledBlockedVersions.length).toBe(0);
    const source = readFileSync(join(ROOT, "src/main/provider-runtime-releases.ts"), "utf8");
    expect(source).not.toContain("raw.githubusercontent.com/nightly-labs");
    expect(source).not.toMatch(/https?:\/\/[^"'\s]*blocklist/u);
    expect(source).not.toMatch(/fetchBlockedVersions/u);
    const manager = readFileSync(join(ROOT, "src/main/provider-runtime-manager.ts"), "utf8");
    expect(manager).not.toMatch(/fetchBlockedVersions/u);
  });

  it("is an empty list for every provider when the file has none, and refuses a file of the wrong shape", async () => {
    const empty = await Effect.runPromise(parseBlockedVersions({ schemaVersion: 1, blocked: {} }));
    expect([...empty.values()].every((versions) => versions.size === 0)).toBe(true);
    for (const bad of [
      null,
      {},
      { schemaVersion: 2, blocked: {} },
      { schemaVersion: 1 },
      { schemaVersion: 1, blocked: [] },
    ]) {
      await expect(Effect.runPromise(parseBlockedVersions(bad))).rejects.toBeDefined();
    }
  });

  it("keeps only the string versions of the managed providers", async () => {
    const blocked = await Effect.runPromise(
      parseBlockedVersions({
        schemaVersion: 1,
        blocked: { opencode: ["2.3.0", 7, null, "2.3.1"], unknownprovider: ["1.0.0"] },
      }),
    );
    expect(blocked.get("opencode")).toEqual(new Set(["2.3.0", "2.3.1"]));
    expect([...blocked.keys()].every((provider) => MANAGED_RUNTIME_PROVIDERS.includes(provider))).toBe(true);
  });
});

describe("the rule that applies the blocklist", () => {
  const blocked = new Map<ManagedProviderId, ReadonlySet<string>>([["opencode", new Set(["2.3.0", "2.3.1"])]]);

  it("blocks a listed version of a provider and nothing else", () => {
    expect(isBlockedRuntimeVersion(blocked, "opencode", "2.3.0")).toBe(true);
    expect(isBlockedRuntimeVersion(blocked, "opencode", "2.3.1")).toBe(true);
    expect(isBlockedRuntimeVersion(blocked, "opencode", "2.3.2")).toBe(false);
    expect(isBlockedRuntimeVersion(blocked, "codex", "2.3.0")).toBe(false);
  });

  it("never blocks a tool runtime", () => {
    expect(isBlockedRuntimeVersion(blocked, "bun", "2.3.0")).toBe(false);
  });
});
