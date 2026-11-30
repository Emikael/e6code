// @vitest-environment node

import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { IPC_ENDPOINTS } from "@openbot/contracts/ipc";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hostedSiteIpcHandlers } from "./hosted-site-handlers";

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

const BY_NAME = {
  list: "hosted-sites:list",
  chooseDirectory: "hosted-sites:choose-directory",
  publish: "hosted-sites:publish",
  replace: "hosted-sites:replace",
  delete: "hosted-sites:delete",
} as const;

function register(hiddenFeatures: HiddenFeatures): void {
  const dependencies: Parameters<typeof hostedSiteIpcHandlers>[0] = {
    hostedSites: Object.create(standIn("hostedSites")),
    remoteServers: Object.create(standIn("remoteServers")),
    getMainWindow: () => {
      used.push("getMainWindow");
      return null;
    },
    translate: () => "",
    hiddenFeatures,
  };
  const { hostedSites } = hostedSiteIpcHandlers(dependencies);
  hostedSites.list(BY_NAME.list);
  hostedSites.chooseDirectory(BY_NAME.chooseDirectory);
  hostedSites.publish(BY_NAME.publish);
  hostedSites.replace(BY_NAME.replace);
  hostedSites.delete(BY_NAME.delete);
}

const CHANNELS = Object.values(IPC_ENDPOINTS.hostedSites)
  .filter((endpoint) => endpoint.kind === "request")
  .map((endpoint) => endpoint.channel);

describe("the hostedSites IPC group", () => {
  beforeEach(() => {
    registrations.clear();
    used.length = 0;
  });

  it("has the five channels that the contract lists", () => {
    expect(CHANNELS.sort()).toEqual([
      "hosted-sites:choose-directory",
      "hosted-sites:delete",
      "hosted-sites:list",
      "hosted-sites:publish",
      "hosted-sites:replace",
    ]);
  });

  it("refuses every channel when hosted sites are hidden, before it touches a service, a dialog or a remote server", async () => {
    register({ ...none, "hosted-sites": true });
    expect([...registrations.keys()].sort()).toEqual([...CHANNELS].sort());
    for (const channel of CHANNELS) {
      await expect(
        Promise.resolve().then(() => registrations.get(channel)?.(event, {})),
        channel,
      ).rejects.toThrow(/not supported by this connection|not available/u);
    }
    expect(used).toEqual([]);
  });

  it("is the real handler again when the entry is flipped (a local list reaches the service)", async () => {
    register(none);
    await Promise.resolve()
      .then(() => registrations.get("hosted-sites:list")?.(event, { serverId: "local", payload: null }))
      .catch(() => undefined);
    expect(used).toEqual(["hostedSites.list"]);
  });
});
