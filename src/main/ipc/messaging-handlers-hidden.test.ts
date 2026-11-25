// @vitest-environment node

import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { IPC_ENDPOINTS } from "@openbot/contracts/ipc";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerIpcGroup } from "./define-ipc-group";
import { type MessagingIpcDependencies, messagingIpcHandlers } from "./messaging-handlers";

const { registrations } = vi.hoisted(() => ({
  registrations: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle(channel: string, listener: (event: unknown, payload?: unknown) => unknown) {
      registrations.set(channel, listener);
    },
  },
}));

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
};
const event = { senderFrame: { url: "openbot-app://app/index.html" }, sender: { id: 1 } };
const used: string[] = [];

/** Every service the handlers could reach: touching one is recorded, and calling one fails. */
function standIn(path: string): () => undefined {
  const target = () => undefined;
  return new Proxy(target, {
    get: (_t, key) => (key === "then" || typeof key === "symbol" ? undefined : standIn(`${path}.${String(key)}`)),
    apply: () => {
      used.push(path);
      throw new Error("The service was used.");
    },
  });
}

const CHANNELS = Object.values(IPC_ENDPOINTS.messaging)
  .filter((endpoint) => endpoint.kind === "request")
  .map((endpoint) => endpoint.channel);

function register(hiddenFeatures: HiddenFeatures | undefined, withMessaging = true): void {
  const dependencies: MessagingIpcDependencies = {
    messaging: withMessaging ? Object.create(standIn("messaging")) : null,
    remoteServers: Object.create(standIn("remoteServers")),
    relayedInstalls: Object.create(standIn("relayedInstalls")),
    openExternal: async () => void used.push("openExternal"),
    ...(hiddenFeatures ? { hiddenFeatures } : {}),
  };
  const { messaging } = messagingIpcHandlers(dependencies);
  registerIpcGroup("messaging", messaging);
}

describe("the messaging IPC group", () => {
  beforeEach(() => {
    registrations.clear();
    used.length = 0;
  });

  it("has request channels (the contract has at least the Slack, Discord, Telegram and WhatsApp ones)", () => {
    expect(CHANNELS.length).toBeGreaterThan(40);
  });

  it("refuses every request channel, local or remote, before it touches a service, while the chat bridges are hidden", async () => {
    register({ ...none, "chat-bridges": true });
    expect([...registrations.keys()].sort()).toEqual([...CHANNELS].sort());
    for (const channel of CHANNELS) {
      for (const payload of [
        undefined,
        { serverId: "local", payload: null },
        { serverId: "remote-1", payload: null },
      ]) {
        await expect(
          Promise.resolve().then(() => registrations.get(channel)?.(event, payload)),
          channel,
        ).rejects.toThrow(/not available in this build/u);
      }
    }
    expect(used).toEqual([]);
  });

  it("refuses every channel when there is no messaging service at all, even with the entry flipped", async () => {
    register(none, false);
    expect([...registrations.keys()].sort()).toEqual([...CHANNELS].sort());
    for (const channel of CHANNELS)
      await expect(
        Promise.resolve().then(() => registrations.get(channel)?.(event, undefined)),
        channel,
      ).rejects.toThrow(/not available in this build/u);
    expect(used).toEqual([]);
  });

  it("is the real handler again when the entry is flipped (a Slack overview reaches the service)", async () => {
    register(none);
    await Promise.resolve()
      .then(() => registrations.get("messaging:get-slack-overview")?.(event, undefined))
      .catch(() => undefined);
    expect(used).toEqual(["messaging.slackOverview"]);
  });
});
