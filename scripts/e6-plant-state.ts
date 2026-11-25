import { closeSync, existsSync, openSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { AgentRoutineStore } from "../src/backend/agent-routine-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { WebhookRouteStore } from "../src/backend/webhook-route-store";
import { WorkflowStore } from "../src/backend/workflows/workflow-store";
import { RemoteServerStore } from "../src/main/remote-server-store";
import {
  newKeyFileText,
  openWithKey,
  parseKeyFile,
  SECRET_STORAGE_KEY_FILE,
  sealWithKey,
} from "../src/main/secret-storage-format";

export const REMOTE_SERVERS_FILE = "openbot-remote-servers-v1.json";
export const PLANTED_SERVER_NAME = "Planted remote server";
const WORKFLOW_HOOK_NODE = "hook";
const ROUTINE_SECRET = "planted-routine-secret";
const WORKFLOW_SECRET = "planted-workflow-secret";
const SERVER_TOKEN = "planted-server-token";

export interface PlantInput {
  userDataDir: string;
  agentId: string;
  /** A loopback address that the script itself listens on, so a contact with the planted server is seen. */
  tripwireUrl: string;
}

export interface Planted {
  routineId: string;
  workflowId: string;
  serverId: string;
  /** What the app's own stores read back, line by line. */
  verified: string[];
}

function secretKey(userDataDir: string): Buffer {
  const path = join(userDataDir, SECRET_STORAGE_KEY_FILE);
  if (!existsSync(path)) {
    const file = openSync(path, "wx", 0o600);
    try {
      writeSync(file, newKeyFileText());
    } finally {
      closeSync(file);
    }
  }
  return parseKeyFile(readFileSync(path, "utf8"));
}

// The cipher that the app's secret storage uses when it keeps secrets in its key file. A secret sealed here is one the
// app's own cipher opens (the key file sits in the profile, where the app looks for it). Nothing here touches a network.
function keyFileCipher(key: Buffer) {
  return {
    encrypt: (value: string) => sealWithKey(value, key),
    decrypt: (value: Buffer) => openWithKey(value, key),
  };
}

const sealForRoute = (secret: string, key: Buffer) => sealWithKey(secret, key).toString("base64");

// Writes what an older build, one that had central services, would have left in a profile: an active webhook routine
// and a webhook workflow, each with its route row (the rows are what makes the relay hold its socket open), and a saved
// remote server that is the active selection. The stores are the app's own; the secrets are sealed in the app's format.
// Run it only when the app is stopped. It reads everything back through the app's stores before it returns.
export async function plantSavedState(input: PlantInput): Promise<Planted> {
  const key = secretKey(input.userDataDir);
  const planted = await writeFixtures(input, key);
  return { ...planted, verified: await verifyPlantedState(input, planted, key) };
}

async function writeFixtures(input: PlantInput, key: Buffer): Promise<Omit<Planted, "verified">> {
  const database = new OpenBotDatabase(input.userDataDir);
  try {
    await runCauseEffect(database.initialize());
    const routine = new AgentRoutineStore(database).saveRecord(input.agentId, undefined, {
      name: "Planted webhook routine",
      instruction: "Do nothing.",
      active: true,
      timezone: "UTC",
      trigger: {
        kind: "webhook",
        eventType: null,
        filters: [],
        secretCiphertext: sealForRoute(ROUTINE_SECRET, key),
      },
    });
    const workflow = new WorkflowStore({ database }).create(
      {
        title: "Planted webhook flow",
        graph: {
          nodes: [
            {
              id: WORKFLOW_HOOK_NODE,
              kind: "trigger",
              at: { x: 0, y: 0 },
              fields: { trigger: "webhook", text: "planted" },
            },
          ],
          edges: [],
          strokes: [],
        },
      },
      new Date(),
    );
    const routeWritten = new WebhookRouteStore(database).rotateWorkflowSecret(
      workflow.summary.id,
      WORKFLOW_HOOK_NODE,
      sealForRoute(WORKFLOW_SECRET, key),
    );
    if (!routeWritten) throw new Error("The workflow's webhook route row was not written.");
    const store = new RemoteServerStore({
      path: join(input.userDataDir, REMOTE_SERVERS_FILE),
      cipher: keyFileCipher(key),
      remoteAccess: true,
    });
    await Effect.runPromise(store.load());
    const serverId = "planted-remote-server";
    await Effect.runPromise(
      store.adopt({
        id: serverId,
        name: PLANTED_SERVER_NAME,
        apiUrl: input.tripwireUrl,
        fingerprint: "AAAA-BBBB",
        username: "someone",
        encryptedToken: store.sealToken(SERVER_TOKEN),
        remoteDesktopAvailable: false,
        role: "member",
      }),
    );
    return { routineId: routine.id, workflowId: workflow.summary.id, serverId };
  } finally {
    database.close();
  }
}

/**
 * Opens the profile again with fresh stores and checks that the app can read both fixtures: the routine is an active
 * webhook routine, each webhook has a route row whose secret opens to the planted value, the workflow holds its
 * trigger node, and the saved server's token opens. Throws on the first thing that is not so.
 */
export async function verifyPlantedState(
  input: PlantInput,
  planted: Omit<Planted, "verified">,
  key: Buffer = secretKey(input.userDataDir),
): Promise<string[]> {
  const database = new OpenBotDatabase(input.userDataDir);
  try {
    await runCauseEffect(database.initialize());
    const lines: string[] = [];
    const routine = new AgentRoutineStore(database).getRecord(input.agentId, planted.routineId);
    if (routine?.trigger.kind !== "webhook" || !routine.active)
      throw new Error("The planted routine is not an active webhook routine.");
    const workflow = new WorkflowStore({ database })
      .listWithGraphs()
      .find((entry) => entry.summary.id === planted.workflowId);
    if (workflow?.graph.nodes.find((node) => node.id === WORKFLOW_HOOK_NODE)?.fields.trigger !== "webhook") {
      throw new Error("The planted workflow holds no webhook trigger node.");
    }
    const routes = new WebhookRouteStore(database);
    if (!routes.hasWorkflowRoute(planted.workflowId, WORKFLOW_HOOK_NODE)) {
      throw new Error("The planted workflow has no webhook route row.");
    }
    const expected: [string, string][] = [
      [planted.routineId, ROUTINE_SECRET],
      [WORKFLOW_HOOK_NODE, WORKFLOW_SECRET],
    ];
    const listed = routes.list();
    for (const [routineId, secret] of expected) {
      const route = listed.find((entry) => entry.routineId === routineId);
      if (route === undefined) throw new Error(`No webhook route row for ${routineId}.`);
      if (openWithKey(Buffer.from(route.secretCiphertext, "base64"), key) !== secret) {
        throw new Error(`The secret of the webhook route for ${routineId} does not open to the planted value.`);
      }
    }
    lines.push(
      `webhook route rows read by the app's route store: ${listed.length}, both secrets open with the profile key`,
    );
    const store = new RemoteServerStore({
      path: join(input.userDataDir, REMOTE_SERVERS_FILE),
      cipher: keyFileCipher(key),
      remoteAccess: true,
    });
    await Effect.runPromise(store.load());
    const server = store.find(planted.serverId);
    if (server === null || store.token(server) !== SERVER_TOKEN) {
      throw new Error("The planted server record or its token cannot be read.");
    }
    if (server.apiUrl !== input.tripwireUrl) {
      throw new Error(
        `The planted server record points to ${server.apiUrl}, not to the tripwire ${input.tripwireUrl}.`,
      );
    }
    if (store.activeServerId !== planted.serverId) {
      throw new Error(`The planted server is not the active selection (${store.activeServerId}).`);
    }
    lines.push(
      `saved remote server "${server.name}" read by the app's remote store: points to ${server.apiUrl}, token opens, active selection`,
    );
    return lines;
  } finally {
    database.close();
  }
}
