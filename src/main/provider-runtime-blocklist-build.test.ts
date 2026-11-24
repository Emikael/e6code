import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { build } from "vite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { blockedVersionsFromModules } from "./provider-runtime-releases";

const SOURCE_FILE = "provider-runtime-blocklist-source.ts";
const BLOCKLIST_FILE = "provider-runtime-blocklist.json";
const SOURCE = join(import.meta.dirname, SOURCE_FILE);
const REAL_BLOCKLIST = join(import.meta.dirname, "..", "..", BLOCKLIST_FILE);

async function bundledModules(project: string): Promise<DynamicRecord> {
  writeFileSync(
    join(project, "entry.ts"),
    `import { bundledBlocklistModules } from "./src/main/provider-runtime-blocklist-source";\nexport const modules = bundledBlocklistModules();\n`,
  );
  const result = await build({
    root: project,
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      minify: false,
      lib: { entry: join(project, "entry.ts"), formats: ["es"], fileName: "entry" },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const chunk = outputs.flatMap((output) => ("output" in output ? output.output : [])).find((o) => o.type === "chunk");
  if (chunk?.type !== "chunk") throw new Error("The build produced no chunk.");
  const file = join(project, "entry.built.mjs");
  writeFileSync(file, chunk.code);
  const loaded = await import(/* @vite-ignore */ pathToFileURL(file).href);
  if (!isDynamicRecord(loaded) || !isDynamicRecord(loaded.modules)) throw new Error("The built entry has no modules.");
  return loaded.modules;
}

describe("the blocklist as the build bundles it", () => {
  let project = "";

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "e6-blocklist-build-"));
    mkdirSync(join(project, "src", "main"), { recursive: true });
    copyFileSync(SOURCE, join(project, "src", "main", SOURCE_FILE));
  });

  afterEach(() => {
    rmSync(project, { recursive: true, force: true });
  });

  it("builds when the file is absent, and the list is empty", async () => {
    const modules = await bundledModules(project);
    expect(Object.keys(modules)).toEqual([]);
    const blocked = await Effect.runPromise(blockedVersionsFromModules(modules));
    expect(blocked.size).toBe(0);
  });

  it("takes the list from the file when it is present", async () => {
    copyFileSync(REAL_BLOCKLIST, join(project, BLOCKLIST_FILE));
    const blocked = await Effect.runPromise(blockedVersionsFromModules(await bundledModules(project)));
    expect(blocked.get("opencode")).toEqual(new Set(["2.3.0", "2.3.1", "2.3.2"]));
  });

  it("refuses a file of the wrong shape instead of guessing", async () => {
    writeFileSync(join(project, BLOCKLIST_FILE), JSON.stringify({ schemaVersion: 2, blocked: {} }));
    const modules = await bundledModules(project);
    await expect(Effect.runPromise(blockedVersionsFromModules(modules))).rejects.toBeDefined();
  });

  it("refuses a file that is not JSON: the build stops, so nothing ships with it", async () => {
    writeFileSync(join(project, BLOCKLIST_FILE), "{ not json");
    await expect(bundledModules(project)).rejects.toBeDefined();
  });

  it("keeps the real file in the repository valid", () => {
    expect(JSON.parse(readFileSync(REAL_BLOCKLIST, "utf8"))).toMatchObject({ schemaVersion: 1 });
  });
});
