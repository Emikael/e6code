// @vitest-environment node

import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { VaultSaveInput } from "@openbot/contracts/ipc";
import { redactText } from "@openbot/logging";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VaultService } from "./vault-service";
import { realVaultFileOps, type VaultFileOps, VaultStore } from "./vault-store";

const cipher = {
  encrypt: (value: string) => Buffer.from(value, "utf8").reverse(),
  decrypt: (value: Buffer) => Buffer.from(value).reverse().toString("utf8"),
};
const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "vault-cards": true };

const AGENT = { id: "agent-1", name: "Ada" };
const LOGIN = {
  kind: "login" as const,
  id: null,
  website: "https://example.com",
  username: "ada",
  notes: "",
  password: "vault-login-secret-9",
};
const CONTACT = {
  kind: "contact" as const,
  id: null,
  label: "Home",
  fullName: "Ada Lovelace",
  address: "1 Main St",
  address2: "",
  city: "London",
  region: "",
  postalCode: "N1",
  country: "GB",
  phone: "",
  email: "ada@example.com",
};
const CARD: Extract<VaultSaveInput, { kind: "card" }> = {
  kind: "card",
  id: null,
  label: "Work",
  nameOnCard: "Ada Lovelace",
  expMonth: 12,
  expYear: 2034,
  billingContactId: null,
  number: "4000056655665556",
  securityCode: "123",
};

let directory: string;
let path: string;
const hash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "openbot-vault-hidden-"));
  path = join(directory, "openbot-vault-v1.json");
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function open(hiddenFeatures: HiddenFeatures): Promise<VaultService> {
  const vault = new VaultService({ store: new VaultStore(path, cipher), canPersist: () => true, hiddenFeatures });
  await Effect.runPromise(vault.load());
  return vault;
}

/** A vault file with a login, a contact and a card that is billed to the contact, written while cards were not hidden. */
async function seeded(): Promise<{ cardId: string; contactId: string; loginId: string }> {
  const vault = await open(none);
  await Effect.runPromise(vault.save(LOGIN));
  const afterContact = await Effect.runPromise(vault.save(CONTACT));
  const contactId = afterContact.items.find((item) => item.kind === "contact")?.id ?? "";
  const afterCard = await Effect.runPromise(vault.save({ ...CARD, billingContactId: contactId }));
  return {
    cardId: afterCard.items.find((item) => item.kind === "card")?.id ?? "",
    contactId,
    loginId: afterCard.items.find((item) => item.kind === "login")?.id ?? "",
  };
}

const bytes = () => readFile(path);
/** What the file holds, decrypted: the proof that a card is still there. */
async function stored(): Promise<{ cards: unknown[]; logins: unknown[]; contacts: unknown[] }> {
  const envelope = JSON.parse(await readFile(path, "utf8"));
  return JSON.parse(cipher.decrypt(Buffer.from(envelope.record, "base64")));
}

