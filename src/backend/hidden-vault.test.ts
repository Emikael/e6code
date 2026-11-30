import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { vaultCardGuard } from "@openbot/contracts/hidden-vault";
import type { VaultItemSummary, VaultState } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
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

  it("makes a remote Vault read-only while the cards are hidden, and not when the entry is flipped", () => {
    expect(vaultCardGuard(hidden).readOnly()).toBe(true);
    expect(vaultCardGuard(none).readOnly()).toBe(false);
  });
});
