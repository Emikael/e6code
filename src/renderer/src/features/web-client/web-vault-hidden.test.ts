import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { VaultSaveInput } from "@openbot/contracts/ipc";
import { VAULT_V4_ROUTES } from "@openbot/contracts/team-protocol/vault-v4";
import { describe, expect, it } from "vitest";
import { webVaultCalls } from "./web-vault";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
};
const hidden: HiddenFeatures = { ...none, "vault-cards": true };

const wire = {
  status: "ready",
  items: [
    { id: "login-1", kind: "login", website: "a.test", username: "u", notes: "", hasPassword: true, hasTwoStep: false },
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
};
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

function calls(table: HiddenFeatures) {
  const sent: string[] = [];
  const vault = webVaultCalls(
    () => (_method, path, decode) => {
      sent.push(path);
      return Promise.resolve(decode(path === VAULT_V4_ROUTES.reveal ? { value: "x" } : wire));
    },
    () => () => undefined,
    4,
    false,
    table,
  );
  return { sent, vault };
}

describe("the web client's Vault of a host that still has cards", () => {
  it("lists only the login while the cards are hidden, and both when the entry is flipped", async () => {
    expect((await calls(hidden).vault.list()).items.map((item) => item.id)).toEqual(["login-1"]);
    expect((await calls(none).vault.list()).items.map((item) => item.id)).toEqual(["login-1", "card-1"]);
  });

  it("sends nothing for a card save, a card number, code or listed card, and still reveals a login password", async () => {
    const { sent, vault } = calls(hidden);
    await vault.list();
    sent.length = 0;
    await expect(vault.save(cardSave)).rejects.toThrow(/not available in this build/u);
    await expect(vault.reveal({ id: "x", field: "number" })).rejects.toThrow(/not available in this build/u);
    await expect(vault.reveal({ id: "x", field: "securityCode" })).rejects.toThrow(/not available in this build/u);
    await expect(vault.remove("card-1")).rejects.toThrow(/not available in this build/u);
    expect(sent).toEqual([]);
    expect(await vault.reveal({ id: "login-1", field: "password" })).toBe("x");
  });

  it("resets by deleting the visible login, never with the peer's own reset", async () => {
    const { sent, vault } = calls(hidden);
    await vault.reset();
    expect(sent).toEqual([VAULT_V4_ROUTES.list, VAULT_V4_ROUTES.delete]);
  });

  it("uses the peer's own reset when the entry is flipped", async () => {
    const { sent, vault } = calls(none);
    await vault.reset();
    expect(sent).toEqual([VAULT_V4_ROUTES.reset]);
  });
});
