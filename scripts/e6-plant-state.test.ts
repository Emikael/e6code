import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentRoutineStore } from "../src/backend/agent-routine-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { WebhookRouteStore } from "../src/backend/webhook-route-store";
import { WorkflowStore } from "../src/backend/workflows/workflow-store";
import { RemoteServerStore } from "../src/main/remote-server-store";
import { createSecretStorage } from "../src/main/secret-storage-cipher";
import { SECRET_STORAGE_KEY_FILE } from "../src/main/secret-storage-format";
import { PLANTED_SERVER_NAME, plantSavedState, REMOTE_SERVERS_FILE, verifyPlantedState } from "./e6-plant-state";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-plant-test", isPackaged: false },
  net: { fetch: () => Promise.reject(new Error("The network must not be used.")) },
  safeStorage: { isEncryptionAvailable: () => false, getSelectedStorageBackend: () => "basic_text" },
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

  it("gives the workflow a real webhook route row, and the routine one too, each readable through the route store", async () => {
    const planted = await plant();
    const database = new OpenBotDatabase(directory);
    try {
      await runCauseEffect(database.initialize());
      const routes = new WebhookRouteStore(database);
      expect(routes.hasWorkflowRoute(planted.workflowId, "hook")).toBe(true);
      expect(
        routes
          .list()
          .map((route) => route.owner.kind)
          .sort(),
      ).toEqual(["agent", "workflow"]);
    } finally {
      database.close();
    }
  });

  it("seals the saved token and the route secrets so that the app's own cipher opens them", async () => {
    const planted = await plant();
    const cipher = createSecretStorage({
      keyPath: join(directory, SECRET_STORAGE_KEY_FILE),
      platform: "darwin",
    }).cipher(() => "unavailable");
    const saved = JSON.parse(readFileSync(join(directory, REMOTE_SERVERS_FILE), "utf8"));
    const record = saved.servers.find((entry: { id: string }) => entry.id === planted.serverId);
    expect(cipher.decrypt(Buffer.from(record.encryptedToken, "base64"))).toBe("planted-server-token");
    const database = new OpenBotDatabase(directory);
    try {
      await runCauseEffect(database.initialize());
      for (const route of new WebhookRouteStore(database).list()) {
        expect(cipher.decrypt(Buffer.from(route.secretCiphertext, "base64"))).toMatch(
          /^planted-(routine|workflow)-secret$/u,
        );
      }
    } finally {
      database.close();
    }
  });

  it("reads both fixtures back through the app's stores before it returns, and says what it read", async () => {
    const planted = await plant();
    expect(planted.verified.length).toBe(2);
    expect(planted.verified.join(" ")).toMatch(/route rows.*2/u);
    expect(planted.verified.join(" ")).toContain(PLANTED_SERVER_NAME);
  });

  it("fails the read-back when a fixture is missing or cannot be opened", async () => {
    const planted = await plant();
    const input = { userDataDir: directory, agentId: "agent-1", tripwireUrl: "http://127.0.0.1:9" };
    await expect(verifyPlantedState(input, { ...planted, workflowId: "no-such-workflow" })).rejects.toThrow();
    await expect(verifyPlantedState(input, { ...planted, routineId: "no-such-routine" })).rejects.toThrow();
    await expect(verifyPlantedState(input, { ...planted, serverId: "no-such-server" })).rejects.toThrow(
      /server record/u,
    );
    const stranger = Buffer.alloc(32, 7);
    await expect(verifyPlantedState(input, planted, stranger)).rejects.toThrow();
  });

  it("also fails the read-back when the saved server points somewhere else, or is no longer the active selection", async () => {
    const planted = await plant();
    const input = { userDataDir: directory, agentId: "agent-1", tripwireUrl: "http://127.0.0.1:9" };
    await expect(verifyPlantedState({ ...input, tripwireUrl: "http://127.0.0.1:10" }, planted)).rejects.toThrow(
      /points to/u,
    );
    const path = join(directory, REMOTE_SERVERS_FILE);
    const saved = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...saved, activeServerId: LOCAL_SERVER_ID }));
    await expect(verifyPlantedState(input, planted)).rejects.toThrow(/active selection/u);
  });

  it("says what it read: the record's address and the active selection", async () => {
    const planted = await plant();
    expect(planted.verified.join(" ")).toContain("http://127.0.0.1:9");
    expect(planted.verified.join(" ")).toContain("active selection");
  });
});
