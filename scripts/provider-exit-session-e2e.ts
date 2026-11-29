import "./fake-home-enter";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { AGENT_PROVIDERS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { fakeHome } from "./fake-home-enter";

const OUT = resolve(import.meta.dirname, "../.openbot-build/provider-exit-session-e2e");
const { root, home } = fakeHome;
const userData = join(root, "user-data");
const logPath = join(root, "protocol.jsonl");
const fakeCodex = join(root, "codex");
const fakeOpenCode = join(root, "opencode");
const fakeDriver = join(root, "cua-driver");
const driverRoot = await mkdtemp("/tmp/openbot-cua-");
const driverCheckLog = join(root, "driver-permission-check.txt");
const PROVIDER = process.env.PROBE_PROVIDER === "opencode" ? "opencode" : "codex";

process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
process.env.OPENBOT_FAKE_CODEX_LOG = logPath;
process.env.OPENBOT_OPENCODE_PATH = fakeOpenCode;
const APP_VERSION: string = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8")).version;
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { CuaDriverRuntime } = await import("../src/main/cua-driver-runtime");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");

const FAKE_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.160.1\\n");
  process.exit(0);
}
const log = (entry) => fs.appendFileSync(process.env.OPENBOT_FAKE_CODEX_LOG, JSON.stringify({ pid: process.pid, ...entry }) + "\\n");
log({ start: true });
const config = { config: { mcp_servers: {} }, layers: [{ name: { type: "user", file: "/fake/.codex/config.toml", profile: null }, version: "1", config: { mcp_servers: {} } }] };
let buffer = "";
let turns = 0;
let apiKeyLogin = false;
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});
const write = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answer = (message) => {
  const params = message.params || {};
  switch (message.method) {
    case "initialize": return write({ id: message.id, result: {} });
    case "account/login/start":
      apiKeyLogin = params.type === "apiKey";
      return write({ id: message.id, result: { type: "apiKey" } });
    case "account/read": return write({ id: message.id, result: { account: apiKeyLogin ? { type: "apiKey" } : { type: "chatgpt", email: "codex@example.com" } } });
    case "account/rateLimits/read": return write({ id: message.id, result: { rateLimits: { limitId: "codex", primary: null, secondary: null }, rateLimitsByLimitId: null } });
    case "model/list": return write({ id: message.id, result: { data: [{ model: "gpt-5.5", displayName: "GPT-5.5" }] } });
    case "plugin/list": return write({ id: message.id, result: { marketplaces: [] } });
    case "config/read": return write({ id: message.id, result: config });
    case "config/batchWrite": return write({ id: message.id, result: {} });
    case "thread/start": return write({ id: message.id, result: { thread: { id: "thread-" + process.pid, turns: [] } } });
    case "thread/resume": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "thread/unsubscribe": return write({ id: message.id, result: { status: "Unsubscribed" } });
    case "thread/turns/list":
    case "thread/items/list": return write({ id: message.id, result: { data: [], nextCursor: null } });
    case "thread/read": return write({ id: message.id, result: { thread: { id: params.threadId, turns: [] } } });
    case "turn/start": {
      const turnId = "turn-" + process.pid + "-" + (++turns);
      write({ id: message.id, result: { turn: { id: turnId, status: "inProgress", items: [] } } });
      write({ method: "turn/started", params: { threadId: params.threadId, turn: { id: turnId } } });
      setTimeout(() => {
        const item = { type: "agentMessage", id: "message-" + turnId, text: "Done.", phase: "final_answer" };
        write({ method: "item/completed", params: { threadId: params.threadId, turnId, item } });
        write({ method: "turn/completed", params: { threadId: params.threadId, turn: { id: turnId, status: "completed" } } });
      }, 50);
      return;
    }
    default:
      return write({ id: message.id, error: { code: -32601, message: "Method not found: " + message.method } });
  }
};
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (line) {
      const message = JSON.parse(line);
      const clientInfo = message.method === "initialize" ? (message.params || {}).clientInfo : undefined;
      log({ method: message.method ?? null, threadId: (message.params || {}).threadId ?? null, clientInfo });
      if (message.method && message.id !== undefined) answer(message);
    }
    newline = buffer.indexOf("\\n");
  }
});
`;

const FAKE_OPENCODE = `#!/usr/bin/env node
const fs = require("node:fs");
const NL = String.fromCharCode(10);
if (process.argv.includes("--version")) { process.stdout.write("1.19.3" + NL); process.exit(0); }
const log = (entry) => fs.appendFileSync(process.env.OPENBOT_FAKE_CODEX_LOG, JSON.stringify({ pid: process.pid, ...entry }) + NL);
log({ start: true, argv: process.argv.slice(2) });
const write = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + NL);
const MODEL = "opencode/big-pickle";
const setup = (sessionId) => ({ sessionId, models: { availableModels: [{ modelId: MODEL, name: "Big Pickle" }], currentModelId: MODEL } });
function handle(message) {
  const params = message.params ?? {};
  log({ method: message.method ?? null, threadId: params.sessionId ?? null });
  if (message.id === undefined) return;
  if (message.method === "initialize")
    return write({ id: message.id, result: { protocolVersion: 1, authMethods: [], agentCapabilities: { loadSession: true, sessionCapabilities: { list: {}, resume: {} } } } });
  if (message.method === "session/new") return write({ id: message.id, result: setup("ses-" + process.pid) });
  if (message.method === "session/resume" || message.method === "session/load") return write({ id: message.id, result: setup(params.sessionId) });
  if (message.method === "session/list") return write({ id: message.id, result: { sessions: [] } });
  if (message.method === "session/prompt") {
    write({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } } } });
    return write({ id: message.id, result: { stopReason: "end_turn" } });
  }
  write({ id: message.id, result: {} });
}
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf(NL)) >= 0) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (line.trim()) handle(JSON.parse(line));
  }
});
setInterval(() => {}, 1000);
`;

const FAKE_DRIVER = `#!/usr/bin/env node
const fs = require("node:fs");
const net = require("node:net");
const socket = process.argv[process.argv.indexOf("--socket") + 1];
if (process.argv[2] === "mcp") {
  fs.appendFileSync(${JSON.stringify(driverCheckLog)}, (process.env.DO_NOT_TRACK ?? "unset") + "\\n");
  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf("\\n"); end >= 0; end = buffer.indexOf("\\n")) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (message.id === undefined) continue;
      const result =
        message.method === "initialize"
          ? { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "driver", version: "1" } }
          : { content: [], structuredContent: { screen_recording: true, accessibility: true } };
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\\n");
    }
  });
} else {
  net.createServer((connection) => connection.on("data", () => {})).listen(socket);
  process.stdin.resume();
}
`;

interface ProtocolLine {
  pid: number;
  start?: boolean;
  method?: string | null;
  threadId?: string | null;
  clientInfo?: ClientInfo;
}

interface ClientInfo {
  name: string;
  title: string;
  version: string;
}

interface DriverVariables {
  state: string;
  daemon: string[];
  permissionCheck: string[];
  agentConfig: string | null;
}

interface Report {
  passed: boolean;
  firstThread?: string;
  killedPid?: number;
  sessionAfterExit?: { externalSessionId: string; state: string } | null;
  secondTurn?: { pid: number; resumed: string | null; started: boolean; turnThread: string | null };
  driverExitAtQuit?: { announcements: number; sessionState: string | null };
  driverExitWhileRunning?: { announcements: number; sessionState: string | null };
  driverBackAfterExit?: { announcements: number; status: string };
  driverVariables?: DriverVariables;
  identity?: { runtime: ClientInfo | null; signIn: ClientInfo | null; profile: ClientInfo | null; all: string[] };
  error?: string;
}

const report: Report = { passed: false };
const TURN_METHOD = PROVIDER === "codex" ? "turn/start" : "session/prompt";
const START_METHOD = PROVIDER === "codex" ? "thread/start" : "session/new";
const RESUME_METHODS = PROVIDER === "codex" ? ["thread/resume"] : ["session/resume", "session/load"];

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

function protocol(): ProtocolLine[] {
  try {
    return readFileSync(logPath, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line): ProtocolLine => JSON.parse(line));
  } catch {
    return [];
  }
}

async function waitFor<T>(label: string, read: () => T | null | undefined | false, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}.`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
await writeFile(fakeOpenCode, FAKE_OPENCODE, { mode: 0o755 });
await writeFile(fakeDriver, FAKE_DRIVER, { mode: 0o755 });
const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({
  store,
  mailbox,
  browser,
  preferredProvider: PROVIDER,
  offProviders: AGENT_PROVIDERS.filter((provider) => provider !== PROVIDER),
});

