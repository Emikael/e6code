import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { frozenMigrationProblems, migrationBaseline } from "./frozen-migrations";

const IMPORT_RULE =
  "A frozen migration imports only node:*, @openbot/logging, ./runtime-values, earlier migrations and types from ./migration; copy other code into the file.";

function migrationFile(version: number, name: string, imports = ""): string {
  return `${imports}import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: ${version},
  name: "${name}",
  up: (db) => db.exec("SELECT ${version}"),
};
`;
}

function folder(entries: Record<string, string>, registryFiles = Object.keys(entries).sort()): Map<string, string> {
  const ids = registryFiles.map((file) => `migration${file.slice(0, 4)}`);
  const registry = [
    ...registryFiles.map((file, index) => `import { migration as ${ids[index]} } from "./${file.slice(0, -3)}";`),
    `export const MIGRATIONS: readonly OpenBotMigration[] = [${ids.join(", ")}];`,
  ].join("\n");
  return new Map([
    ...Object.entries(entries),
    ["migration.ts", "export interface OpenBotMigration {}\n"],
    ["runtime-values.ts", "export const isString = () => true;\n"],
    ["registry.ts", registry],
  ]);
}

const RELEASED_ENTRIES = {
  "0008-baseline.ts": migrationFile(8, "baseline"),
  "0009-channels.ts": migrationFile(9, "channels"),
};
const RELEASED = migrationBaseline(folder(RELEASED_ENTRIES));

describe("frozen migrations", () => {
  it("passes a new migration with the next version, a changed registry and type, and an empty baseline", () => {
    const withNew = folder({ ...RELEASED_ENTRIES, "0010-workflows.ts": migrationFile(10, "workflows") });
    withNew.set("migration.ts", "export interface OpenBotMigration { readonly note?: string }\n");
    expect(frozenMigrationProblems(withNew, RELEASED)).toEqual([]);
    expect(frozenMigrationProblems(withNew, { files: new Map() })).toEqual([]);
  });

  it("stops an edit to a released file", () => {
    const current = folder(RELEASED_ENTRIES);
    current.set("runtime-values.ts", "export const isString = () => false;\n");
    expect(frozenMigrationProblems(current, RELEASED)).toEqual([
      "runtime-values.ts: changed since the baseline. Restore it, and fix the bug in a new migration.",
    ]);
  });

  it("stops a removed or renamed released migration", () => {
    const current = folder({
      "0008-baseline.ts": RELEASED_ENTRIES["0008-baseline.ts"],
      "0009-channel-list.ts": migrationFile(9, "channel-list"),
    });
    expect(frozenMigrationProblems(current, RELEASED)).toEqual([
      "0009-channels.ts: the baseline has this file, and it is gone or renamed. Restore it.",
      "0009-channel-list.ts: version 9 is released. Use version 10 or above.",
    ]);
  });

  it("stops a repeated version and a repeated name", () => {
    const repeated = folder({
      ...RELEASED_ENTRIES,
      "0010-channels.ts": migrationFile(10, "channels"),
      "0010-workflows.ts": migrationFile(10, "workflows"),
    });
    expect(frozenMigrationProblems(repeated, RELEASED)).toEqual([
      '0010-channels.ts: another migration has the name "channels".',
      "0010-workflows.ts: expected version 11. Versions start at 8 and have no gaps or repeats.",
    ]);
  });

  it("stops a file whose name, version or declared name do not agree", () => {
    const current = folder(
      {
        ...RELEASED_ENTRIES,
        "0010-workflows.ts": migrationFile(11, "workflow-runs"),
        "notes.ts": "export const notes = 1;\n",
      },
      ["0008-baseline.ts", "0009-channels.ts", "0010-workflows.ts"],
    );
    expect(frozenMigrationProblems(current, RELEASED)).toEqual([
      "0010-workflows.ts: declares no `version: 10,` in `export const migration: OpenBotMigration = {`.",
      '0010-workflows.ts: declares no `name: "workflows",` in `export const migration: OpenBotMigration = {`.',
      "notes.ts: not a migration file name. Use <4-digit version>-<kebab-case name>.ts.",
    ]);
  });

  it("stops an import of live code or of a later migration", () => {
    const current = folder({
      ...RELEASED_ENTRIES,
      "0010-workflows.ts": migrationFile(
        10,
        "workflows",
        'import { isString } from "@openbot/contracts/runtime-values";\nimport { later } from "./0011-sessions";\nimport { baseline } from "./0008-baseline";\nimport { helper } from "./migration";\n',
      ),
      "0011-sessions.ts": migrationFile(11, "sessions", 'import type { DatabaseSync } from "node:sqlite";\n'),
    });
    expect(frozenMigrationProblems(current, RELEASED)).toEqual([
      `0010-workflows.ts: imports "@openbot/contracts/runtime-values". ${IMPORT_RULE}`,
      `0010-workflows.ts: imports "./0011-sessions". ${IMPORT_RULE}`,
      `0010-workflows.ts: imports "./migration". ${IMPORT_RULE}`,
    ]);
  });

  it("stops a registry that misses a migration", () => {
    const entries = { ...RELEASED_ENTRIES, "0010-workflows.ts": migrationFile(10, "workflows") };
    expect(frozenMigrationProblems(folder(entries, ["0008-baseline.ts", "0009-channels.ts"]), RELEASED)).toEqual([
      "registry.ts: must import each migration file once, in version order.",
      "registry.ts: MIGRATIONS must list each migration once, in version order.",
    ]);
  });
});

