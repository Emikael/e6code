import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import {
  TEAM_APP_VERSION_HEADER,
  TEAM_CAPABILITIES_HEADER,
  TEAM_PROTOCOL_V1_WEBSOCKET,
  TEAM_PROTOCOL_V7,
  TEAM_PROTOCOL_V7_CAPABILITIES,
  TEAM_PROTOCOL_VERSION_HEADER,
} from "@openbot/contracts/team-protocol";
import { sourceText } from "@openbot/i18n/source";
import { plugin } from "bun";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { SidebarLayoutStore } from "../src/backend/sidebar-layout-store";
import type { TeamApiBrowser, TeamApiRemoteScreen } from "../src/main/team-api/dependencies";

const HOST_VERSION = "0.0.0-e2e";
const OWNER = { username: "owner-user", password: "owner-password-123" };
const LOCAL_MESSAGE = sourceText("error.auth.localOnly");
const root = await mkdtemp(join(tmpdir(), "openbot-team-local-only-"));

const sentinelCalls: string[] = [];

function remoteScreenSentinel(): TeamApiRemoteScreen {
  const counting: ProxyHandler<object> = {
    get:
      (_target, property) =>
      (...args: URL[]) => {
        sentinelCalls.push(String(property));
        if (property === "handlesUpgrade" || property === "handlesHttp") {
          return /^\/v1\/remote-screen\//u.test(args[0]?.pathname ?? "");
        }
        return undefined;
      },
  };
  return Object.create(new Proxy({}, counting));
}

async function startHost(): Promise<{ port: number; stop: () => Promise<void> }> {
  plugin({
    name: "team-local-only-electron-boundary",
    setup(build) {
      class Inert {}
      build.module("electron", () => ({
        loader: "object",
        exports: {
          app: { getPath: () => tmpdir(), getVersion: () => HOST_VERSION, isPackaged: false, on: () => undefined },
          BrowserWindow: Object.assign(class extends Inert {}, { getAllWindows: () => [] }),
          MessageChannelMain: class extends Inert {},
          Notification: Object.assign(class extends Inert {}, { isSupported: () => false }),
          clipboard: {},
          dialog: {},
          ipcMain: { handle: () => undefined, removeHandler: () => undefined, on: () => undefined },
          nativeImage: {},
          net: {},
          powerMonitor: { on: () => undefined },
          safeStorage: { isEncryptionAvailable: () => false },
          screen: {},
          session: {},
          shell: { openExternal: async () => undefined },
          systemPreferences: {},
          webContents: { getAllWebContents: () => [] },
        },
      }));
    },
  });
  const { TeamApiServer } = await import("../src/main/team-api-server");
  const { TeamStore } = await import("../src/main/team-store");

  const unused = () => Effect.die(new Error("Not used by this check."));
  const agentBrowser: AgentBrowserHost = {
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
  const teamBrowser: TeamApiBrowser = {
    listTabs: () => [],
    getControlState: () => ({ sessions: [] }),
    open: unused,
    activate: unused,
    navigate: unused,
    reload: unused,
    stop: unused,
    takeUserControl: unused,
    startTeach: unused,
    stopTeach: () => [],
    releaseUserControl: () => {},
    releaseUserControlHeldBy: () => {},
    releaseUserControlRefused: () => {},
    close: unused,
    capturePreview: unused,
    setVisible: unused,
    getDisplayState: () => ({ tabs: [], activeTabId: null }),
    loadUrl: unused,
    isPrivate: () => false,
    startView: unused,
    dispatchViewInput: unused,
    copyViewSelection: unused,
    importSignIn: unused,
  };

  const userData = join(root, "user-data");
  const database = new OpenBotDatabase(userData);
  const agentStore = new AgentStore(userData, join(root, "home"), database);
  const mailbox = new MailboxStore(userData, agentStore.sharedRoot, agentStore.database);
  const sidebar = new SidebarLayoutStore(join(userData, "sidebar-layout.json"));
  const team = new TeamStore(join(userData, "openbot-team-server-v2.json"));
  await runCauseEffect(sidebar.initialize());
  await runCauseEffect(agentStore.initialize());
  await runCauseEffect(mailbox.initialize());
  await runCauseEffect(team.initialize());
  await runCauseEffect(team.configure("E2E Host", OWNER.username, OWNER.password));
  const agents = new AgentService({ store: agentStore, mailbox, browser: agentBrowser, sidebarLayout: sidebar });
  const server = new TeamApiServer({
    store: team,
    agents,
    mailbox,
    browser: teamBrowser,
    sidebarLayout: sidebar,
    appVersion: HOST_VERSION,
    remoteScreen: remoteScreenSentinel(),
  });
  const port = await Effect.runPromise(server.start());
  return {
    port,
    stop: async () => {
      await Effect.runPromise(server.stop());
      await runCauseEffect(agents.stop());
      database.close();
    },
  };
}

async function call(
  port: number,
  method: string,
  path: string,
  input: { token?: string; body?: object } = {},
): Promise<{ status: number; text: string }> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    [TEAM_PROTOCOL_VERSION_HEADER]: String(TEAM_PROTOCOL_V7),
    [TEAM_APP_VERSION_HEADER]: HOST_VERSION,
    [TEAM_CAPABILITIES_HEADER]: TEAM_PROTOCOL_V7_CAPABILITIES.join(","),
  };
  if (input.body !== undefined) headers["Content-Type"] = "application/json";
  if (input.token) headers.Authorization = `Bearer ${input.token}`;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers,
    body: input.body === undefined ? null : JSON.stringify(input.body),
  });
  return { status: response.status, text: await response.text() };
}