function driverRuntime(name: string) {
  const daemon: { child: ChildProcess | null } = { child: null };
  const quit = { started: false };
  const runtime = new CuaDriverRuntime({
    executable: fakeDriver,
    endpoint: { kind: "unix-socket", directory: join(driverRoot, name) },
    supported: true,
    hostBundleId: "run.openbot.e2e",
    platform: "darwin",
    spawnProcess: (command, args, options) => {
      daemon.child = spawn(command, args, options);
      return daemon.child;
    },
    readPermissions: async () => [
      { id: "screen-recording", granted: true },
      { id: "accessibility", granted: true },
    ],
    quitting: () => quit.started,
  });
  const announced = { count: 0 };
  runtime.onMcpServerChanged(() => {
    announced.count += 1;
    void runCauseEffect(agents.notifyComputerUseChanged()).catch(() => {});
  });
  return { runtime, announced, daemon, quit };
}

async function killDaemon({ runtime, daemon }: ReturnType<typeof driverRuntime>): Promise<void> {
  let stopped = false;
  runtime.onStateChanged((state) => {
    if (state.status === "error") stopped = true;
  });
  daemon.child?.kill("SIGTERM");
  await waitFor("the runtime to see the daemon stop", () => stopped);
}

// DO_NOT_TRACK at each start of the Computer Use driver: the daemon, the app's own permission check, and the
// server settings that agents get. This runtime runs the real permission check against the stand-in.
async function driverStartVariables(): Promise<DriverVariables> {
  const daemon: string[] = [];
  const runtime = new CuaDriverRuntime({
    executable: fakeDriver,
    endpoint: { kind: "unix-socket", directory: join(driverRoot, "driver-variables") },
    supported: true,
    hostBundleId: "run.openbot.e2e",
    platform: "darwin",
    spawnProcess: (command, args, options) => {
      daemon.push(options.env?.DO_NOT_TRACK ?? "unset");
      return spawn(command, args, options);
    },
  });
  // A shell that already has the variable, such as the one for the Mac run, would hide a missing one.
  const inherited = process.env.DO_NOT_TRACK;
  delete process.env.DO_NOT_TRACK;
  try {
    await runCauseEffect(runtime.warmUp());
    return {
      state: runtime.lastState.status,
      daemon,
      permissionCheck: [...new Set(readFileSync(driverCheckLog, "utf8").split("\n").filter(Boolean))],
      agentConfig: runtime.mcpServerForProviders()?.env.find((pair) => pair.key === "DO_NOT_TRACK")?.value ?? null,
    };
  } finally {
    if (inherited !== undefined) process.env.DO_NOT_TRACK = inherited;
    await runCauseEffect(runtime.stop()).catch(() => {});
  }
}

