// @vitest-environment node

import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { IPC_ENDPOINTS } from "@openbot/contracts/ipc";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { crmIpcHandlers } from "./crm-handlers";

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
const used: string[] = [];

/** Every store or server the handlers could reach: touching one is recorded, and calling one fails. */
function standIn(path: string): () => undefined {
  const target = () => undefined;
  return new Proxy(target, {
    get: (_t, key) => (key === "then" || typeof key === "symbol" ? undefined : standIn(`${path}.${String(key)}`)),
    apply: () => {
      used.push(path);
      throw new Error("The store was used.");
    },
  });
}

const CHANNELS = [
  "crm:overview",
  "crm:customers",
  "crm:payments",
  "crm:activity",
  "crm:apply",
  "crm:source-connect",
  "crm:source-disconnect",
  "crm:source-sync",
  "crm:settings",
  "crm:set-settings",
];

function register(hiddenFeatures: HiddenFeatures, withCrm = true): void {
  const dependencies: Parameters<typeof crmIpcHandlers>[0] = {
    crm: withCrm ? Object.create(standIn("crm")) : null,
    remoteServers: Object.create(standIn("remoteServers")),
    hiddenFeatures,
  };
  const { crm } = crmIpcHandlers(dependencies);
  crm.overview(CHANNELS[0] ?? "");
  crm.customers(CHANNELS[1] ?? "");
  crm.payments(CHANNELS[2] ?? "");
  crm.activity(CHANNELS[3] ?? "");
  crm.apply(CHANNELS[4] ?? "");
  crm.sourceConnect(CHANNELS[5] ?? "");
  crm.sourceDisconnect(CHANNELS[6] ?? "");
  crm.sourceSync(CHANNELS[7] ?? "");
  crm.settings(CHANNELS[8] ?? "");
  crm.setSettings(CHANNELS[9] ?? "");
}

describe("the crm IPC group", () => {
  beforeEach(() => {
    registrations.clear();
    used.length = 0;
  });

  it("has the ten channels that the contract lists", () => {
    const listed = Object.values(IPC_ENDPOINTS.crm)
      .filter((endpoint) => endpoint.kind === "request")
      .map((endpoint) => endpoint.channel);
    expect([...listed].sort()).toEqual([...CHANNELS].sort());
  });

  it("refuses every channel when the CRM is hidden, local or remote, before it touches a store or a server", async () => {
    register({ ...none, crm: true });
    expect([...registrations.keys()].sort()).toEqual([...CHANNELS].sort());
    for (const channel of CHANNELS) {
      for (const payload of [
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

  it("refuses every channel when there is no CRM at all (it was not started), even with the entry flipped", async () => {
    register(none, false);
    for (const channel of CHANNELS) {
      await expect(
        Promise.resolve().then(() => registrations.get(channel)?.(event, { serverId: "local", payload: null })),
        channel,
      ).rejects.toThrow(/not available in this build/u);
    }
    expect(used).toEqual([]);
  });

  it("is the real handler again when the entry is flipped (a local overview reaches the store)", async () => {
    register(none);
    await Promise.resolve()
      .then(() => registrations.get("crm:overview")?.(event, { serverId: "local", payload: null }))
      .catch(() => undefined);
    expect(used).toEqual(["crm.overview"]);
  });
});
