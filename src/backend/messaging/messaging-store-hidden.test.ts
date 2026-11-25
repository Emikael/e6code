// @vitest-environment node

import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentSummary } from "@openbot/contracts/ipc";
import { afterEach, describe, expect, it } from "vitest";
import { runCauseEffect } from "../effect-boundary";
import { OpenBotDatabase } from "../openbot-database";
import { MessagingStore } from "./messaging-store";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const agent: AgentSummary = {
  id: "orchestrator",
  provider: "codex",
  name: "Slack Orchestrator",
  title: "Orchestrator",
  description: "",
  notifications: true,
  model: "gpt-5.6-luna",
  reasoningEffort: "medium",
  threadId: "openbot-thread-orchestrator",
  workspacePath: "/tmp/openbot-orchestrator",
  preview: "",
  updatedAt: "2026-08-18T10:00:01.000Z",
  avatarSeed: "o",
  avatarHue: null,
  avatarUrl: null,
};

const TABLES = [
  "projection_messaging_connections",
  "projection_messaging_threads",
  "projection_messaging_allowed_roles",
  "projection_messaging_allowed_senders",
  "projection_messaging_pings",
  "projection_messaging_history",
  "projection_messaging_memories",
];

/** What every bridge table holds, as one hash per table, read straight from SQLite. */
function hashes(database: OpenBotDatabase): Record<string, string> {
  return Object.fromEntries(
    TABLES.map((table) => [
      table,
      createHash("sha256")
        .update(JSON.stringify(database.connection.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()))
        .digest("hex"),
    ]),
  );
}

/** A connection whose orchestrator is the agent, with one allowed role, and no chat of that agent yet. */
async function seededConnection() {
  const root = await mkdtemp(join(tmpdir(), "openbot-bridge-store-"));
  roots.push(root);
  const database = new OpenBotDatabase(root);
  await runCauseEffect(database.initialize());
  database.replaceAgents("agents-bridge", [agent], "agents.imported");
  const visible = new MessagingStore(database);
  const connection = visible.ensureConnection("slack", "T1", "Acme");
  visible.updateConnection(connection.connectionId, { enabled: true, orchestratorAgentId: agent.id });
  visible.replaceAllowedRoles(connection.connectionId, [{ id: "r1", name: "Staff" }]);
  return { database, visible, connection };
}

/** The same, plus one chat that the agent answers. */
async function seeded() {
  const { database, visible, connection } = await seededConnection();
  const link = visible.ensureLink({
    connectionId: connection.connectionId,
    agentId: agent.id,
    platformChannelId: "C1",
    threadKey: "1",
    isDirect: false,
    title: "general",
  });
  return { database, visible, connection, link };
}