const idle = (agentId: string) =>
  !agents.listQueue(agentId).deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));

const initializeOf = (lines: ProtocolLine[], pid: number | undefined): ClientInfo | null =>
  lines.find((line) => line.pid === pid && line.method === "initialize")?.clientInfo ?? null;

async function codexIdentity(): Promise<NonNullable<Report["identity"]>> {
  const runtime = initializeOf(protocol(), report.killedPid);
  await runCauseEffect(agents.signInCodexWithApiKey("sk-fake-key-for-this-check"));
  const login = protocol().find((line) => line.method === "account/login/start");
  const signIn = initializeOf(protocol(), login?.pid);
  await waitFor("the provider to be ready after sign-in", () => agents.getStatus().phase === "ready");
  const before = protocol().length;
  // The fake answers with plain text, so no draft comes out. Only the handshake matters here.
  await runCauseEffect(agents.generateProfile({ prompt: "A helper." }, [])).catch(() => {});
  const after = protocol().slice(before);
  const profile = after.find((line) => line.method === "initialize")?.clientInfo ?? null;
  const all = protocol().flatMap((line) => (line.clientInfo ? [JSON.stringify(line.clientInfo)] : []));
  return { runtime, signIn, profile, all };
}

function identityPassed(identity: Report["identity"]): boolean {
  if (!identity) return false;
  const app = { name: "e6code2", title: "E6 Code 2", version: APP_VERSION };
  const profile = { name: "e6code2-profile", title: "E6 Code 2 profile generation", version: APP_VERSION };
  return (
    isDeepStrictEqual(identity.runtime, app) &&
    isDeepStrictEqual(identity.signIn, app) &&
    isDeepStrictEqual(identity.profile, profile) &&
    !identity.all.some((sent) => /openbot/i.test(sent))
  );
}

