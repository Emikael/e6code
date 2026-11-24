import { join } from "node:path";
import { Effect } from "effect";
import { AgentRoutineStore } from "../src/backend/agent-routine-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { WorkflowStore } from "../src/backend/workflows/workflow-store";
import { RemoteServerStore } from "../src/main/remote-server-store";

export const REMOTE_SERVERS_FILE = "openbot-remote-servers-v1.json";
export const PLANTED_SERVER_NAME = "Planted remote server";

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
}

// Writes what an older build, one that had central services, would have left in a profile: an active webhook
// routine and a webhook workflow (both hold the relay socket open) and a saved remote server that is the active
// selection. The stores are the app's own; nothing here is a hand-written row. Run it only when the app is stopped.
export async function plantSavedState(input: PlantInput): Promise<Planted> {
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
        secretCiphertext: Buffer.from("planted-secret").toString("base64"),
      },
    });
    const workflow = new WorkflowStore({ database }).create(
      {
        title: "Planted webhook flow",
        graph: {
          nodes: [{ id: "hook", kind: "trigger", at: { x: 0, y: 0 }, fields: { trigger: "webhook", text: "planted" } }],
          edges: [],
          strokes: [],
        },
      },
      new Date(),
    );
    const store = new RemoteServerStore({
      path: join(input.userDataDir, REMOTE_SERVERS_FILE),
      cipher: { encrypt: (value) => Buffer.from(value), decrypt: (value) => value.toString() },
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
        encryptedToken: store.sealToken("planted-token"),
        remoteDesktopAvailable: false,
        role: "member",
      }),
    );
    return { routineId: routine.id, workflowId: workflow.summary.id, serverId };
  } finally {
    database.close();
  }
}
