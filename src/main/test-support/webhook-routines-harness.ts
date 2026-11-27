import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentSummary } from "@openbot/contracts/ipc";
import type { EventRoutineOwner } from "@openbot/contracts/ipc-events";
import { Effect } from "effect";
import { vi } from "vitest";
import { AgentRoutineStore } from "../../backend/agent-routine-store";
import { ChannelRoutineStore } from "../../backend/channel-routine-store";
import { ChannelStore } from "../../backend/channel-store";
import { runCauseEffect } from "../../backend/effect-boundary";
import { OpenBotDatabase } from "../../backend/openbot-database";
import { RoutineRecords, type RoutineRecordsOptions } from "../../backend/routine-records";
import type { RoutineStore } from "../../backend/routine-store";
import { HostEventsService } from "../host-events-service";
import { signWebhookBody } from "../webhook-security";

const AGENT: AgentSummary = {
  id: "chief",
  provider: "codex",
  name: "Chief",
  title: "Coordinator",
  description: "",
  notifications: true,
  model: "gpt-5.6-luna",
  reasoningEffort: "medium",
  threadId: "thread-chief",
  workspacePath: "/tmp/chief",
  preview: "",
  updatedAt: "2026-11-01T10:00:00.000Z",
  avatarSeed: "chief",
  avatarHue: null,
  avatarUrl: null,
};

/**
 * HostEventsService over the real routine and webhook route stores, in a temporary folder. The relay and the cipher
 * record every call. The account is signed in, as the local profile of this build is. The cipher turns a stored value
 * of "" into the key "", which is what makes an empty stored secret worth testing.
 */
export async function openWebhookRoutines() {
  const root = await mkdtemp(join(tmpdir(), "webhook-routines-"));
  const database = new OpenBotDatabase(root);
  await runCauseEffect(database.initialize());
  database.replaceAgents("webhook-routines-agent", [AGENT], "agents.imported");
  const channels = new ChannelStore(database);
  const channel = channels.create("webhook-routines-channel", {
    name: "Desk",
    title: "Desk",
    instructions: "",
    members: [{ agentId: AGENT.id }],
    leadAgentId: AGENT.id,
  });
  channels.commit("webhook-routines-channel-commit", { channel, messages: [], tasks: [], assignments: [] });

  /** Every time something asks a routine to run because of a webhook. */
  const runRequests = vi.fn();
  const records = (store: RoutineStore) => ({
    saveRecord: store.saveRecord.bind(store),
    listRecords: store.listRecords.bind(store),
    getRecord: store.getRecord.bind(store),
    receiveWebhook: (ownerId: string, routineId: string) => {
      runRequests(ownerId, routineId);
      return Effect.succeed({ kind: "gone" as const });
    },
    stateChanged: () => undefined,
  });
  const agentRoutines = new AgentRoutineStore(database);
  const channelRoutines = new ChannelRoutineStore(database);
  const options: RoutineRecordsOptions = {
    database,
    agentRoutines: Object.create({
      ...records(agentRoutines),
      delete: (input: { agentId: string; routineId: string }) =>
        Effect.sync(() => agentRoutines.delete(input.agentId, input.routineId)),
    }),
    channelRoutines: Object.create({
      ...records(channelRoutines),
      delete: (input: { channelId: string; routineId: string }) =>
        channelRoutines.delete(input.channelId, input.routineId),
    }),
    agentExists: (agentId) => agentId === AGENT.id,
    channelExists: (channelId) => channelId === channel.id,
    channelRoutinesChanged: () => undefined,
    routinesHeld: () => false,
  };
  const routines = new RoutineRecords(options);
  const cipher = {
    encrypt: vi.fn((value: string) => Buffer.from(`sealed:${Buffer.from(value).toString("base64")}`)),
    decrypt: vi.fn((value: Buffer) => Buffer.from(value.toString().slice("sealed:".length), "base64").toString("utf8")),
  };
  const relay = {
    connected: () => true,
    setEnabled: vi.fn((_enabled: boolean) => undefined),
    setAccountActive: vi.fn(),
    refresh: vi.fn(),
    ensureHost: vi.fn(() => Effect.void),
    registerRoute: vi.fn((routeId: string) => Effect.succeed(`https://signal.example.test/v1/webhooks/${routeId}`)),
    revokeRoute: vi.fn((_routeId: string) => Effect.void),
  };
  const agentKeys = { has: () => Effect.succeed(false), save: () => Effect.void, remove: () => Effect.void };
  const host = new HostEventsService({
    routines,
    cipher,
    relay,
    agentKeys: Object.create(agentKeys),
    accountPrincipal: () => "local-user",
  });

  const owners = {
    agent: { kind: "agent", id: AGENT.id },
    channel: { kind: "channel", id: channel.id },
  } satisfies Record<string, EventRoutineOwner>;

  /** Stores `count` webhook routines of one owner as a host that had webhooks did: each with a signing secret. */
  function storeLiveRoutes(owner: EventRoutineOwner, count: number): void {
    for (let index = 0; index < count; index += 1)
      routines.save(owner, undefined, {
        name: `Live ${index}`,
        instruction: "Do it.",
        active: true,
        timezone: "UTC",
        trigger: { kind: "webhook", eventType: null, filters: [], secretCiphertext: "c3RvcmVk" },
      });
  }

  return {
    storeLiveRoutes,
    host,
    routines,
    cipher,
    relay,
    runRequests,
    owners,
    /** What the database holds as the signing secret of the routine's webhook route. */
    storedSecret(owner: EventRoutineOwner, routineId: string): unknown {
      const table = owner.kind === "agent" ? "projection_routine_webhooks" : "projection_channel_routine_webhooks";
      return database.connection.prepare(`SELECT secret_ciphertext FROM ${table} WHERE routine_id = ?`).get(routineId)
        ?.secret_ciphertext;
    },
    /** A delivery to the routine's route that is signed with `key`. */
    delivery(owner: EventRoutineOwner, routineId: string, key: string) {
      const record = routines.get(owner, routineId);
      if (record?.trigger.kind !== "webhook") throw new Error("The routine has no webhook.");
      const timestamp = String(Math.floor(Date.now() / 1000));
      const deliveryId = "delivery-forged";
      const body = new TextEncoder().encode(JSON.stringify({ type: "news.breaking", data: {} }));
      return {
        routeId: record.trigger.routeId,
        deliveryId,
        timestamp,
        signature: signWebhookBody(key, timestamp, deliveryId, body),
        body,
      };
    },
    close: async () => {
      database.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}