const ROOT = join(import.meta.dirname, "..");
const MIGRATIONS = "src/backend/migrations";
const BASELINE = "scripts/frozen-migrations-baseline.json";
const SCRIPT = "scripts/check-frozen-migrations.ts";

describe("the migration check as CI runs it, on a copy of this folder with no git", () => {
  const copies: string[] = [];
  afterEach(() => {
    for (const copy of copies.splice(0)) rmSync(copy, { recursive: true, force: true });
  });

  function copy(): string {
    const root = mkdtempSync(join(tmpdir(), "frozen-migrations-"));
    copies.push(root);
    for (const path of [MIGRATIONS, SCRIPT, "scripts/frozen-migrations.ts", BASELINE]) {
      if (existsSync(join(ROOT, path))) cpSync(join(ROOT, path), join(root, path), { recursive: true });
    }
    if (existsSync(join(root, BASELINE))) {
      const protectedFiles = readFileSync(join(root, BASELINE), "utf8");
      for (const file of migrationsIn(root)) if (!protectedFiles.includes(`"${file}"`)) dropMigration(root, file);
    }
    return root;
  }

  const migrationsIn = (root: string) =>
    readdirSync(join(root, MIGRATIONS))
      .filter((name) => /^\d{4}-.+\.ts$/u.test(name))
      .sort();

  function dropMigration(root: string, file: string) {
    const digits = file.slice(0, 4);
    rmSync(join(root, MIGRATIONS, file));
    const registry = read(root, "registry.ts")
      .replace(`import { migration as migration${digits} } from "./${file.slice(0, -3)}";\n`, "")
      .replace(`  migration${digits},\n`, "");
    write(root, "registry.ts", registry);
  }

  function check(root: string, args: readonly string[] = [], path = process.env.PATH ?? "") {
    const result = spawnSync("bun", [SCRIPT, ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: path },
    });
    const output = `${result.stdout}${result.stderr}`;
    const problems = output
      .split("\n")
      .filter((line) => line.startsWith("- "))
      .map((line) => line.replace(`- ${MIGRATIONS}/`, ""));
    return { status: result.status, output, problems };
  }

  const read = (root: string, file: string) => readFileSync(join(root, MIGRATIONS, file), "utf8");
  const write = (root: string, file: string, content: string) => writeFileSync(join(root, MIGRATIONS, file), content);

  function newest(root: string) {
    const file = migrationsIn(root).at(-1);
    if (!file) throw new Error("The copy has no migration.");
    return { file, digits: file.slice(0, 4), version: Number(file.slice(0, 4)), name: file.slice(5, -3) };
  }

  function addMigration(root: string, file: string, content: string) {
    const digits = file.slice(0, 4);
    write(root, file, content);
    const registry = read(root, "registry.ts")
      .replace('import type { OpenBotMigration } from "./migration";', (line) => {
        return `import { migration as migration${digits} } from "./${file.slice(0, -3)}";\n${line}`;
      })
      .replace("\n];", `\n  migration${digits},\n];`);
    write(root, "registry.ts", registry);
  }

  const RELEASED_BASELINE_FILE = "0008-baseline.ts";

  it("passes the unchanged folder", () => {
    const result = check(copy());
    expect(result.output).toContain("Migrations are frozen");
    expect(result.status).toBe(0);
  });

  it("stops an edit of a protected migration", () => {
    const root = copy();
    appendFileSync(join(root, MIGRATIONS, RELEASED_BASELINE_FILE), "\nexport const planted = 1;\n");
    const result = check(root);
    expect(result.problems).toEqual([
      "0008-baseline.ts: changed since the baseline. Restore it, and fix the bug in a new migration.",
    ]);
    expect(result.status).toBe(1);
  });

  it("stops a rename of a protected migration, with its declared name and the registry updated", () => {
    const root = copy();
    const { file, digits, version, name } = newest(root);
    const renamed = `${digits}-planted-rename.ts`;
    write(root, renamed, read(root, file).replace(`name: "${name}",`, 'name: "planted-rename",'));
    rmSync(join(root, MIGRATIONS, file));
    write(
      root,
      "registry.ts",
      read(root, "registry.ts").replace(`./${file.slice(0, -3)}"`, `./${renamed.slice(0, -3)}"`),
    );
    const result = check(root);
    expect(result.problems).toEqual([
      `${file}: the baseline has this file, and it is gone or renamed. Restore it.`,
      `${renamed}: version ${version} is released. Use version ${version + 1} or above.`,
    ]);
    expect(result.status).toBe(1);
  });

  it("stops a removal of a protected migration, with its registry lines", () => {
    const root = copy();
    const { file } = newest(root);
    dropMigration(root, file);
    const result = check(root);
    expect(result.problems).toEqual([`${file}: the baseline has this file, and it is gone or renamed. Restore it.`]);
    expect(result.status).toBe(1);
  });

  it("calls no git, so it reads no tag and contacts no remote", () => {
    const root = copy();
    const bin = join(root, "bin");
    const calls = join(root, "git-calls.log");
    mkdirSync(bin);
    writeFileSync(join(bin, "git"), `#!/bin/sh\necho "$@" >> "${calls}"\nexit 1\n`);
    chmodSync(join(bin, "git"), 0o755);
    const result = check(root, [], `${bin}${delimiter}${process.env.PATH}`);
    expect(result.status).toBe(0);
    expect(existsSync(calls)).toBe(false);
  });

  it.each([
    ["no baseline file", null],
    ["an empty baseline", '{ "files": {} }'],
    ["a baseline that is not JSON", "not json"],
    ["a baseline entry that is not a SHA-256", '{ "files": { "0008-baseline.ts": "abc" } }'],
  ])("fails with %s, instead of comparing with nothing", (_case, content) => {
    const root = copy();
    if (content === null) rmSync(join(root, BASELINE), { force: true });
    else writeFileSync(join(root, BASELINE), content);
    const result = check(root);
    expect(result.output).toContain(BASELINE);
    expect(result.status).toBe(1);
  });

  it("refuses an argument that it does not know, such as the old --tag", () => {
    const result = check(copy(), ["--tag", "v1.0.0"]);
    expect(result.output).toContain("Unknown argument: --tag");
    expect(result.status).toBe(1);
  });

  it("writes the committed baseline from the protected files, also when there is none yet", () => {
    const root = copy();
    const committed = readFileSync(join(ROOT, BASELINE), "utf8");
    expect(check(root, ["--write-baseline"]).status).toBe(0);
    expect(readFileSync(join(root, BASELINE), "utf8")).toBe(committed);
    rmSync(join(root, BASELINE));
    expect(check(root, ["--write-baseline"]).status).toBe(0);
    expect(readFileSync(join(root, BASELINE), "utf8")).toBe(committed);
  });

  it("adds a new migration on refresh, which is protected from then on", () => {
    const root = copy();
    const { version } = newest(root);
    const added = `${String(version + 1).padStart(4, "0")}-planted-new.ts`;
    addMigration(root, added, migrationFile(version + 1, "planted-new"));
    expect(check(root).status).toBe(0);
    expect(check(root, ["--write-baseline"]).status).toBe(0);
    expect(readFileSync(join(root, BASELINE), "utf8")).toContain(`"${added}"`);
    appendFileSync(join(root, MIGRATIONS, added), "\n");
    expect(check(root).problems).toEqual([
      `${added}: changed since the baseline. Restore it, and fix the bug in a new migration.`,
    ]);
  });

  it("refuses to refresh over a changed protected migration, and leaves the baseline as it was", () => {
    const root = copy();
    const before = readFileSync(join(root, BASELINE), "utf8");
    appendFileSync(join(root, MIGRATIONS, RELEASED_BASELINE_FILE), "\nexport const planted = 1;\n");
    const result = check(root, ["--write-baseline"]);
    expect(result.problems).toEqual([
      "0008-baseline.ts: changed since the baseline. Restore it, and fix the bug in a new migration.",
    ]);
    expect(result.status).toBe(1);
    expect(readFileSync(join(root, BASELINE), "utf8")).toBe(before);
  });
});
