import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { runCauseEffect } from "../backend/effect-boundary";
import { BitwardenConnectorService } from "./bitwarden-connector-service";
import { type OnePasswordClient, OnePasswordConnectorService } from "./onepassword-connector-service";
import { OnePasswordConnectorStore } from "./onepassword-connector-store";
import { EncryptedRecordStore } from "./password-managers/encrypted-record-store";
import {
  PROTON_PASS_SHARED_VAULT,
  type ProtonPassCliRunner,
  ProtonPassDriver,
  type ProtonPassRecord,
  protonPassRecordSchema,
} from "./password-managers/proton-pass-driver";

/**
 * E6 Code reads and writes items only in the vault, share or folder whose current name is exactly "Shared with E6 Code".
 * The name is checked at use time, on every list, search and item read, also for cached ids (SAFE-1, DATA-1): a token or
 * key that can see the vault of the installed OpenBot must not make E6 Code read it.
 */
const OTHER = "Shared with OpenBot";
const THIS = PROTON_PASS_SHARED_VAULT;
const ORIGIN = "https://example.com";

describe("1Password at use time", () => {
  let directory = "";
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  async function connected() {
    directory = await mkdtemp(join(tmpdir(), "e6-onepassword-use-"));
    const vaults = [
      { id: "vault-other", title: OTHER },
      { id: "vault-this", title: THIS },
    ];
    const read: string[] = [];
    const listed: string[] = [];
    const login = (id: string) => ({
      id,
      title: `Login ${id}`,
      category: "Login",
      websites: [{ url: ORIGIN, autofillBehavior: "AnywhereOnWebsite" }],
    });
    const client: OnePasswordClient = {
      vaults: { list: async () => vaults.map((vault) => ({ ...vault })) },
      items: {
        list: async (vaultId) => {
          listed.push(vaultId);
          return [login(vaultId === "vault-other" ? "item-other" : "item-this")];
        },
        get: async (vaultId, itemId) => {
          read.push(`${vaultId}/${itemId}`);
          return {
            fields: [
              { id: "username", fieldType: "Text", value: "user" },
              { id: "password", fieldType: "Concealed", value: `secret-of-${itemId}` },
            ],
            websites: [{ url: ORIGIN, autofillBehavior: "AnywhereOnWebsite" }],
          };
        },
      },
    };
    const store = new OnePasswordConnectorStore(join(directory, "connector.json"), {
      encrypt: (value: string) => Buffer.from(value),
      decrypt: (value: Buffer) => value.toString(),
    });
    const connector = new OnePasswordConnectorService({
      store,
      hostName: "fixture-host",
      appVersion: "0.0.0",
      cliInstall: null,
      openExternal: async () => undefined,
      createClient: async () => client,
    });
    await runCauseEffect(connector.connectWithToken("ops_fixture-token"));
    return { connector, vaults, read, listed };
  }

  it("indexes and lists only the vault named Shared with E6 Code, though the token sees both", async () => {
    const { connector, read, listed } = await connected();
    expect(listed).toEqual(["vault-this"]);
    expect(connector.status().vaultNames).toEqual([THIS]);
    const logins = await runCauseEffect(connector.loginsFor(ORIGIN));
    expect(logins?.map((entry) => entry.id)).toEqual(["item-this"]);
    expect(read.every((entry) => entry.startsWith("vault-this/"))).toBe(true);
  });

  it("refuses a direct read of an item id from the other product's vault", async () => {
    const { connector, read } = await connected();
    expect(await runCauseEffect(connector.secretFor("item-other", ORIGIN, "password"))).toBeNull();
    expect(read).toEqual([]);
    expect(await runCauseEffect(connector.secretFor("item-this", ORIGIN, "password"))).toBe("secret-of-item-this");
  });

  it("stops reading a vault that is renamed to the old name after it was indexed", async () => {
    const { connector, vaults, read } = await connected();
    const renamed = vaults.find((vault) => vault.id === "vault-this");
    if (renamed) renamed.title = OTHER;
    expect(await runCauseEffect(connector.secretFor("item-this", ORIGIN, "password"))).toBeNull();
    const logins = await runCauseEffect(connector.loginsFor(ORIGIN));
    expect(logins ?? []).toEqual([]);
    expect(read).toEqual([]);
  });
});

