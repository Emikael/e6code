// @vitest-environment node

import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { IPC_ENDPOINTS } from "@openbot/contracts/ipc";
import { VAULT_V2_CAPABILITY } from "@openbot/contracts/team-protocol/vault-v2";
import { VAULT_V3_CAPABILITY } from "@openbot/contracts/team-protocol/vault-v3";
import { VAULT_V4_CAPABILITY, VAULT_V4_ROUTES } from "@openbot/contracts/team-protocol/vault-v4";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VaultService } from "../vault-service";
import { type VaultIpcDependencies, vaultIpcHandlers } from "./vault-handlers";

const { registrations } = vi.hoisted(() => ({
  registrations: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
}));

vi.mock("electron", () => ({
  clipboard: { writeText: () => undefined },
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
const hidden: HiddenFeatures = { ...none, "vault-cards": true };
const event = { senderFrame: { url: "openbot-app://app/index.html" }, sender: { id: 1 } };
const REMOTE = "remote-1";

interface WireItem {
  id: string;
  kind: "login" | "card" | "contact";
  [field: string]: unknown;
}

/** A remote host from before HIDE-1: it lists, saves, reveals and resets cards like any other item. */
function peer() {
  const items = new Map<string, WireItem>([
    [
      "login-1",
      {
        id: "login-1",
        kind: "login",
        website: "a.test",
        username: "u",
        notes: "",
        hasPassword: true,
        hasTwoStep: false,
      },
    ],
    [
      "card-1",
      {
        id: "card-1",
        kind: "card",
        label: "Visa",
        nameOnCard: "A B",
        brand: "visa",
        last4: "4242",
        expMonth: 1,
        expYear: 2040,
        billingContactId: null,
        fillSites: [],
      },
    ],
    [
      "contact-1",
      {
        id: "contact-1",
        kind: "contact",
        label: "Home",
        fullName: "A B",
        address: "",
        address2: "",
        city: "",
        region: "",
        postalCode: "",
        country: "US",
        phone: "",
        email: "",
      },
    ],
  ]);
  const requests: string[] = [];
  const wire = () => ({ status: "ready", items: [...items.values()] });
  const request: VaultIpcDependencies["remoteServers"]["request"] = (_server, path, decoder, init) => {
    const body = init?.body;
    const id = typeof body === "object" && body !== null && "id" in body && typeof body.id === "string" ? body.id : "";
    requests.push(`${path.split("/").pop()} ${id}`.trim());
    if (path === VAULT_V4_ROUTES.delete && id) items.delete(id);
    if (path === VAULT_V4_ROUTES.reset) items.clear();
    if (path === VAULT_V4_ROUTES.reveal) return Effect.sync(() => decoder({ value: "secret-value" }));
    return Effect.sync(() => decoder(wire()));
  };
  return { items, requests, request };
}

function register(hiddenFeatures: HiddenFeatures, request: VaultIpcDependencies["remoteServers"]["request"]) {
  const { vault } = vaultIpcHandlers({
    vault: Object.create(VaultService.prototype),
    hiddenFeatures,
    getMainWindow: () => null,
    translate: () => "",
    remoteServers: {
      supportsCapability: (_server, capability) =>
        [VAULT_V2_CAPABILITY, VAULT_V3_CAPABILITY, VAULT_V4_CAPABILITY].some((entry) => entry === capability),
      request,
    },
  });
  vault.hostList(IPC_ENDPOINTS.vault.hostList.channel);
  vault.hostSave(IPC_ENDPOINTS.vault.hostSave.channel);
  vault.hostDelete(IPC_ENDPOINTS.vault.hostDelete.channel);
  vault.hostReveal(IPC_ENDPOINTS.vault.hostReveal.channel);
  vault.hostCopy(IPC_ENDPOINTS.vault.hostCopy.channel);
  vault.hostReset(IPC_ENDPOINTS.vault.hostReset.channel);
  vault.hostImportCsv(IPC_ENDPOINTS.vault.hostImportCsv.channel);
}

const call = (channel: string, payload: unknown) =>
  Promise.resolve().then(() => registrations.get(channel)?.(event, { serverId: REMOTE, payload }));
const ids = (state: unknown): string[] => {
  if (typeof state !== "object" || state === null || !("items" in state) || !Array.isArray(state.items))
    throw new Error("Not a Vault state.");
  return state.items.map((item) => (typeof item === "object" && item !== null && "id" in item ? String(item.id) : ""));
};
const cardSave = {
  kind: "card",
  id: null,
  label: "Visa",
  nameOnCard: "A B",
  expMonth: 1,
  expYear: 2040,
  billingContactId: null,
  number: "4242424242424242",
  securityCode: "123",
};

const loginSave = {
  kind: "login",
  id: null,
  website: "https://a.test",
  username: "u",
  notes: "",
  password: "p",
};

describe("the Vault IPC group on a remote host that still has cards", () => {
  beforeEach(() => registrations.clear());

  it("lists exactly the login and the contact while the cards are hidden", async () => {
    const remote = peer();
    register(hidden, remote.request);
    expect(ids(await call(IPC_ENDPOINTS.vault.hostList.channel, null))).toEqual(["login-1", "contact-1"]);
  });

  it("lists the card again, unchanged, when the entry is flipped", async () => {
    const remote = peer();
    register(none, remote.request);
    expect(ids(await call(IPC_ENDPOINTS.vault.hostList.channel, null))).toEqual(["login-1", "card-1", "contact-1"]);
  });

  it("is read-only while the cards are hidden: an unlisted id, a linked contact, a save, a reveal and a reset send no request", async () => {
    const remote = peer();
    register(hidden, remote.request);
    // No list was read first, so no id is known to this client.
    const refused = [
      ["delete of an id that was never listed", IPC_ENDPOINTS.vault.hostDelete.channel, "card-1"],
      ["delete of a contact that a card is billed to", IPC_ENDPOINTS.vault.hostDelete.channel, "contact-1"],
      ["delete of a login", IPC_ENDPOINTS.vault.hostDelete.channel, "login-1"],
      ["card save", IPC_ENDPOINTS.vault.hostSave.channel, cardSave],
      ["login save", IPC_ENDPOINTS.vault.hostSave.channel, loginSave],
      ["card number reveal", IPC_ENDPOINTS.vault.hostReveal.channel, { id: "x", field: "number" }],
      ["login password reveal", IPC_ENDPOINTS.vault.hostReveal.channel, { id: "login-1", field: "password" }],
      ["copy", IPC_ENDPOINTS.vault.hostCopy.channel, { id: "login-1", field: "password" }],
      ["reset", IPC_ENDPOINTS.vault.hostReset.channel, null],
      ["CSV import", IPC_ENDPOINTS.vault.hostImportCsv.channel, null],
    ] as const;
    for (const [name, channel, payload] of refused)
      await expect(call(channel, payload), name).rejects.toThrow(/not available in this build/u);
    expect(remote.requests).toEqual([]);
    expect([...remote.items.keys()]).toEqual(["login-1", "card-1", "contact-1"]);
  });

  it("still lists the peer's Vault (without the card) while the cards are hidden", async () => {
    const remote = peer();
    register(hidden, remote.request);
    expect(ids(await call(IPC_ENDPOINTS.vault.hostList.channel, null))).toEqual(["login-1", "contact-1"]);
    expect(remote.requests).toEqual(["list"]);
  });

  it("reveals and deletes on the peer again when the entry is flipped", async () => {
    const remote = peer();
    register(none, remote.request);
    expect(await call(IPC_ENDPOINTS.vault.hostReveal.channel, { id: "login-1", field: "password" })).toBe(
      "secret-value",
    );
    expect(ids(await call(IPC_ENDPOINTS.vault.hostDelete.channel, "login-1"))).toEqual(["card-1", "contact-1"]);
  });

  it("sends the peer's own reset when the entry is flipped", async () => {
    const remote = peer();
    register(none, remote.request);
    await call(IPC_ENDPOINTS.vault.hostReset.channel, null);
    expect(remote.requests).toEqual(["reset"]);
  });
});
