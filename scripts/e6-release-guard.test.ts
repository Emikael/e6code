import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readSigningPublisher } from "./windows-signing-publisher";

const ROOT = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

const NAMED_FILES = [
  "scripts/install-server.sh",
  "scripts/release-upgrade-e2e.ts",
  "scripts/nix-sources.ts",
  "nix/sources.json",
  "scripts/hosting/openbot-hosted-update",
  "scripts/hosting/leaseweb-pool.ts",
  "scripts/hosting/pool-archive-e2e.ts",
  "scripts/hosting/release-boat-template.sh",
  ".github/workflows/release.yml",
  ".github/workflows/windows-installer-e2e.yml",
  ".github/workflows/release-upgrade-history.yml",
];

const RELEASE_WORKFLOWS = [
  ".github/workflows/release.yml",
  ".github/workflows/windows-installer-e2e.yml",
  ".github/workflows/release-upgrade-history.yml",
];

describe("release file names", () => {
  for (const file of NAMED_FILES) {
    it(`${file} names no OpenBot- artifact`, () => {
      expect(read(file)).not.toMatch(/OpenBot-/u);
    });
  }

  it("the release scripts name the files that electron-builder writes", () => {
    const builder = read("electron-builder.yml");
    expect(builder).toMatch(/^artifactName: E6-Code-2-\$\{version\}-\$\{arch\}\.\$\{ext\}$/mu);
    for (const file of ["scripts/nix-sources.ts", "scripts/release-upgrade-e2e.ts", "scripts/install-server.sh"]) {
      expect(read(file), file).toContain("E6-Code-2-");
    }
  });
});

describe("updater metadata", () => {
  const UPDATER_FILE = /latest(?:-mac|-linux[\w-]*|-\$\{\{[^}]*\}\}|-\$[A-Z]+)?\.yml|app-update\.yml/u;

  it("no package verifier asks for it", () => {
    for (const file of [
      "scripts/verify-linux-package.ts",
      "scripts/verify-windows-package.ts",
      "scripts/verify-macos-package.ts",
    ]) {
      const source = read(file);
      expect(source, file).not.toMatch(/requireUpdateMetadata|require-update-metadata/u);
      for (const line of source.split("\n").filter((entry) => UPDATER_FILE.test(entry))) {
        expect(line, `${file}: ${line.trim()}`).toMatch(/assertAbsent|absent/iu);
      }
    }
  });

  it("no release workflow passes the flag, expects a manifest, or checks the update artifacts", () => {
    for (const file of RELEASE_WORKFLOWS) {
      const source = read(file);
      expect(source, file).not.toMatch(/require-update-metadata/u);
      expect(source, file).not.toMatch(UPDATER_FILE);
      expect(source, file).not.toMatch(/verify:update-artifacts|update-rollout|merge-mac-update-manifests/u);
    }
  });

  it("the Windows signature check reads the publisher from the signing configuration, not from app-update.yml", () => {
    expect(readSigningPublisher(read("electron-builder.windows-signing.yml"))).toBe(
      "SYNTHETIFY LABS SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ",
    );
    expect(() => readSigningPublisher("win: {}\n")).toThrow(/publisherName/u);
    expect(() => readSigningPublisher("win:\n  azureSignOptions:\n    publisherName: 7\n")).toThrow(/publisherName/u);
  });
});

describe("the remote desktop runtime in CI", () => {
  it("no release workflow installs or verifies it, and none looks inside the app for it", () => {
    for (const file of RELEASE_WORKFLOWS) {
      expect(read(file), file).not.toMatch(
        /install:remote-desktop-runtime|install-remote-desktop-runtime|verify:remote-desktop-runtime|Resources\/remote-desktop-runtime/u,
      );
    }
  });
});

describe("the provider blocklist note", () => {
  it("says the list is bundled and that nothing reads it from main", () => {
    const providers = read("docs/architecture/providers.md");
    expect(providers).not.toMatch(/blocklist\.json`? on `main`/u);
    expect(providers).toMatch(/provider-runtime-blocklist\.json[^.]*(?:bundled|compiled)/u);
  });
});
