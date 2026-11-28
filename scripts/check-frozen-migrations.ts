import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  frozenMigrationProblems,
  MIGRATIONS_DIR,
  migrationBaseline,
  parseMigrationBaseline,
  type ReleasedMigrations,
  serializeMigrationBaseline,
} from "./frozen-migrations";

const BASELINE = "scripts/frozen-migrations-baseline.json";
const WRITE_FLAG = "--write-baseline";

function fail(lines: readonly string[]): never {
  process.stderr.write(`${lines.join("\n")}\n`);
  process.exit(1);
}

function readBaseline(writing: boolean): ReleasedMigrations {
  if (!existsSync(BASELINE)) {
    if (writing) return { files: new Map() };
    fail([`${BASELINE} is missing. Restore it from git: without it, no released migration is protected.`]);
  }
  const baseline = parseMigrationBaseline(readFileSync(BASELINE, "utf8"));
  if (!baseline) fail([`${BASELINE} is not a list of file names with their SHA-256. Restore it from git.`]);
  return baseline;
}

const args = process.argv.slice(2);
const unknownArgs = args.filter((argument) => argument !== WRITE_FLAG);
if (unknownArgs.length > 0) fail([`Unknown argument: ${unknownArgs.join(" ")}`, `The only argument is ${WRITE_FLAG}.`]);
const writing = args.includes(WRITE_FLAG);

const released = readBaseline(writing);
const current = new Map(
  readdirSync(MIGRATIONS_DIR).map((file) => [file, readFileSync(join(MIGRATIONS_DIR, file), "utf8")]),
);

const problems = frozenMigrationProblems(current, released);
if (problems.length > 0) {
  fail([
    `These migrations break the frozen-migration rules (compared with ${BASELINE}):`,
    ...problems.map((problem) => `- ${MIGRATIONS_DIR}/${problem}`),
    "",
    ...(writing ? ["The baseline was not written. A refresh only adds new files."] : []),
    "See src/backend/AGENTS.md#frozen-migrations.",
  ]);
}

const next = migrationBaseline(current);
const added = next.files.size - released.files.size;
if (writing) {
  writeFileSync(BASELINE, serializeMigrationBaseline(next));
  process.stdout.write(`Wrote ${next.files.size} files to ${BASELINE}, ${added} of them new.\n`);
} else {
  process.stdout.write(`Migrations are frozen: ${released.files.size} files match ${BASELINE}, ${added} newer.\n`);
}
