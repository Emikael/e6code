import { createHash } from "node:crypto";

export const MIGRATIONS_DIR = "src/backend/migrations";

const FIRST_VERSION = 8;
const UNFROZEN_FILES: ReadonlySet<string> = new Set(["registry.ts", "migration.ts"]);
const NOT_MIGRATIONS: ReadonlySet<string> = new Set([...UNFROZEN_FILES, "runtime-values.ts"]);
const ALLOWED_IMPORTS: ReadonlySet<string> = new Set(["@openbot/logging", "./runtime-values"]);
const TYPE_ONLY_IMPORTS: ReadonlySet<string> = new Set(["./migration"]);

const MIGRATION_FILE = /^(\d{4})-([a-z0-9]+(?:-[a-z0-9]+)*)\.ts$/;
const MIGRATION_DECLARATION = "export const migration: OpenBotMigration = {";
const SHA_256 = /^[0-9a-f]{64}$/;

export interface ReleasedMigrations {
  readonly files: ReadonlyMap<string, string>;
}

const digest = (content: string) => createHash("sha256").update(content).digest("hex");

export function migrationBaseline(current: ReadonlyMap<string, string>): ReleasedMigrations {
  const files = [...current]
    .filter(([file]) => !UNFROZEN_FILES.has(file))
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([file, content]) => [file, digest(content)] as const);
  return { files: new Map(files) };
}

export function serializeMigrationBaseline(baseline: ReleasedMigrations): string {
  return `${JSON.stringify({ files: Object.fromEntries(baseline.files) }, null, 2)}\n`;
}

export function parseMigrationBaseline(text: string): ReleasedMigrations | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const listed = value instanceof Object && "files" in value ? value.files : null;
  if (!(listed instanceof Object)) return null;
  const files = new Map<string, string>();
  for (const [file, hash] of Object.entries(listed)) {
    if (typeof hash !== "string" || !SHA_256.test(hash)) return null;
    files.set(file, hash);
  }
  return files.size > 0 ? { files } : null;
}

function fileVersion(file: string): number {
  return Number(MIGRATION_FILE.exec(file)?.[1] ?? 0);
}

function declaredField(content: string, pattern: RegExp): string | undefined {
  const start = content.indexOf(MIGRATION_DECLARATION);
  return start === -1 ? undefined : pattern.exec(content.slice(start))?.[1];
}

export function frozenMigrationProblems(current: ReadonlyMap<string, string>, released: ReleasedMigrations): string[] {
  const problems: string[] = [];
  const releasedNewest = Math.max(0, ...[...released.files.keys()].map(fileVersion));

  for (const [file, hash] of released.files) {
    if (UNFROZEN_FILES.has(file)) continue;
    const now = current.get(file);
    if (now === undefined) {
      problems.push(`${file}: the baseline has this file, and it is gone or renamed. Restore it.`);
    } else if (digest(now) !== hash) {
      problems.push(`${file}: changed since the baseline. Restore it, and fix the bug in a new migration.`);
    }
  }

  const migrations: { file: string; version: number; name: string }[] = [];
  for (const [file, content] of current) {
    if (NOT_MIGRATIONS.has(file)) continue;
    const match = MIGRATION_FILE.exec(file);
    if (!match) {
      problems.push(`${file}: not a migration file name. Use <4-digit version>-<kebab-case name>.ts.`);
      continue;
    }
    const version = Number(match[1]);
    const name = match[2] ?? "";
    migrations.push({ file, version, name });

    if (declaredField(content, /^\s*version: (\d+),$/m) !== String(version)) {
      problems.push(`${file}: declares no \`version: ${version},\` in \`${MIGRATION_DECLARATION}\`.`);
    }
    if (declaredField(content, /^\s*name: "([^"]*)",$/m) !== name) {
      problems.push(`${file}: declares no \`name: "${name}",\` in \`${MIGRATION_DECLARATION}\`.`);
    }
    if (version <= releasedNewest && !released.files.has(file)) {
      problems.push(`${file}: version ${version} is released. Use version ${releasedNewest + 1} or above.`);
    }
    for (const [, keyword = "", from = "", bare = ""] of content.matchAll(
      /^(import\s+type\b|import|export)\b[^;]*?\bfrom\s+"([^"]+)"|^import\s+"([^"]+)"/gm,
    )) {
      const source = from || bare;
      const earlier = `${source.slice(2)}.ts`;
      const allowed =
        source.startsWith("node:") ||
        ALLOWED_IMPORTS.has(source) ||
        (TYPE_ONLY_IMPORTS.has(source) && /^import\s+type\b/.test(keyword)) ||
        (source.startsWith("./") && fileVersion(earlier) > 0 && fileVersion(earlier) < version && current.has(earlier));
      if (!allowed) {
        problems.push(
          `${file}: imports "${source}". A frozen migration imports only node:*, @openbot/logging, ./runtime-values, earlier migrations and types from ./migration; copy other code into the file.`,
        );
      }
    }
  }

  migrations.sort((left, right) => left.version - right.version || left.file.localeCompare(right.file));
  const names = new Set<string>();
  migrations.forEach((migration, index) => {
    const expected = FIRST_VERSION + index;
    if (migration.version !== expected) {
      problems.push(
        `${migration.file}: expected version ${expected}. Versions start at ${FIRST_VERSION} and have no gaps or repeats.`,
      );
    }
    if (names.has(migration.name)) {
      problems.push(`${migration.file}: another migration has the name "${migration.name}".`);
    }
    names.add(migration.name);
  });

  const registry = current.get("registry.ts") ?? "";
  const imported = [...registry.matchAll(/from "\.\/(\d{4}-[a-z0-9-]+)"/g)].map((match) => `${match[1]}.ts`);
  const listed = /MIGRATIONS[^=]*=\s*\[([^\]]*)\]/.exec(registry)?.[1]?.match(/\bmigration\d{4}\b/g) ?? [];
  if (imported.join() !== migrations.map((migration) => migration.file).join()) {
    problems.push("registry.ts: must import each migration file once, in version order.");
  }
  if (listed.join() !== migrations.map((migration) => `migration${migration.file.slice(0, 4)}`).join()) {
    problems.push("registry.ts: MIGRATIONS must list each migration once, in version order.");
  }

  return problems;
}