describe("Proton Pass at use time", () => {
  let directory = "";
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  async function connected() {
    directory = await mkdtemp(join(tmpdir(), "e6-proton-use-"));
    const vaults = [
      { name: OTHER, share_id: "share-other" },
      { name: THIS, share_id: "share-this" },
    ];
    const calls: string[][] = [];
    const runCli: ProtonPassCliRunner = async (_executable, args) => {
      calls.push([...args]);
      const done = (stdout: string) => ({ code: 0, stdout, stderr: "" });
      if (args[0] === "login") return done("");
      if (args[0] === "vault" && args[1] === "list") return done(JSON.stringify(vaults));
      if (args[0] === "item" && args[1] === "list") {
        const share = args[3] ?? "";
        const id = share === "share-other" ? "item-other" : "item-this";
        return done(JSON.stringify({ items: [{ id, share_id: share, title: `Login ${id}` }] }));
      }
      if (args[0] === "item" && args[1] === "view") {
        const target = args[2] ?? "";
        return done(JSON.stringify({ content: { urls: [ORIGIN], username: "user", password: `secret-of-${target}` } }));
      }
      return { code: 1, stdout: "", stderr: "fixture stops here" };
    };
    const store = new EncryptedRecordStore<ProtonPassRecord>({
      path: join(directory, "protonpass.json"),
      cipher: { encrypt: (value: string) => Buffer.from(value), decrypt: (value: Buffer) => value.toString() },
      decode: Schema.decodeUnknownSync(protonPassRecordSchema),
      unreadable: "unreadable",
    });
    await Effect.runPromise(
      store.write(
        {
          token: "pst_fixture::key",
          encryptionKey: "fixture-encryption-key",
          agentName: null,
          vaultNames: [OTHER, THIS],
          method: "key",
          expiresAt: null,
          connectedAt: 0,
        },
        () => true,
      ),
    );
    const driver = new ProtonPassDriver({
      store,
      dataDirectory: join(directory, "data"),
      hostName: "fixture-host",
      installCli: () => Effect.succeed("/fixture/pass-cli"),
      runCli,
    });
    return { driver, vaults, calls };
  }

  it("fetches and lists only the share named Shared with E6 Code, though the key sees both", async () => {
    const { driver, calls } = await connected();
    const logins = await runCauseEffect(driver.loginsFor(ORIGIN));
    expect(logins?.map((entry) => entry.id)).toEqual(["share-this:item-this"]);
    const touched = calls.flat().join(" ");
    expect(touched).not.toContain("share-other");
    expect(touched).not.toContain("item-other");
  });

  it("refuses a direct read of an item id from the other product's share", async () => {
    const { driver, calls } = await connected();
    expect(await runCauseEffect(driver.secretFor("share-other:item-other", ORIGIN, "password"))).toBeNull();
    expect(calls.flat().join(" ")).not.toContain("pass://share-other");
  });

  it("stops reading a share that is renamed to the old name after it was indexed", async () => {
    const { driver, vaults, calls } = await connected();
    await runCauseEffect(driver.loginsFor(ORIGIN));
    const renamed = vaults.find((vault) => vault.share_id === "share-this");
    if (renamed) renamed.name = OTHER;
    const viewsBefore = calls.filter((args) => args[0] === "item" && args[1] === "view").length;
    expect(await runCauseEffect(driver.secretFor("share-this:item-this", ORIGIN, "password"))).toBeNull();
    expect(calls.filter((args) => args[0] === "item" && args[1] === "view").length).toBe(viewsBefore);
  });
});

