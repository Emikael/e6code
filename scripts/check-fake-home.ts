import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { helperUseProblems, runtimeHomeWrites, usesHelper, type WriteForm } from "./fake-home-scan";

const REPOSITORY = resolve(import.meta.dirname, "..");
const OUT = join(REPOSITORY, ".openbot-build/check-fake-home");

const GROK_LIVE =
  "A live run with the real Grok sign-in: grok-live-harness copies the sign-in file from the real home, so the script must start there. It replaces process.env only to give the Grok CLI a temp HOME. Its own process keeps the real home.";

const EXCEPTIONS: Readonly<Record<string, { writes: Partial<Record<WriteForm, number>>; reason: string }>> = {
  "scripts/e6-isolation-e2e.ts": {
    writes: {},
    reason:
      "Runs in the real home on purpose: it proves that the development app cannot reach the installed OpenBot's data under that home. It changes no HOME.",
  },
  "scripts/grok-agent-smoke.ts": { writes: { "replaces process.env": 3 }, reason: GROK_LIVE },
  "scripts/grok-media-smoke.ts": { writes: { "replaces process.env": 3 }, reason: GROK_LIVE },
  "scripts/grok-prompt-settings-bench.ts": { writes: { "replaces process.env": 2 }, reason: GROK_LIVE },
  "scripts/stripe-flows-e2e.ts": {
    writes: { "assigns a computed variable name": 1 },
    reason:
      "A run against Stripe's test mode that loads the shared development variables. It sets only names that are not set yet, and HOME is always set, so HOME never changes.",
  },
  "scripts/hermes-prompt-settings-bench.ts": {
    writes: { "copies into process.env": 1 },
    reason:
      "A live bench on the user's own Hermes install: it makes a temporary profile there on purpose, so it runs in the real home. It copies in the Hermes tool variables, not HOME.",
  },
};

const KNOWN_LIMITS: readonly string[] = [
  "The check sees only what a script does to its own environment, so it cannot list every use of the real home. For example, home-agent-skills-e2e.ts starts the real Claude with the real home that its own launcher passes in OPENBOT_REAL_HOME. It never changes HOME while it runs, so the check does not see this use.",
];

const sources = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
  cwd: REPOSITORY,
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
})
  .split("\0")
  .filter((path) => /(^|\/)(scripts|tools)\//u.test(path) && /\.[cm]?[jt]s$/u.test(path))
  .filter((path) => !/\.(test|spec|d)\.[cm]?[jt]s$/u.test(path));

const problems: string[] = [];
const seen = new Set<string>();
let usingHelper = 0;
for (const path of sources) {
  let source: string;
  try {
    source = readFileSync(join(REPOSITORY, path), "utf8");
  } catch {
    continue;
  }
  if (usesHelper(source, path)) usingHelper += 1;
  for (const problem of helperUseProblems(source, path)) problems.push(`${path}: ${problem}`);
  const writes = runtimeHomeWrites(source, path);
  const exception = EXCEPTIONS[path];
  if (!exception) {
    for (const write of writes) problems.push(`${path}:${write.line} ${write.form} while it runs`);
    continue;
  }
  seen.add(path);
  const found: Partial<Record<WriteForm, number>> = {};
  for (const write of writes) found[write.form] = (found[write.form] ?? 0) + 1;
  const sorted = (counts: Partial<Record<WriteForm, number>>) => JSON.stringify(Object.entries(counts).sort());
  if (sorted(found) !== sorted(exception.writes))
    problems.push(`${path}: its exception allows ${sorted(exception.writes)}, the file has ${sorted(found)}`);
}
for (const path of Object.keys(EXCEPTIONS))
  if (!seen.has(path)) problems.push(`${path}: the exception names a file that is not there`);

mkdirSync(OUT, { recursive: true });
writeFileSync(
  join(OUT, "report.json"),
  `${JSON.stringify({ passed: problems.length === 0, scanned: sources.length, usingHelper, exceptions: EXCEPTIONS, knownLimits: KNOWN_LIMITS, problems }, null, 2)}\n`,
);
for (const problem of problems) process.stdout.write(`${problem}\n`);
process.stdout.write(
  problems.length === 0
    ? `No script changes HOME while it runs: ${sources.length} files, ${usingHelper} use the helper, ${Object.keys(EXCEPTIONS).length} listed exceptions.\n`
    : `${problems.length} problems in ${sources.length} files. A script that needs a made-up home imports "./fake-home-enter" as its first line (scripts/fake-home-enter.ts). Report: ${join(OUT, "report.json")}\n`,
);
if (problems.length > 0) process.exitCode = 1;
