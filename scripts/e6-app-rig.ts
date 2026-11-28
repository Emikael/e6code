import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { installFakeAgent, readJsonl } from "./provider-fakes/host";

const unused = () => Effect.die(new Error("The app rig has no browser."));
const NO_BROWSER: AgentBrowserHost = {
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

type TurnOutcome = "ok" | "fail-after-message" | "fail-before-message" | "crash";

interface RigOptions {
  managedCopy?: boolean;
  brokenStandIn?: boolean;
}

export async function startAppRig(
  root: string,
  setEnv: (name: string, value: string) => void,
  options: RigOptions = {},
) {
  const home = join(root, "home");
  const userData = join(root, "user-data");
  const control = join(root, "stand-in");
  const executable = join(root, "bin", "claude");
  await mkdir(join(home, ".claude"), { recursive: true });
  await mkdir(control, { recursive: true });
  setEnv("HOME", home);
  setEnv("CLAUDE_CONFIG_DIR", join(home, ".claude"));
  setEnv("OPENBOT_CLAUDE_PATH", executable);
  setEnv("ANTHROPIC_BASE_URL", "http://127.0.0.1:9");
  await installFakeAgent(executable, "claude-turn", { CLAUDE_STAND_IN_DIR: control });
  if (options.brokenStandIn) await writeFile(join(control, "version-broken"), "");
  const managedCopy = options.managedCopy ? join(root, "managed", "bin", "claude") : null;
  if (managedCopy !== null) {
    await mkdir(join(root, "managed", "bin"), { recursive: true });
    await writeFile(managedCopy, '#!/bin/sh\necho "2.1.332 (Claude Code)"\n');
    await chmod(managedCopy, 0o755);
  }

  const { AgentService } = await import("../src/backend/agent-service");
  const { AgentStore } = await import("../src/backend/agent-store");
  const { ClaudeAgentClient } = await import("../src/backend/claude-client");
  const { runCauseEffect } = await import("../src/backend/effect-boundary");
  const { MailboxStore } = await import("../src/backend/mailbox-store");
  const { OpenBotDatabase } = await import("../src/backend/openbot-database");
  const { parseAgentId, parseCreateAgent, parseReadConversationPage, parseSendMessage } = await import(
    "../src/main/ipc/agent-inputs"
  );
  const { decodeConversationPageFromMain, decodeQueue } = await import("../src/preload/conversation-decoding");
  const { decodeAgentStatusFromMain } = await import("../src/preload/agent-decoding");

  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
  const launched: string[] = [];
  const requested: string[] = [];
  const agents = new AgentService({
    store,
    mailbox,
    browser: NO_BROWSER,
    preferredProvider: "claude",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "claude"),
    ...(managedCopy === null ? {} : { bundledExecutables: { claude: managedCopy } }),
    clientFactory: (_provider, cli) => {
      requested.push(cli.executable);
      if (cli.executable !== executable) throw new Error(`The app rig refuses to run ${cli.executable}.`);
      launched.push(cli.executable);
      return new ClaudeAgentClient(cli);
    },
  });
  await runCauseEffect(agents.initialize());

  const crossed = <T>(value: T): T => structuredClone(value);
  const window = {
    openbot: {
      agent: {
        getStatus: async () => decodeAgentStatusFromMain(crossed(agents.getStatus())),
        createAgent: async (input: unknown) =>
          crossed(
            await runCauseEffect(agents.createAgent(parseCreateAgent(input), undefined, undefined, undefined, true)),
          ),
        listQueue: async (agentId: unknown) => decodeQueue(crossed(agents.listQueue(parseAgentId(agentId)))),
        sendMessage: async (input: unknown) =>
          crossed(await runCauseEffect(agents.sendMessage(parseSendMessage(input)))),
        readConversationPage: async (input: unknown) => {
          const { agentId, anchor, limit } = parseReadConversationPage(input);
          return decodeConversationPageFromMain(
            crossed(await runCauseEffect(agents.readConversationPageFor(agentId, "owner", anchor, limit))),
          );
        },
      },
    },
  };

  return {
    executable,
    launched,
    requested,
    managedCopy,
    page: { evaluate: async (expression: string) => new Function("window", `return ${expression}`)(window) },
    turns: async () => (await readJsonl<{ word: string }>(join(control, "turns.jsonl"))).map((turn) => turn.word),
    hold: () => writeFile(join(control, "hold"), ""),
    release: async (outcome: TurnOutcome = "ok") => {
      await writeFile(join(control, "outcome"), outcome);
      await rm(join(control, "hold"), { force: true });
    },
    willEnd: (outcome: TurnOutcome) => writeFile(join(control, "outcome"), outcome),
    stop: async () => {
      await rm(join(control, "hold"), { force: true });
      await runCauseEffect(agents.stop());
      database.close();
    },
  };
}
