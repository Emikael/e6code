import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { resetWithoutCards, vaultCardGuard } from "@openbot/contracts/hidden-vault";
import type { VaultItemSummary, VaultSaveInput, VaultState } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
};
const hidden: HiddenFeatures = { ...none, "vault-cards": true };

const login: VaultItemSummary = {
  id: "login-1",
  kind: "login",
  website: "example.test",
  username: "a",
  notes: "",
  hasPassword: true,
  hasTwoStep: false,
};
const contact: VaultItemSummary = {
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
};
const card: VaultItemSummary = {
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
};
const state = (items: VaultItemSummary[]): VaultState => ({ status: "ready", items });
const cardSave: VaultSaveInput = {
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

const loginSave: VaultSaveInput = {
  kind: "login",
  id: null,
  website: "example.test",
  username: "a",
  notes: "",
  password: "p",
};

describe("vaultCardGuard", () => {
  it("lists exactly the logins and contacts of a peer's list while the cards are hidden", () => {
    const guard = vaultCardGuard(hidden);
    expect(guard.filter(state([login, card, contact])).items.map((item) => item.id)).toEqual(["login-1", "contact-1"]);
  });

  it("lists everything again when the entry is flipped", () => {
    const guard = vaultCardGuard(none);
    expect(guard.filter(state([login, card, contact])).items.map((item) => item.id)).toEqual([
      "login-1",
      "card-1",
      "contact-1",
    ]);
  });

  it("refuses a card save, a card number or code reveal, and the delete or reveal of a card it has seen", () => {
    const guard = vaultCardGuard(hidden);
    guard.filter(state([login, card]));
    expect(guard.refusesSave(cardSave)).toBe(true);
    expect(guard.refusesSave(loginSave)).toBe(false);
    expect(guard.refusesRemove("card-1")).toBe(true);
    expect(guard.refusesRemove("login-1")).toBe(false);
    expect(guard.refusesReveal({ id: "anything", field: "number" })).toBe(true);
    expect(guard.refusesReveal({ id: "anything", field: "securityCode" })).toBe(true);
    expect(guard.refusesReveal({ id: "card-1", field: "password" })).toBe(true);
    expect(guard.refusesReveal({ id: "login-1", field: "password" })).toBe(false);
  });

  it("refuses nothing when the entry is flipped", () => {
    const guard = vaultCardGuard(none);
    guard.filter(state([card]));
    expect(guard.refusesSave(cardSave)).toBe(false);
    expect(guard.refusesRemove("card-1")).toBe(false);
    expect(guard.refusesReveal({ id: "card-1", field: "number" })).toBe(false);
  });
});

describe("resetWithoutCards", () => {
  it("deletes each visible item one by one and never sends a whole-vault reset to the peer", async () => {
    const guard = vaultCardGuard(hidden);
    const peer = new Map<string, VaultItemSummary>([login, card, contact].map((item) => [item.id, item]));
    const sent: string[] = [];
    const result = await resetWithoutCards(guard, {
      list: async () => {
        sent.push("list");
        return state([...peer.values()]);
      },
      remove: async (id) => {
        sent.push(`delete ${id}`);
        peer.delete(id);
        return state([...peer.values()]);
      },
    });
    expect(sent).toEqual(["list", "delete login-1", "delete contact-1"]);
    expect([...peer.keys()]).toEqual(["card-1"]);
    expect(result.items).toEqual([]);
  });
});
