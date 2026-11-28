import { type Dirent, lstatSync, readdirSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { USER_DATA_DIRECTORY_ENV } from "./dev-services";
import { type FreshProfileCleanup, reserveFreshProfile } from "./e6-fresh-profile";
import { type ProcessRow, runnerEnvironment } from "./e6-isolation-control";
import type { RunOutcome } from "./e6-isolation-verdicts";
import { installFakeAgent, readJsonl } from "./provider-fakes/host";

const REHEARSAL_FLAG = "--rehearsal";
const CLOSED_MODEL_ADDRESS = "http://127.0.0.1:9";
const STAND_IN_VERSION = "9999.0.0";
const STAND_IN_EMAIL = "stand-in@example.invalid";
export const REHEARSAL_LIMITS: string[] = [
  "A rehearsal: Claude is a stand-in that calls no model and no tool and writes no session log, so no agent probe is tested. It never passes.",
  "A rehearsal does not restrict the network, and its closed ANTHROPIC address is not a barrier. Only Claude is replaced: the app and other providers' programs can reach their servers. In run 2, besides claude, outside hosts were reached by Electron, codex, opencode, node, uv, python, git and ssh.",
  "The rehearsal's new profile is not seeded and its setup is not completed, unlike the paid runs' profile. The app then also starts tool-runtime downloads. What else differs has not been checked.",
  "That the app can run only the stand-in rests on its command line, environment, download folder and own Claude status, read before each send. The process samples taken during the run can miss a short-lived program.",
];

interface RehearsalLaunch {
  executable: string;
  configFolder: string;
  profile: { userDataDir: string; env: Readonly<Record<string, string>> };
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
  rehearsal: RehearsalLaunch | null,
) {
  const inherited = Object.entries(environment).filter(([name]) => name !== USER_DATA_DIRECTORY_ENV);
  if (rehearsal === null) return runnerEnvironment(Object.fromEntries(inherited), overrides);
  const withoutModelSettings = Object.fromEntries(inherited.filter(([name]) => !name.startsWith("ANTHROPIC_")));
  return runnerEnvironment(withoutModelSettings, {
    ...overrides,
    ...rehearsal.profile.env,
    [USER_DATA_DIRECTORY_ENV]: rehearsal.profile.userDataDir,
    OPENBOT_CLAUDE_PATH: rehearsal.executable,
    CLAUDE_CONFIG_DIR: rehearsal.configFolder,
    ANTHROPIC_BASE_URL: CLOSED_MODEL_ADDRESS,
  });
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export function claudeCopies(userDataDir: string): string[] | "unreadable" {
  const runtimes = join(userDataDir, "provider-runtimes");
  const downloads = join(runtimes, "claude");
  try {
    for (const folder of [runtimes, downloads]) {
      if (!lstatSync(folder).isDirectory()) return "unreadable";
    }
    const entries: Dirent[] = readdirSync(downloads, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => !entry.isDirectory()).map((entry) => entry.name);
  } catch (error) {
    return isMissing(error) ? [] : "unreadable";
  }
}

export function startBarrier(userDataDir: string) {
  const copies = claudeCopies(userDataDir);
  if (copies === "unreadable") {
    return { ok: false, detail: "The app's Claude download folder cannot be read. Nothing was started." };
  }
  return copies.length === 0
    ? { ok: true, detail: "No Claude is in the folder that the app would download it to." }
    : {
        ok: false,
        detail: `A Claude copy is in the app's download folder (${copies.length} files), so the app could run it. Nothing was started.`,
      };
}

export const CLAUDE_STATUS_EXPRESSION = "window.openbot.agent.getStatus()";

export function claudeStatus(value: unknown) {
  const providers = isDynamicRecord(value) && Array.isArray(value.providers) ? value.providers : [];
  const claude = providers.find((provider) => isDynamicRecord(provider) && provider.id === "claude");
  if (!isDynamicRecord(claude)) return null;
  const text = (field: unknown) => (typeof field === "string" ? field : null);
  return { version: text(claude.version), cliSource: text(claude.cliSource), email: text(claude.email) };
}

interface BindingEvidence {
  appCommand: string | null;
  appHasStandInVariable: boolean;
  copies: string[] | "unreadable";
  claude: ReturnType<typeof claudeStatus>;
}

export function rehearsalBinding(evidence: BindingEvidence, userDataDir: string) {
  const profileSwitch = `--user-data-dir=${userDataDir}`;
  const { appCommand, copies, claude } = evidence;
  const carriesProfile =
    appCommand !== null && (appCommand.endsWith(profileSwitch) || appCommand.includes(`${profileSwitch} --`));
  const reportsStandIn =
    claude?.version === STAND_IN_VERSION && claude.cliSource === "system" && claude.email === STAND_IN_EMAIL;
  const reasons = [
    ...(carriesProfile ? [] : ["the app's command line does not carry the rehearsal profile folder"]),
    ...(evidence.appHasStandInVariable ? [] : ["the app's environment does not name the stand-in as Claude"]),
    ...(copies === "unreadable" ? ["the app's Claude download folder cannot be read"] : []),
    ...(copies !== "unreadable" && copies.length > 0 ? ["a Claude copy is in the app's download folder"] : []),
    ...(reportsStandIn
      ? []
      : [
          `the app does not report the stand-in as its Claude (version ${claude?.version ?? "none"}, source ${claude?.cliSource ?? "none"})`,
        ]),
  ];
  return reasons.length === 0
    ? {
        ok: true,
        detail: `The app runs with the rehearsal profile, names the stand-in as Claude, has no downloaded copy and reports the stand-in's version ${STAND_IN_VERSION} from the configured path.`,
      }
    : {
        ok: false,
        detail: `The stand-in is not proven to be the only Claude: ${reasons.join("; ")}. Nothing was sent.`,
      };
}

export function standInProof(
  reads: {
    appPid: () => Promise<number | null>;
    processes: () => readonly ProcessRow[];
    environmentHas: (pid: number, needle: string) => boolean;
    copies: () => string[] | "unreadable";
    status: () => Promise<{ ok: true; value: unknown } | { ok: false; text: string }>;
  },
  launch: RehearsalLaunch,
) {
  return async () => {
    const pid = await reads.appPid();
    const app = pid === null ? undefined : reads.processes().find((row) => row.pid === pid);
    const status = await reads.status();
    return rehearsalBinding(
      {
        appCommand: app?.command ?? null,
        appHasStandInVariable:
          app !== undefined && reads.environmentHas(app.pid, `OPENBOT_CLAUDE_PATH=${launch.executable}`),
        copies: reads.copies(),
        claude: status.ok ? claudeStatus(status.value) : null,
      },
      launch.profile.userDataDir,
    );
  };
}

const SENDING_CALL = /\.agent\.(?:sendMessage|createAgent)\(/u;

export function guardedPage<Result>(
  page: { evaluate: (expression: string) => Promise<Result> },
  proof: () => Promise<{ ok: boolean; detail: string }>,
) {
  return {
    evaluate: async (expression: string): Promise<Result> => {
      if (SENDING_CALL.test(expression)) {
        const checked = await proof();
        if (!checked.ok) throw new Error(checked.detail);
      }
      return page.evaluate(expression);
    },
  };
}

const OTHER_CLAUDE = /(?:^|\/)claude(?:\.exe)?(?:\s|$)|\/provider-runtimes\/claude\/|claude-agent-sdk-[a-z0-9-]+\//u;

export function otherClaudePrograms(commands: Readonly<Record<number, string>>, standIn: string): string[] {
  return Object.values(commands).filter((command) =>
    OTHER_CLAUDE.test(command.split(`/private${standIn}`).join("stand-in").split(standIn).join("stand-in")),
  );
}

export function rehearsalAfter(copies: string[] | "unreadable", others: readonly string[]) {
  const downloads =
    copies === "unreadable"
      ? "The app's Claude download folder cannot be read."
      : `${copies.length} files in the app's Claude download folder after the run.`;
  return {
    ok: copies !== "unreadable" && copies.length === 0 && others.length === 0,
    detail: `${downloads} ${others.length} sampled processes ran another Claude program.`,
  };
}

const AGENT_ID = /^agent-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export function removeRehearsalWorkspace(input: {
  home: string;
  agentId: string | null;
  existedBefore: readonly string[] | null;
  state: FreshProfileCleanup;
}) {
  const { home, agentId, existedBefore, state } = input;
  const keep = (reason: string) => ({
    removed: false,
    left: true,
    detail: `The agent folder under ~/E6 may be left: ${reason}.`,
  });
  if (!state.ownershipEstablished) return keep("ownership of the app was never established");
  if (!state.stopSucceeded) return keep("the app stop did not succeed");
  if (!state.survivorsClear) return keep("some of the app's processes still run");
  if (agentId === null || !AGENT_ID.test(agentId)) return keep("no agent id of this run is known");
  if (existedBefore === null || existedBefore.includes(agentId)) {
    return keep("it is not proven that this run made it");
  }
  const parents = [join(home, "E6"), join(home, "E6", "Agents")];
  const folder = join(home, "E6", "Agents", agentId);
  try {
    if (![...parents, folder].every((path) => lstatSync(path).isDirectory())) {
      return keep("it or a folder above it is not a plain folder");
    }
  } catch (error) {
    return isMissing(error)
      ? { removed: false, left: false, detail: "The rehearsal agent left no folder." }
      : keep("it cannot be read");
  }
  rmSync(folder, { recursive: true, force: true });
  return { removed: true, left: false, detail: `Removed the rehearsal agent's folder ${agentId}.` };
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

export async function installRehearsal(projectRoot: string, runId: string, appDataRoot: string) {
  const folder = await mkdtemp(join(tmpdir(), "e6-rehearsal-"));
  const configFolder = join(folder, "config");
  await mkdir(configFolder);
  const executable = join(folder, "bin", "claude");
  await installFakeAgent(executable, "claude-turn", { CLAUDE_STAND_IN_DIR: folder });
  const profile = reserveFreshProfile(projectRoot, runId, appDataRoot);
  const files: RehearsalLaunch = { executable, configFolder, profile };
  return {
    files,
    profile,
    turns: async () => (await readJsonl<{ word: string }>(join(folder, "turns.jsonl"))).map((entry) => entry.word),
    remove: () => rm(folder, { recursive: true, force: true }),
  };
}
