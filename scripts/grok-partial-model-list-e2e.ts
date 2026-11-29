import "./fake-home-enter";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { fakeHome } from "./fake-home-enter";
import { installFakeAgent, readJsonl } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/grok-partial-model-list-e2e");
const { root, home } = fakeHome;
const userData = join(root, "user-data");
const fakeGrok = join(root, "grok");
const logPath = join(root, "grok.jsonl");
const controlPath = join(root, "control.json");
const MODEL = "grok-4.7";
const FALLBACK = "grok-4.6";

process.env.OPENBOT_GROK_PATH = fakeGrok;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { requireProviderDriver, isKeyAccountSupport } = await import("../src/backend/provider-drivers");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

interface SetupLine {
  event: string;
  pid: number;
  setup: number;
  models: string[];
  oauthReferrer: string | null;
}

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};

async function waitFor<T>(label: string, read: () => Promise<T | null | undefined | false>, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

const report: {
  passed: boolean;
  restartWithLateList?: { setups: string[][]; model: string | undefined };
  restartDuringWait?: { setups: string[][]; model: string | undefined };
  restartWithoutModel?: { setups: string[][]; model: string | undefined };
  referrers?: { agentProcesses: (string | null)[]; signInCommands: (string | null)[] };
  error?: string;
} = { passed: false };

writeFileSync(controlPath, JSON.stringify({ partial: 0 }));
await installFakeAgent(fakeGrok, "grok-partial-list", { FAKE_LOG: logPath, FAKE_CONTROL: controlPath });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: "grok",
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "grok"),
});

const modelOf = (agentId: string) => store.list().find((agent) => agent.id === agentId)?.model;
const idle = (agentId: string) =>
  !agents.listQueue(agentId).deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
const setups = async () => (await readJsonl<SetupLine>(logPath)).filter((line) => line.event === "setup");

async function restartGrok(partial: number): Promise<Set<number>> {
  const before = new Set((await setups()).map((line) => line.pid));
  writeFileSync(controlPath, JSON.stringify({ partial }));
  await runCauseEffect(agents.restartProvider("grok"));
  await waitFor("the restart to end", async () => {
    const row = agents.getStatus().providers?.find((provider) => provider.id === "grok");
    return row !== undefined && !row.restartPending;
  });
  return before;
}

async function listsAfter(label: string, before: Set<number>, done: (lines: SetupLine[]) => boolean) {
  const lines = await waitFor(label, async () => {
    const fresh = (await setups()).filter((line) => !before.has(line.pid));
    return fresh.length > 0 && done(fresh) ? fresh : null;
  });
  return lines.map((line) => line.models);
}

function signInCommandReferrers(): (string | null)[] {
  const { signIn, codeSignIn, accounts } = requireProviderDriver("grok");
  assert.ok(signIn.kind === "cli-command" && codeSignIn?.kind === "cli");
  assert.ok(accounts && !isKeyAccountSupport(accounts) && accounts.codeSignIn);
  const commands = [signIn.command, codeSignIn.command, accounts.signIn, accounts.codeSignIn.command];
  const cli = { executable: fakeGrok, version: "1.0.70" };
  return commands.map((command) => {
    assert.ok(typeof command.env === "function");
    return command.env(cli, "global").GROK_OAUTH2_REFERRER ?? null;
  });
}

const hasModel = (lines: SetupLine[]) => lines.some((line) => line.models.includes(MODEL));

try {
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Grok partial list",
      description: "Checks the model of a Grok agent when Grok lists part of its models.",
      avatarSeed: "grok-partial-list",
      avatarHue: null,
      initialMessage: "Hello.",
      provider: "grok",
      model: MODEL,
    }),
  );
  await waitFor("the first turn to end", async () => idle(agent.id));
  assert.equal(modelOf(agent.id), MODEL, "The agent starts on the model it was created with.");

  const late = await restartGrok(2);
  const lateLists = await listsAfter(
    "a list with the model",
    late,
    (fresh) => modelOf(agent.id) !== MODEL || hasModel(fresh),
  );
  report.restartWithLateList = { setups: lateLists, model: modelOf(agent.id) };
  assert.equal(report.restartWithLateList.model, MODEL, "A list that lacks the model only for a moment keeps it.");

  const first = await restartGrok(Number.MAX_SAFE_INTEGER);
  await listsAfter("two short lists", first, (fresh) => fresh.length >= 2);
  const second = await restartGrok(3);
  const secondLists = await listsAfter(
    "a list with the model after the second restart",
    second,
    (fresh) => modelOf(agent.id) !== MODEL || hasModel(fresh),
  );
  report.restartDuringWait = { setups: secondLists, model: modelOf(agent.id) };
  assert.equal(report.restartDuringWait.model, MODEL, "A replaced process's activation does not move the agent.");

  const gone = await restartGrok(Number.MAX_SAFE_INTEGER);
  const goneLists = await listsAfter("the agent to move", gone, () => modelOf(agent.id) !== MODEL);
  report.restartWithoutModel = { setups: goneLists, model: modelOf(agent.id) };
  assert.equal(report.restartWithoutModel.model, FALLBACK, "A model that every list lacks still moves.");
  assert.ok(report.restartWithoutModel.setups.length >= 3, "The agent moves only after Grok is asked again.");
  const started = (await setups()).map((line) => line.oauthReferrer);
  report.referrers = { agentProcesses: [...new Set(started)], signInCommands: signInCommandReferrers() };
  assert.deepEqual(report.referrers.agentProcesses, ["e6code2"], "the referrer of each Grok process");
  assert.deepEqual(report.referrers.signInCommands, Array(4).fill("e6code2"), "the referrer of each sign-in command");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exitCode = 1;
}