const atQuit = driverRuntime("driver-at-quit");
const whileRunning = driverRuntime("driver-while-running");

function sessionState(agentId: string, externalSessionId: string): string | null {
  const threadId = store.list().find((one) => one.id === agentId)?.threadId ?? "";
  return (
    store.database.listProviderSessions(threadId).find((one) => one.externalSessionId === externalSessionId)?.state ??
    null
  );
}

try {
  await runCauseEffect(agents.initialize());
  await runCauseEffect(atQuit.runtime.warmUp());
  if (!atQuit.runtime.mcpServerForProviders())
    throw new Error(`The fake driver did not become ready: ${JSON.stringify(atQuit.runtime.lastState)}`);
  const agent = await runCauseEffect(
    agents.createAgent({
      name: "Provider exit",
      description: "Checks the provider session after a provider process exit.",
      avatarSeed: "provider-exit",
      avatarHue: null,
      initialMessage: "First message.",
    }),
  );
  const firstThread = await waitFor("the first turn to end", () => {
    const session = store.activeProviderSession(agent.id)?.externalSessionId;
    const started = protocol().some((line) => line.method === TURN_METHOD && line.threadId === session);
    return session && started && idle(agent.id) ? session : null;
  });
  report.firstThread = firstThread;

  const killedPid = protocol().find((line) => line.start)?.pid ?? 0;
  report.killedPid = killedPid;
  process.kill(killedPid, "SIGTERM");
  const restarted = await waitFor("Codex to start again", () =>
    protocol().find((line) => line.start && line.pid !== killedPid),
  );
  await waitFor("the provider to be ready again", () => agents.getStatus().phase === "ready");
  const state = sessionState(agent.id, firstThread);
  report.sessionAfterExit = state ? { externalSessionId: firstThread, state } : null;

  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "Second message." }));
  const turn = await waitFor("the second turn to start", () =>
    protocol().find((line) => line.pid === restarted.pid && line.method === TURN_METHOD),
  );
  await waitFor("the second turn to end", () => idle(agent.id));
  const lines = protocol().filter((line) => line.pid === restarted.pid);
  report.secondTurn = {
    pid: restarted.pid,
    resumed: lines.find((line) => RESUME_METHODS.includes(line.method ?? ""))?.threadId ?? null,
    started: lines.some((line) => line.method === START_METHOD),
    turnThread: turn.threadId ?? null,
  };

  atQuit.quit.started = true;
  await killDaemon(atQuit);
  report.driverExitAtQuit = {
    announcements: atQuit.announced.count,
    sessionState: sessionState(agent.id, firstThread),
  };

  await runCauseEffect(whileRunning.runtime.warmUp());
  await killDaemon(whileRunning);
  const deactivated = await waitFor("the session to be deactivated", () => {
    const current = sessionState(agent.id, firstThread);
    return current !== "active" && current;
  });
  report.driverExitWhileRunning = { announcements: whileRunning.announced.count, sessionState: deactivated };

  await waitFor("the driver to be ready again", () => whileRunning.runtime.mcpServerForProviders());
  report.driverBackAfterExit = {
    announcements: whileRunning.announced.count,
    status: whileRunning.runtime.lastState.status,
  };

  if (PROVIDER === "codex") report.identity = await codexIdentity();
  report.driverVariables = await driverStartVariables();

  report.passed =
    isDeepStrictEqual(report.driverVariables, {
      state: "ready",
      daemon: ["1"],
      permissionCheck: ["1"],
      agentConfig: "1",
    }) &&
    (PROVIDER !== "codex" || identityPassed(report.identity)) &&
    report.sessionAfterExit?.state === "active" &&
    report.secondTurn.resumed === firstThread &&
    (PROVIDER !== "codex" || !report.secondTurn.started) &&
    report.secondTurn.turnThread === firstThread &&
    report.driverExitAtQuit.announcements === 0 &&
    report.driverExitAtQuit.sessionState === "active" &&
    report.driverBackAfterExit.announcements === 2 &&
    report.driverBackAfterExit.status === "ready";
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await runCauseEffect(atQuit.runtime.stop()).catch(() => {});
  await runCauseEffect(whileRunning.runtime.stop()).catch(() => {});
  await runCauseEffect(agents.stop()).catch(() => {});
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(driverRoot, { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exitCode = 1;
}
