import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentRoutineStore } from "../src/backend/agent-routine-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { WorkflowStore } from "../src/backend/workflows/workflow-store";
import { RemoteServerStore } from "../src/main/remote-server-store";
import { PLANTED_SERVER_NAME, plantSavedState, REMOTE_SERVERS_FILE } from "./e6-plant-state";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-plant-test", isPackaged: false },
  net: { fetch: () => Promise.reject(new Error("The network must not be used.")) },
  safeStorage: { isEncryptionAvailable: () => false },
}));

const cipher = { encrypt: (value: string) => Buffer.from(value), decrypt: (value: Buffer) => value.toString() };

describe("the planted profile state", () => {
  let directory = "";
  beforeEach(() => {
    directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-plant-"));
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  async function plant() {
    return plantSavedState({ userDataDir: directory, agentId: "agent-1", tripwireUrl: "http://127.0.0.1:9" });
  }

  it("is read back by the app's own stores: an active webhook routine and a webhook workflow", async () => {
    const planted = await plant();
    const database = new OpenBotDatabase(directory);
    try {
      await runCauseEffect(database.initialize());
      const record = new AgentRoutineStore(database).getRecord("agent-1", planted.routineId);
      expect(record?.trigger.kind).toBe("webhook");
      expect(record?.active).toBe(true);
      const workflows = new WorkflowStore({ database }).listWithGraphs();
      expect(workflows.map((entry) => entry.summary.id)).toEqual([planted.workflowId]);
      expect(workflows[0]?.graph.nodes[0]?.fields.trigger).toBe("webhook");
    } finally {
      database.close();
    }
  });

  it("leaves a saved remote server that is the active selection when the seam is on, and hidden when it is off", async () => {
    const planted = await plant();
    const path = join(directory, REMOTE_SERVERS_FILE);
    const saved = JSON.parse(readFileSync(path, "utf8"));
    expect(saved.activeServerId).toBe(planted.serverId);
    const open = new RemoteServerStore({ path, cipher, remoteAccess: true });
    await Effect.runPromise(open.load());
    expect(open.find(planted.serverId)?.name).toBe(PLANTED_SERVER_NAME);
    expect(open.activeServerId).toBe(planted.serverId);
    const shipped = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(shipped.load());
    expect(shipped.find(planted.serverId)).toBeNull();
    expect(shipped.activeServerId).toBe(LOCAL_SERVER_ID);
  });
});