describe("the Vault service while payment cards are hidden", () => {
  it("shows the card everywhere before (the control): list, list_vault_items, cardSecret, hasCards and reveal", async () => {
    const { cardId } = await seeded();
    const vault = await open(none);
    expect(vault.state().items.map((item) => item.kind)).toEqual(["login", "card", "contact"]);
    expect(vault.items.listForAgent(AGENT.id).cards.map((card) => card.id)).toEqual([cardId]);
    expect(vault.items.hasCards(AGENT.id)).toBe(true);
    expect(vault.items.cardSecret(cardId, AGENT.id)?.number).toBe("4000056655665556");
    expect(vault.reveal({ id: cardId, field: "number" })).toBe("4000056655665556");
    expect(vault.reveal({ id: cardId, field: "securityCode" })).toBe("123");
  });

  it("shows no card anywhere, and logins and contacts as before", async () => {
    const { cardId, loginId } = await seeded();
    const vault = await open(hidden);
    expect(vault.state().items.map((item) => item.kind)).toEqual(["login", "contact"]);
    expect(JSON.stringify(vault.state())).not.toContain("4000056655665556");
    expect(vault.items.listForAgent(AGENT.id).cards).toEqual([]);
    expect(vault.items.listForAgent(AGENT.id).logins.map((login) => login.id)).toEqual([loginId]);
    expect(vault.items.listForAgent(AGENT.id).contacts).toHaveLength(1);
    expect(vault.items.hasCards(AGENT.id)).toBe(false);
    expect(vault.items.hasContacts(AGENT.id)).toBe(true);
    expect(vault.items.cardSecret(cardId, AGENT.id)).toBeNull();
    expect(vault.items.cardFillApproved(cardId, "https://shop.example", ["main"])).toBe(false);
    expect(vault.reveal({ id: loginId, field: "password" })).toBe("vault-login-secret-9");
  });

  it("refuses to reveal the card number or security code, as for an item that is not there", async () => {
    const { cardId } = await seeded();
    const vault = await open(hidden);
    expect(() => vault.reveal({ id: cardId, field: "number" })).toThrow();
    expect(() => vault.reveal({ id: cardId, field: "securityCode" })).toThrow();
  });

  it("refuses to save, edit, enter or approve a card, and to delete it by its id, for a person and for an agent", async () => {
    const { cardId } = await seeded();
    const vault = await open(hidden);
    await expect(Effect.runPromise(vault.save(CARD))).rejects.toThrow();
    await expect(Effect.runPromise(vault.save({ ...CARD, id: cardId, label: "Renamed" }))).rejects.toThrow();
    await expect(Effect.runPromise(vault.delete(cardId))).rejects.toThrow();
    await expect(
      Effect.runPromise(vault.items.save({ kind: "card", id: cardId, label: "Renamed" }, AGENT)),
    ).rejects.toThrow();
    await expect(
      Effect.runPromise(vault.items.addEntered({ ...CARD, label: "New", id: null }, AGENT)),
    ).rejects.toThrow();
    expect(await Effect.runPromise(vault.items.delete(cardId, AGENT.id))).toBeNull();
    await expect(
      Effect.runPromise(vault.items.approveCardFill(cardId, "https://shop.example", ["main"])),
    ).rejects.toThrow();
  });

  it("leaves the stored vault bytes exactly as they were (hash before and after every read and every refused write)", async () => {
    const { cardId } = await seeded();
    const before = hash(await bytes());
    const vault = await open(hidden);
    vault.state();
    vault.items.listForAgent(AGENT.id);
    vault.items.cardSecret(cardId, AGENT.id);
    expect(() => vault.reveal({ id: cardId, field: "number" })).toThrow();
    await Effect.runPromise(vault.save(CARD)).catch(() => undefined);
    await Effect.runPromise(vault.delete(cardId)).catch(() => undefined);
    await Effect.runPromise(vault.items.approveCardFill(cardId, "https://shop.example", ["main"])).catch(
      () => undefined,
    );
    expect(hash(await bytes())).toBe(before);
  });

  it("does not touch a card when a contact is deleted (the card keeps its billing contact link)", async () => {
    const { contactId } = await seeded();
    const cardsBefore = (await stored()).cards;
    const vault = await open(hidden);
    await Effect.runPromise(vault.delete(contactId));
    expect((await stored()).cards).toEqual(cardsBefore);
  });

  it("keeps the cards when the Vault is reset, and everything else is gone", async () => {
    await seeded();
    const cardsBefore = (await stored()).cards;
    const vault = await open(hidden);
    await Effect.runPromise(vault.reset());
    const after = await stored();
    expect(after.cards).toEqual(cardsBefore);
    expect(after.logins).toEqual([]);
    expect(after.contacts).toEqual([]);
  });

  it("brings the card back unchanged when the entry is flipped", async () => {
    const { cardId } = await seeded();
    const before = await stored();
    await open(hidden);
    const vault = await open(none);
    expect(vault.items.cardSecret(cardId, AGENT.id)?.number).toBe("4000056655665556");
    expect((await stored()).cards).toEqual(before.cards);
  });

  it("still scrubs the card number from text (secret scrubbing is kept for logins and cards)", async () => {
    await seeded();
    await open(hidden);
    const redacted = redactText("typed vault-login-secret-9 and 4000056655665556 and 4000 0566 5566 5556");
    expect(redacted).not.toContain("vault-login-secret-9");
    expect(redacted).not.toContain("4000056655665556");
    expect(redacted).not.toContain("4000 0566 5566 5556");
  });

  it("saves, lists and deletes a login and a contact exactly as before", async () => {
    const vault = await open(hidden);
    await Effect.runPromise(vault.save(LOGIN));
    const state = await Effect.runPromise(vault.save(CONTACT));
    expect(state.items.map((item) => item.kind)).toEqual(["login", "contact"]);
    const id = state.items[0]?.id ?? "";
    expect(vault.reveal({ id, field: "password" })).toBe("vault-login-secret-9");
    const after = await Effect.runPromise(vault.delete(id));
    expect(after.items.map((item) => item.kind)).toEqual(["contact"]);
  });
});

