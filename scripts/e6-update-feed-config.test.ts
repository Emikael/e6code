import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = join(import.meta.dirname, "..");
const parsed = parse(readFileSync(join(ROOT, "electron-builder.yml"), "utf8"));
const builder = isDynamicRecord(parsed) ? parsed : {};
const D = "$";
const ARTIFACT_NAME = `E6-Code-2-${D}{version}-${D}{arch}.${D}{ext}`;

describe("the build config has no update feed", () => {
  it("publishes nowhere: no publish block and no owner or repository", () => {
    expect(builder.publish === null || builder.publish === undefined).toBe(true);
    expect("publish" in builder).toBe(true);
    expect(JSON.stringify(builder)).not.toMatch(/nightly-labs|"owner"|"repo"|"provider"/u);
  });

  it("names no other feed in any electron-builder file", () => {
    const files = readdirSync(ROOT).filter((name) => /^electron-builder.*\.ya?ml$/u.test(name));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(join(ROOT, file), "utf8");
      expect(text, file).not.toContain("nightly-labs");
      expect(text, file).not.toMatch(/^\s*publish:\s*\n\s+provider:/mu);
    }
  });

  it("keeps the product name, with its spaces", () => {
    expect(builder.productName).toBe("E6 Code 2");
  });
});

describe("artifact names have no space", () => {
  it("builds E6-Code-2-<version>-<arch>.<ext>, spelled out, not from the product name", () => {
    expect(builder.artifactName).toBe(ARTIFACT_NAME);
    expect(String(builder.artifactName)).not.toMatch(/\s|\$\{productName\}|\$\{name\}/u);
  });

  it("has no other artifact name that could bring the spaces back", () => {
    const text = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
    const names = [...text.matchAll(/^\s*artifactName:\s*(.+)$/gmu)].map((match) => (match[1] ?? "").trim());
    expect(names).toEqual([ARTIFACT_NAME]);
  });

  it("is what the package checks expect", () => {
    const linux = readFileSync(join(ROOT, "scripts/verify-linux-package.ts"), "utf8");
    expect(linux).toContain(`E6-Code-2-${D}{packageJson.version}-`);
    expect(linux).not.toContain(`E6 Code 2-${D}{packageJson.version}-`);
  });
});