describe("the messaging store while the chat bridges are hidden", () => {
  it("shows no connection, link, role, sender or ping, and leaves every bridge table exactly as it was", async () => {
    const { database, connection, link } = await seeded();
    const before = hashes(database);
    const hidden = new MessagingStore(database, { hidden: true });
    expect(hidden.connections()).toEqual([]);
    expect(hidden.connection(connection.connectionId)).toBeNull();
    expect(hidden.connectionForWorkspace("slack", "T1")).toBeNull();
    expect(hidden.allowedRoles(connection.connectionId)).toEqual([]);
    expect(hidden.allowedSenders(connection.connectionId)).toEqual([]);
    expect(hidden.link(link.linkId)).toBeNull();
    expect(hidden.linkByKey(connection.connectionId, "C1", "1")).toBeNull();
    expect(hidden.linkForThread(link.threadId)).toBeNull();
    expect(hidden.links(agent.id)).toEqual([]);
    expect(hidden.executionThreads()).toEqual([]);
    expect(hashes(database)).toEqual(before);
    database.close();
  });

  it("refuses every write that would add or change a bridge row, and changes nothing", async () => {
    const { database, connection, link } = await seeded();
    const before = hashes(database);
    const hidden = new MessagingStore(database, { hidden: true });
    expect(() => hidden.ensureConnection("discord", "G1", "Guild")).toThrow(/not available in this build/u);
    expect(() => hidden.replaceAllowedRoles(connection.connectionId, [])).toThrow(/not available in this build/u);
    expect(() => hidden.addAllowedSender(connection.connectionId, { id: "u", kind: "contact", name: "U" })).toThrow(
      /not available in this build/u,
    );
    expect(() =>
      hidden.ensureLink({
        connectionId: connection.connectionId,
        agentId: agent.id,
        platformChannelId: "C2",
        threadKey: "2",
        isDirect: false,
        title: "random",
      }),
    ).toThrow(/not available in this build/u);
    hidden.updateConnection(connection.connectionId, { enabled: false });
    hidden.touch(link.linkId);
    expect(hashes(database)).toEqual(before);
    database.close();
  });

  it("brings every row back, unchanged, when the entry is flipped", async () => {
    const { database, connection, link } = await seeded();
    const before = hashes(database);
    const flipped = new MessagingStore(database, { hidden: false });
    expect(flipped.connection(connection.connectionId)?.enabled).toBe(true);
    expect(flipped.linkForThread(link.threadId)?.linkId).toBe(link.linkId);
    expect(flipped.allowedRoles(connection.connectionId)).toEqual([{ id: "r1", name: "Staff" }]);
    expect(hashes(database)).toEqual(before);
    database.close();
  });

  /** Every bridge row of one table that a delete could touch, in full, read straight from SQLite. */
  const count = (database: OpenBotDatabase, sql: string): number => Number(database.connection.prepare(sql).get()?.n);
  const connectionRows = (database: OpenBotDatabase) =>
    database.connection.prepare("SELECT * FROM projection_messaging_connections ORDER BY connection_id").all();

  it("puts the orchestrator link back after a failed agent delete while the bridges are hidden, exactly as it was", async () => {
    const { database, connection } = await seededConnection();
    const before = hashes(database);
    const rowBefore = connectionRows(database);
    const hidden = new MessagingStore(database, { hidden: true });
    // The delete cascade runs and commits, then a later stage fails: the removal rolls the role back.
    const orchestratorOf = hidden.deleteForAgent(agent.id);
    expect(orchestratorOf).toEqual([connection.connectionId]);
    expect(
      database.connection.prepare("SELECT orchestrator_agent_id AS id FROM projection_messaging_connections").get(),
    ).toEqual({ id: null });
    hidden.restoreOrchestrator(agent.id, orchestratorOf);
    expect(connectionRows(database)).toEqual(rowBefore);
    expect(hashes(database)).toEqual(before);
    database.close();
  });

  it("restores the same way when the bridges are not hidden", async () => {
    const { database, connection } = await seededConnection();
    const rowBefore = connectionRows(database);
    const shown = new MessagingStore(database, { hidden: false });
    shown.restoreOrchestrator(agent.id, shown.deleteForAgent(agent.id));
    expect(connectionRows(database)).toEqual(rowBefore);
    expect(shown.connection(connection.connectionId)?.orchestratorAgentId).toBe(agent.id);
    database.close();
  });

  it("does not take a connection that another agent has since taken, and reads nothing while hidden", async () => {
    const { database, connection } = await seededConnection();
    const hidden = new MessagingStore(database, { hidden: true });
    const orchestratorOf = hidden.deleteForAgent(agent.id);
    database.connection
      .prepare(
        "UPDATE projection_messaging_connections SET orchestrator_agent_id = 'someone-else' WHERE connection_id = ?",
      )
      .run(connection.connectionId);
    hidden.restoreOrchestrator(agent.id, orchestratorOf);
    expect(
      database.connection.prepare("SELECT orchestrator_agent_id AS id FROM projection_messaging_connections").get(),
    ).toEqual({ id: "someone-else" });
    expect(hidden.connections()).toEqual([]);
    database.close();
  });

  it("runs the same delete cascade hidden or not: the agent's thread, the roles of nobody else, and one orchestrator link", async () => {
    const results: Array<{ returned: number; links: number; connectionLinks: number }> = [];
    for (const isHidden of [false, true]) {
      const { database } = await seeded();
      const store = new MessagingStore(database, { hidden: isHidden });
      const returned = store.deleteForAgent(agent.id).length;
      results.push({
        returned,
        links: count(database, "SELECT COUNT(*) AS n FROM projection_messaging_threads"),
        connectionLinks: count(
          database,
          "SELECT COUNT(*) AS n FROM projection_messaging_connections WHERE orchestrator_agent_id IS NOT NULL",
        ),
      });
      database.close();
    }
    expect(results[1]).toEqual(results[0]);
    expect(results[0]).toEqual({ returned: 1, links: 0, connectionLinks: 0 });
  });
});