describe("a reset of a Vault file that cannot be read", () => {
  const otherCipher = {
    encrypt: (value: string) => Buffer.from(value, "utf8"),
    decrypt: () => {
      throw new Error("not this key");
    },
  };

  /** The file of `seeded()` (a login, a contact and a card), opened with a cipher that cannot decrypt it. */
  async function unreadable(
    hiddenFeatures: HiddenFeatures,
    backupName?: () => string,
    fileOps?: VaultFileOps,
  ): Promise<{ vault: VaultService; original: Buffer }> {
    await seeded();
    const original = await bytes();
    const vault = new VaultService({
      store: new VaultStore(path, otherCipher, {
        ...(backupName ? { backupName } : {}),
        ...(fileOps ? { fileOps } : {}),
      }),
      canPersist: () => true,
      hiddenFeatures,
    });
    await Effect.runPromise(vault.load());
    expect(vault.state().status).toBe("unreadable");
    return { vault, original };
  }

  const backups = async () => (await readdir(directory)).filter((name) => name.includes("unreadable-")).sort();

  for (const [name, table] of [
    ["while the cards are hidden", hidden],
    ["when the cards are shown", none],
  ] as const) {
    it(`keeps the original bytes under a new name and starts an empty Vault ${name}`, async () => {
      const { vault, original } = await unreadable(table);
      const state = await Effect.runPromise(vault.reset());
      expect(state.status).toBe("ready");
      expect(state.items).toEqual([]);
      const kept = await backups();
      expect(kept).toHaveLength(1);
      expect(hash(await readFile(join(directory, kept[0] ?? "")))).toBe(hash(original));
      await expect(readFile(path)).rejects.toThrow(/ENOENT/u);
    });
  }

  it("never overwrites a file that already has the backup name: it takes another name", async () => {
    const names = ["taken", "taken", "free"];
    let next = 0;
    const { vault, original } = await unreadable(hidden, () => `.unreadable-${names[next++] ?? "free"}`);
    await writeFile(`${path}.unreadable-taken`, "someone else's file");
    await Effect.runPromise(vault.reset());
    expect(await readFile(`${path}.unreadable-taken`, "utf8")).toBe("someone else's file");
    expect(hash(await readFile(`${path}.unreadable-free`))).toBe(hash(original));
  });

  it("refuses the reset, and leaves the file where it is, when no backup can be made", async () => {
    const { vault, original } = await unreadable(hidden, () => ".unreadable-taken");
    await writeFile(`${path}.unreadable-taken`, "someone else's file");
    await expect(Effect.runPromise(vault.reset())).rejects.toThrow();
    expect(hash(await bytes())).toBe(hash(original));
    expect(await readFile(`${path}.unreadable-taken`, "utf8")).toBe("someone else's file");
    expect(vault.state().status).toBe("unreadable");
  });

  /** The real operations, each one recorded by name. `fail` makes the named one throw (after it is recorded). */
  function recording(calls: string[], fail?: string): VaultFileOps {
    const wrap =
      <Args extends unknown[], Result>(name: string, run: (...args: Args) => Promise<Result>) =>
      async (...args: Args): Promise<Result> => {
        calls.push(name);
        if (fail === name) throw new Error(`${name} failed`);
        return run(...args);
      };
    return {
      createExclusive: wrap("copy", realVaultFileOps.createExclusive),
      syncFile: wrap("sync file", realVaultFileOps.syncFile),
      syncDirectory: wrap("sync folder", realVaultFileOps.syncDirectory),
      remove: wrap("unlink", realVaultFileOps.remove),
    };
  }

  it("writes the backup with mode 0600, then syncs the file, then its folder, and only then removes the original", async () => {
    const calls: string[] = [];
    const { vault } = await unreadable(hidden, undefined, recording(calls));
    await Effect.runPromise(vault.reset());
    expect(calls).toEqual(["copy", "sync file", "sync folder", "unlink"]);
    const [kept] = await backups();
    expect((await stat(join(directory, kept ?? ""))).mode & 0o777).toBe(0o600);
  });

  for (const failing of ["copy", "sync file", "sync folder"]) {
    it(`keeps the original and refuses the reset when the ${failing} fails, and removes only the partial copy`, async () => {
      const calls: string[] = [];
      const { vault, original } = await unreadable(hidden, undefined, recording(calls, failing));
      await expect(Effect.runPromise(vault.reset())).rejects.toThrow();
      // The only unlink allowed is the clean-up of the partial copy, after the failure: never one before it.
      const unlink = calls.indexOf("unlink");
      expect(unlink === -1 || unlink > calls.indexOf(failing)).toBe(true);
      expect(await backups()).toEqual([]);
      expect(hash(await bytes())).toBe(hash(original));
      expect(vault.state().status).toBe("unreadable");
    });
  }

  it("refuses a symlink as the file, leaves its target untouched and makes no backup", async () => {
    await seeded();
    const target = join(directory, "elsewhere.json");
    await writeFile(target, "the target");
    await rm(path);
    await symlink(target, path);
    const calls: string[] = [];
    const vault = new VaultService({
      store: new VaultStore(path, otherCipher, { fileOps: recording(calls) }),
      canPersist: () => true,
      hiddenFeatures: hidden,
    });
    await Effect.runPromise(vault.load());
    await expect(Effect.runPromise(vault.reset())).rejects.toThrow();
    expect(calls).toEqual([]);
    expect(await readFile(target, "utf8")).toBe("the target");
    expect(await backups()).toEqual([]);
  });

  it("removes the partial backup and keeps the original when the write fails after the exclusive open succeeded", async () => {
    const calls: string[] = [];
    const ops: VaultFileOps = {
      ...recording(calls),
      createExclusive: async (backup) => {
        calls.push("copy");
        const file = await realVaultFileOps.createExclusive(backup);
        return {
          write: async (bytes) => {
            // Half of the bytes reach the disk, then the write fails (a full disk, say).
            await file.write(bytes.subarray(0, Math.ceil(bytes.length / 2)));
            throw new Error("the disk is full");
          },
          close: () => file.close(),
        };
      },
    };
    const { vault, original } = await unreadable(hidden, undefined, ops);
    await expect(Effect.runPromise(vault.reset())).rejects.toThrow();
    expect(await backups()).toEqual([]);
    expect(hash(await bytes())).toBe(hash(original));
    expect(calls).not.toContain("sync file");
    expect(vault.state().status).toBe("unreadable");
  });
});
