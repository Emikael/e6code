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

// The upgrade tests download installers of historical releases (v0.52.1, v0.53.0, ...), which ship OpenBot- file
// names. These exact lines name those downloads and nothing else may keep the old name. A new artifact is E6-Code-2-.
// That these tests download from the old repository at all is filed to T13 (turn them off in CI).
const LEGACY_FIXTURE_LINES: Readonly<Record<string, readonly string[]>> = {
  "scripts/release-upgrade-e2e.ts": [
    'if (target === "macos") return `OpenBot-${version}-${process.arch === "arm64" ? "arm64" : "x64"}.zip`;',
    'if (target === "windows") return `OpenBot-${version}-x64.exe`;',
    'return `OpenBot-${version}-${target === "linux" ? "x86_64" : "arm64"}.AppImage`;',
  ],
  ".github/workflows/windows-installer-e2e.yml": [
    'gh release download "v$EARLIER_VERSION" -R "$GITHUB_REPOSITORY" -p "OpenBot-$EARLIER_VERSION-x64.exe" -D .openbot-build/installers',
    'gh release download "v$APP_VERSION" -R "$GITHUB_REPOSITORY" -p "OpenBot-$APP_VERSION-x64.exe" -D .openbot-build/installers',
    "7z x -y -o.openbot-build/released \".openbot-build/installers/OpenBot-$APP_VERSION-x64.exe\" '$PLUGINSDIR/app-64.7z'",
    'bun scripts/windows-home-install-update-e2e.ts ".openbot-build/installers/OpenBot-$EARLIER_VERSION-x64.exe" "$installer"',
  ],
};

describe("release file names", () => {
  for (const file of NAMED_FILES) {
    it(`${file} names no OpenBot- artifact, except the listed downloads of historical releases`, () => {
      const allowed = LEGACY_FIXTURE_LINES[file] ?? [];
      const legacy = read(file)
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => /OpenBot-/u.test(line));
      expect(legacy.filter((line) => !allowed.includes(line))).toEqual([]);
      for (const line of allowed) expect(read(file), line).toContain(line);
    });
  }

  it("the release scripts name the files that electron-builder writes", () => {
    const builder = read("electron-builder.yml");
    expect(builder).toMatch(/^artifactName: E6-Code-2-\$\{version\}-\$\{arch\}\.\$\{ext\}$/mu);
    for (const file of ["scripts/nix-sources.ts", "scripts/install-server.sh"]) {
      expect(read(file), file).toContain("E6-Code-2-");
    }
    expect(read(".github/workflows/windows-installer-e2e.yml")).toContain("E6-Code-2-*-x64.exe");
  });
});

describe("the Windows executable that CI checks", () => {
  it("is the one electron-builder builds and the verifier reads, in every workflow", () => {
    expect(read("scripts/verify-windows-package.ts")).toContain('"E6 Code 2.exe"');
    for (const file of RELEASE_WORKFLOWS) {
      expect(read(file), file).not.toMatch(/OpenBot\.exe/u);
    }
    expect(read(".github/workflows/release.yml")).toContain("dist/win-unpacked/E6 Code 2.exe");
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
