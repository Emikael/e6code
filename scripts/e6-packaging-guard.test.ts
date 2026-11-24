import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { macHostOperations } from "./host-manager-macos";

const ROOT = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

function sources(directory: string): string[] {
  return readdirSync(join(ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [path] : [];
  });
}

describe("what a package contains and fetches", () => {
  const packageScripts = (): [string, string][] => {
    const manifest: { scripts?: Record<string, string> } = JSON.parse(read("package.json"));
    return Object.entries(manifest.scripts ?? {});
  };

  it("has no package or dist script that prepares or verifies the remote desktop runtime", () => {
    const packaging = packageScripts().filter(
      ([name]) => /^(?:package|dist)/u.test(name) && !name.includes("remote-desktop"),
    );
    expect(packaging.length).toBeGreaterThan(0);
    for (const [name, command] of packaging) {
      expect(command, name).not.toMatch(/remote-desktop-runtime|prepare-remote-desktop|verify:remote-desktop/u);
    }
  });

  it("copies no remote desktop runtime into the app", () => {
    expect(read("electron-builder.yml")).not.toContain("remote-desktop-runtime");
  });

  it("locks no download from the nightly-labs repository", () => {
    const lock = read("native-runtime.lock.json");
    expect(lock).not.toContain("nightly-labs");
    const parsed: { remoteDesktop?: { artifactRelease?: unknown; releaseArtifacts?: object } } = JSON.parse(lock);
    expect(parsed.remoteDesktop?.artifactRelease).toBeUndefined();
    expect(Object.keys(parsed.remoteDesktop?.releaseArtifacts ?? {})).toEqual([]);
  });

  it("does not make the package checks ask for the runtime, only for its absence where they check at all", () => {
    for (const file of [
      "scripts/verify-macos-package.ts",
      "scripts/verify-windows-package.ts",
      "scripts/verify-linux-package.ts",
    ]) {
      const lines = read(file)
        .split("\n")
        .filter((line) => line.includes("remote-desktop-runtime"));
      for (const line of lines) expect(line, `${file}: ${line.trim()}`).toMatch(/assertAbsent|absent/iu);
    }
  });
});

describe("the minimum-version check", () => {
  it("is gone: no module, and nothing imports it", () => {
    expect(existsSync(join(ROOT, "src/main/required-update.ts"))).toBe(false);
    const users = [...sources("src"), ...sources("scripts")].filter((file) =>
      /required-update["']|\bRequiredUpdate\b/u.test(read(file)),
    );
    expect(users).toEqual([]);
  });
});

describe("the host manager", () => {
  it("looks up and downloads no release: staging the latest finds nothing, without a request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      await expect(macHostOperations().stageLatest()).resolves.toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
    const source = read("scripts/host-manager-macos.ts");
    expect(source).not.toMatch(/nightly-labs|api\.github\.com|releases\/download/u);
  });
});