describe("Bitwarden at use time", () => {
  const FOLDER = "11111111-1111-1111-1111-111111111111";
  const ITEM = "22222222-2222-2222-2222-222222222222";

  it("stops reading a cached folder id after the folder is renamed to Shared with OpenBot", async () => {
    let folderName = THIS;
    const calls: string[][] = [];
    const connector = new BitwardenConnectorService({
      findCli: () => Effect.succeed({ executable: "/fixture/bw" }),
      runCli: async (_executable, args) => {
        calls.push(args);
        if (args[0] === "sync") return "Sync complete.";
        if (args[0] === "list" && args[1] === "folders") return JSON.stringify([{ id: FOLDER, name: folderName }]);
        if (args[0] === "list" && args[1] === "items")
          return JSON.stringify([
            {
              id: ITEM,
              name: "Login",
              type: 1,
              folderId: FOLDER,
              login: { username: "user", password: "pw", uris: [{ uri: ORIGIN, match: null }] },
            },
          ]);
        if (args[0] === "get" && args[1] === "item")
          return JSON.stringify({
            id: ITEM,
            name: "Login",
            type: 1,
            folderId: FOLDER,
            login: { username: "user", password: "pw", uris: [{ uri: ORIGIN, match: null }] },
          });
        return JSON.stringify([]);
      },
    });
    await Effect.runPromise(connector.connect("fixture-session-key"));
    const before = await Effect.runPromise(connector.loginsFor(ORIGIN));
    expect(before?.map((entry) => entry.id)).toEqual([ITEM]);
    folderName = OTHER;
    const itemReads = () =>
      calls.filter((args) => args[0] === "get" || (args[0] === "list" && args[1] === "items")).length;
    const readsBefore = itemReads();
    const after = await Effect.runPromise(Effect.result(connector.loginsFor(ORIGIN)));
    expect(after._tag === "Success" ? (after.success ?? []) : []).toEqual([]);
    const secret = await Effect.runPromise(Effect.result(connector.secretFor(ITEM, ORIGIN, "password")));
    expect(secret._tag === "Success" ? secret.success : null).toBeNull();
    expect(itemReads()).toBe(readsBefore);
  });

  it("never fetches an item whose id is not in the latest member list of the shared folder", async () => {
    const OTHER_FOLDER = "33333333-3333-3333-3333-333333333333";
    const OTHER_ITEM = "44444444-4444-4444-4444-444444444444";
    const calls: string[][] = [];
    const login = { username: "user", password: "pw", uris: [{ uri: ORIGIN, match: null }] };
    const connector = new BitwardenConnectorService({
      findCli: () => Effect.succeed({ executable: "/fixture/bw" }),
      runCli: async (_executable, args) => {
        calls.push(args);
        if (args[0] === "sync") return "Sync complete.";
        if (args[0] === "list" && args[1] === "folders")
          return JSON.stringify([
            { id: FOLDER, name: THIS },
            { id: OTHER_FOLDER, name: OTHER },
          ]);
        if (args[0] === "list" && args[1] === "items")
          return JSON.stringify([{ id: ITEM, name: "Login", type: 1, folderId: FOLDER, login }]);
        if (args[0] === "get" && args[1] === "item")
          return JSON.stringify({
            id: args[2],
            name: "Item",
            type: 1,
            folderId: args[2] === ITEM ? FOLDER : OTHER_FOLDER,
            login,
          });
        return JSON.stringify([]);
      },
    });
    await Effect.runPromise(connector.connect("fixture-session-key"));
    const refused = await Effect.runPromise(connector.secretFor(OTHER_ITEM, ORIGIN, "password"));
    expect(refused).toBeNull();
    expect(calls.filter((args) => args[0] === "get").map((args) => args.join(" "))).toEqual([]);
    const allowed = await Effect.runPromise(connector.secretFor(ITEM, ORIGIN, "password"));
    expect(allowed).toBe("pw");
    expect(calls.filter((args) => args[0] === "get").map((args) => args[2])).toEqual([ITEM]);
  });
});
