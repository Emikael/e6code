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

async function seeded() {
  const root = await mkdtemp(join(tmpdir(), "openbot-bridge-store-"));
  roots.push(root);
  const database = new OpenBotDatabase(root);
  await runCauseEffect(database.initialize());
  database.replaceAgents("agents-bridge", [agent], "agents.imported");
  const visible = new MessagingStore(database);
  const connection = visible.ensureConnection("slack", "T1", "Acme");
  visible.updateConnection(connection.connectionId, { enabled: true, orchestratorAgentId: agent.id });
  visible.replaceAllowedRoles(connection.connectionId, [{ id: "r1", name: "Staff" }]);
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
});