const UPGRADE_ANSWER_DEADLINE_MS = 5_000;

// The probe answers "timeout" when the host sends nothing within the deadline, and closes its
// socket on every path.
async function upgradeStatus(port: number, path: string, protocols: readonly string[] = []): Promise<string> {
  const answer = Promise.withResolvers<string>();
  const socket = await Bun.connect({
    hostname: "127.0.0.1",
    port,
    socket: {
      data(_socket, data) {
        answer.resolve(new TextDecoder().decode(data).split("\r\n")[0] ?? "");
      },
      close() {
        answer.resolve("closed");
      },
      error() {
        answer.resolve("error");
      },
    },
  });
  const deadline = setTimeout(() => answer.resolve("timeout"), UPGRADE_ANSWER_DEADLINE_MS);
  try {
    socket.write(
      `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\n${protocols.length > 0 ? `Sec-WebSocket-Protocol: ${protocols.join(", ")}\r\n` : ""}Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`,
    );
    return await answer.promise;
  } finally {
    clearTimeout(deadline);
    socket.end();
  }
}

const checks: string[] = [];
const host = await startHost();
try {
  const identity = await call(host.port, "GET", TEAM_API_ROUTES.identity);
  assert.equal(identity.status, 200, "The local host answers its identity.");
  checks.push("identity answers");

  const login = await call(host.port, "POST", TEAM_API_ROUTES.auth.login, { body: OWNER });
  assert.equal(login.status, 200, "The local owner signs in with the per-install password.");
  const token = JSON.parse(login.text).sessionToken;
  assert.equal(typeof token, "string");
  const me = await call(host.port, "GET", TEAM_API_ROUTES.me, { token });
  assert.equal(me.status, 200, "The local owner keeps the Team API authorization.");
  const bad = await call(host.port, "POST", TEAM_API_ROUTES.auth.login, {
    body: { username: OWNER.username, password: "not-the-password" },
  });
  assert.ok(bad.status >= 400 && bad.status < 500, "A wrong password is refused.");
  checks.push("owner login, authorization and refusal of a wrong password");

  const refused: Array<[string, string, object]> = [
    ["invitation preview", TEAM_API_ROUTES.join.invitationPreview, { inviteToken: "token" }],
    [
      "join with a password",
      TEAM_API_ROUTES.join.server,
      { inviteToken: "token", username: "a-user", password: "a-long-password-123" },
    ],
    ["join with an account", TEAM_API_ROUTES.join.account, { inviteToken: "token", accountTicket: "ticket" }],
    ["login with a central ticket", TEAM_API_ROUTES.auth.account, { accountTicket: "ticket" }],
  ];
  for (const [label, path, body] of refused) {
    const answer = await call(host.port, "POST", path, { body });
    assert.equal(answer.status, 403, `${label} returned ${answer.status}, not 403.`);
    assert.ok(answer.text.includes(LOCAL_MESSAGE), `${label} did not carry the local message.`);
    checks.push(`${label} is refused`);
  }

  const remoteSession = await call(host.port, "GET", TEAM_API_ROUTES.me, {
    token: "a-remote-session-token-that-was-never-issued",
  });
  assert.equal(remoteSession.status, 401, "A remote session token is not accepted.");
  checks.push("a remote session token is not accepted");

  const bearer = [`openbot-token.${token}`];
  const handshake = [TEAM_PROTOCOL_V1_WEBSOCKET];
  const control = await upgradeStatus(host.port, TEAM_API_ROUTES.events, [...handshake, ...bearer]);
  assert.match(control, /101/u, `A valid owner token should open the Team event socket, got: ${control}.`);
  const badToken = await upgradeStatus(host.port, TEAM_API_ROUTES.events, [...handshake, "openbot-token.not-a-token"]);
  assert.match(badToken, /401/u, `A bad token should get 401, got: ${badToken}.`);
  const noToken = await upgradeStatus(host.port, TEAM_API_ROUTES.events, handshake);
  assert.match(noToken, /401/u, `A missing token should get 401, got: ${noToken}.`);
  checks.push("the Team event handshake opens for the owner (101) and answers 401 for a bad or missing token");

  for (const path of [TEAM_API_ROUTES.remoteDesktopUpgrade, "/v1/remote-screen/sessions/abc-123/stream"]) {
    for (const protocols of [[], [...handshake, ...bearer]]) {
      const answer = await upgradeStatus(host.port, path, protocols);
      assert.ok(!/101/u.test(answer), `${path} opened a socket: ${answer}.`);
    }
  }
  for (const [method, path] of [
    ["GET", "/v1/remote-screen/capabilities"],
    ["POST", "/v1/remote-screen/sessions"],
  ] as const) {
    const answer = await call(host.port, method, path, { token, ...(method === "POST" ? { body: {} } : {}) });
    assert.ok(answer.status >= 400, `${method} ${path} returned ${answer.status}, not a refusal.`);
  }
  assert.deepEqual(sentinelCalls, [], `The remote screen gateway was called: ${sentinelCalls.join(", ")}.`);
  checks.push("the remote desktop and remote screen routes open no socket and make 0 gateway calls");
  process.stdout.write(`Local-only Team API contract passed:\n- ${checks.join("\n- ")}\n`);
} finally {
  await host.stop();
  await rm(root, { recursive: true, force: true });
}
process.exit(0);
