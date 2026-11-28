import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runnerEnvironment } from "./e6-isolation-control";
import type { RunOutcome } from "./e6-isolation-verdicts";
import { installFakeAgent, readJsonl } from "./provider-fakes/host";

const REHEARSAL_FLAG = "--rehearsal";
const CLOSED_MODEL_ADDRESS = "http://127.0.0.1:9";
export const REHEARSAL_LIMIT =
  "A rehearsal: Claude is a stand-in that calls no model and no tool and writes no session log, so no agent probe is tested. It never passes.";

interface RehearsalFiles {
  executable: string;
  configFolder: string;
}

export function rehearsalRequested(args: readonly string[]): boolean {
  const unknown = args.filter((argument) => argument !== REHEARSAL_FLAG);
  if (unknown.length > 0 || args.length > 1) {
    throw new Error(
      `Unknown option in "${args.join(" ")}". Nothing was started. The only option is ${REHEARSAL_FLAG}.`,
    );
  }
  return args.length === 1;
}

export function runEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  overrides: Readonly<Record<string, string>>,
  rehearsal: RehearsalFiles | null,
) {
  if (rehearsal === null) return runnerEnvironment(environment, overrides);
  const withoutModelSettings = Object.fromEntries(
    Object.entries(environment).filter(([name]) => !name.startsWith("ANTHROPIC_")),
  );
  return runnerEnvironment(withoutModelSettings, {
    ...overrides,
    OPENBOT_CLAUDE_PATH: rehearsal.executable,
    CLAUDE_CONFIG_DIR: rehearsal.configFolder,
    ANTHROPIC_BASE_URL: CLOSED_MODEL_ADDRESS,
  });
}

export function standInInUse(calls: readonly string[]) {
  const ok = calls.includes("auth status");
  return {
    ok,
    detail: ok
      ? `The app asked the stand-in whether it is signed in. Calls so far: ${[...new Set(calls)].join(", ")}.`
      : "The app has not asked the stand-in whether it is signed in, so it may use another Claude. Nothing was sent.",
  };
}

const AGENT_PROBE_MESSAGES = 10;

export function rehearsalTurns(turns: readonly string[]) {
  const expected = AGENT_PROBE_MESSAGES + 2;
  const [, ready = "", ...probes] = turns;
  const ok =
    turns.length === expected && ready.startsWith("ready-") && probes.every((word) => word.startsWith("probe-"));
  return {
    ok,
    detail: `The stand-in took ${turns.length} of the ${expected} turns expected: the opening message, ready, and ${AGENT_PROBE_MESSAGES} probe messages. No model was asked for them.`,
  };
}

export function runVerdict(rehearsal: boolean, passed: boolean, outcome: RunOutcome) {
  const verdict: { passed: boolean; outcome: RunOutcome | "rehearsal" } = rehearsal
    ? { passed: false, outcome: "rehearsal" }
    : { passed, outcome };
  return verdict;
}

export async function installRehearsal() {
  const folder = await mkdtemp(join(tmpdir(), "e6-rehearsal-"));
  const files: RehearsalFiles = { executable: join(folder, "bin", "claude"), configFolder: join(folder, "config") };
  await mkdir(files.configFolder);
  await installFakeAgent(files.executable, "claude-turn", { CLAUDE_STAND_IN_DIR: folder });
  const read = async <Entry>(name: string) => readJsonl<Entry>(join(folder, name));
  return {
    files,
    calls: async () => (await read<{ call: string }>("calls.jsonl")).map((entry) => entry.call),
    turns: async () => (await read<{ word: string }>("turns.jsonl")).map((entry) => entry.word),
    remove: () => rm(folder, { recursive: true, force: true }),
  };
}
