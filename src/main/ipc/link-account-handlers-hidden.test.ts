// @vitest-environment node

import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { IPC_ENDPOINTS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type LinkAccountIpcDependencies, linkAccountIpcHandlers } from "./link-account-handlers";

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
  "github-connector": false,
};
const event = { senderFrame: { url: "openbot-app://app/index.html" }, sender: { id: 1 } };
const CHANNELS = ["link-account:status", "link-account:connect", "link-account:cancel", "link-account:disconnect"];
const used: string[] = [];
const idle = { state: "disconnected", email: null, error: null } as const;

function service(): NonNullable<LinkAccountIpcDependencies["linkAccount"]> {
  return {
    status: () => {
      used.push("status");
      return idle;
    },
    connect: () => {
      used.push("connect");
      return Effect.succeed(idle);
    },
    cancel: () => {
      used.push("cancel");
      return idle;
    },
    disconnect: () => {
      used.push("disconnect");
      return Effect.succeed(idle);
    },
  };
}

function register(dependencies: LinkAccountIpcDependencies): void {
  const { linkAccount } = linkAccountIpcHandlers(dependencies);
  linkAccount.status(CHANNELS[0] ?? "");
  linkAccount.connect(CHANNELS[1] ?? "");
  linkAccount.cancel(CHANNELS[2] ?? "");
  linkAccount.disconnect(CHANNELS[3] ?? "");
}

describe("the linkAccount IPC group", () => {
  beforeEach(() => {
    registrations.clear();
    used.length = 0;
  });

  it("has the four request channels that the contract lists", () => {
    const listed = Object.values(IPC_ENDPOINTS.linkAccount)
      .filter((endpoint) => endpoint.kind === "request")
      .map((endpoint) => endpoint.channel);
    expect([...listed].sort()).toEqual([...CHANNELS].sort());
  });

  it("refuses every channel while the Vault cards are hidden, before the service is touched", async () => {
    register({ linkAccount: service(), hiddenFeatures: { ...none, "vault-cards": true } });
    expect([...registrations.keys()].sort()).toEqual([...CHANNELS].sort());
    for (const channel of CHANNELS) {
      await expect(
        Promise.resolve().then(() => registrations.get(channel)?.(event)),
        channel,
      ).rejects.toThrow(/not available in this build/u);
    }
    expect(used).toEqual([]);
  });

  it("refuses every channel when there is no service at all, even with the entry flipped", async () => {
    register({ linkAccount: null, hiddenFeatures: none });
    for (const channel of CHANNELS) {
      await expect(
        Promise.resolve().then(() => registrations.get(channel)?.(event)),
        channel,
      ).rejects.toThrow(/not available in this build/u);
    }
  });

  it("reaches the service again when the entry is flipped", async () => {
    register({ linkAccount: service(), hiddenFeatures: none });
    await registrations.get("link-account:status")?.(event);
    await registrations.get("link-account:cancel")?.(event);
    expect(used).toEqual(["status", "cancel"]);
  });
});
