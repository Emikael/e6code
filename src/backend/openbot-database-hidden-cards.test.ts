// @vitest-environment node

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { AgentSummary, ConversationMessage, ConversationSnapshot } from "@openbot/contracts/ipc";
import { UI_BLOCK_VERSION } from "@openbot/contracts/ui-blocks";
import { afterEach, describe, expect, it } from "vitest";
import { runCauseEffect } from "./effect-boundary";
import { OpenBotDatabase } from "./openbot-database";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "vault-cards": true };

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const agent: AgentSummary = {
  id: "chief",
  provider: "codex",
  name: "Chief",
  title: "Coordinator",
  description: "",
  notifications: true,
  model: "gpt-5.6-luna",
  reasoningEffort: "medium",
  threadId: "openbot-thread-chief",
  workspacePath: "/tmp/openbot-chief",
  preview: "",
  updatedAt: "2026-08-18T10:00:01.000Z",
  avatarSeed: "chief",
  avatarHue: null,
  avatarUrl: null,
};

function prompt(id: string, vault: "card" | "login", text: string): ConversationMessage {
  return {
    id,
    turnId: `turn-${id}`,
    author: "assistant",
    text,
    createdAt: "2026-08-20T10:00:00.000Z",
    status: "completed",
    uiBlock: {
      version: UI_BLOCK_VERSION,
      blockId: id,
      spec: { type: "form", title: "Vault", fields: [{ kind: "text", id: "x", label: "X" }] },
      state: { status: "answered", response: { actionId: "submit", values: { x: "y" } } },
      vault: { kind: vault, saved: { id: `${id}-item`, name: "item" } },
    },
  };
}

async function database(): Promise<OpenBotDatabase> {
  const root = await mkdtemp(join(tmpdir(), "openbot-db-cards-"));
  roots.push(root);
  const opened = new OpenBotDatabase(root);
  await runCauseEffect(opened.initialize());
  opened.replaceAgents("agents-cards", [agent], "agents.imported");
  const snapshot: ConversationSnapshot = {
    agentId: agent.id,
    threadId: agent.threadId,
    activeTurnId: null,
    revision: 0,
    messages: [
      prompt("card-prompt", "card", "Question: Card for the flight\nAnswer: 08/40 Visa ending 4242"),
      prompt("login-prompt", "login", "Question: Login for the shop\nAnswer: ada at shop.example"),
    ],
  };
  opened.persistConversation(snapshot, "conversation.saved");
  return opened;
}

const found = (opened: OpenBotDatabase, query: string, table: HiddenFeatures) =>
  opened
    .searchConversationMessages(query, agent.id, undefined, 100, false, table)
    .results.map(({ message }) => message.id);

describe("the search of conversation messages while payment cards are hidden", () => {
  it("finds no old card prompt by its expiry, brand or text, and still finds a login prompt", async () => {
    const opened = await database();
    for (const query of ["08/40", "visa", "flight", "4242"]) expect(found(opened, query, hidden), query).toEqual([]);
    expect(found(opened, "shop.example", hidden)).toEqual(["login-prompt"]);
    const page = opened.searchConversationMessages("08/40", agent.id, undefined, 100, false, hidden);
    expect(page.total).toBe(0);
    expect(page.nextCursor).toBeNull();
    opened.close();
  });

  it("finds the card prompt again, unchanged, when the entry is flipped", async () => {
    const opened = await database();
    expect(found(opened, "08/40", none)).toEqual(["card-prompt"]);
    expect(found(opened, "visa", none)).toEqual(["card-prompt"]);
    expect(found(opened, "shop.example", none)).toEqual(["login-prompt"]);
    opened.close();
  });

  it("keeps the stored message as it is", async () => {
    const opened = await database();
    const page = opened.searchConversationMessages("08/40", agent.id, undefined, 100, false, none);
    expect(page.results[0]?.message.text).toContain("08/40 Visa ending 4242");
    opened.close();
  });
});
