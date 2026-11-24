import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CENTRAL_SERVICES_AVAILABLE } from "./central-services-policy";

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [path] : [];
  });
}

const ROOT = join(import.meta.dirname, "..");

describe("the central services switch", () => {
  it("is off", () => {
    expect(CENTRAL_SERVICES_AVAILABLE).toBe(false);
  });

  it("is defined in one place only", () => {
    const definers = sources(ROOT).filter((file) =>
      /export const CENTRAL_SERVICES_AVAILABLE\s*=/u.test(readFileSync(file, "utf8")),
    );
    expect(definers.map((file) => file.slice(ROOT.length + 1))).toEqual(["main/central-services-policy.ts"]);
  });

  it("is not read from the environment", () => {
    const source = readFileSync(join(import.meta.dirname, "central-services-policy.ts"), "utf8");
    expect(source).not.toMatch(/process\.env|import\.meta\.env/u);
  });

  it("is never turned back on from src: the test seam is passed from tests only", () => {
    const users = sources(ROOT).filter((file) =>
      /\bcentralServicesAvailable\s*:(?!\s*boolean\b)/u.test(readFileSync(file, "utf8")),
    );
    expect(users.map((file) => file.slice(ROOT.length + 1)).sort()).toEqual([]);
  });
});
