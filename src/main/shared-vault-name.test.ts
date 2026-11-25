import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { runCauseEffect } from "../backend/effect-boundary";
import { BitwardenConnectorService } from "./bitwarden-connector-service";
import { OnePasswordConnectorService } from "./onepassword-connector-service";
import { OnePasswordConnectorStore } from "./onepassword-connector-store";
import { PROTON_PASS_SHARED_VAULT, sharedVaultFirst, sharedVaultMissing } from "./password-managers/proton-pass-driver";

/**
 * The vault or folder that E6 Code makes in a password manager is named "Shared with E6 Code", and only that name is
 * found and used. A vault named "Shared with OpenBot" belongs to the installed OpenBot: reading it would share
 * OpenBot's data with E6 Code (SAFE-1, DATA-1).
 */
const OTHER_PRODUCT = "Shared with OpenBot";
const THIS_PRODUCT = "Shared with E6 Code";

describe("Bitwarden", () => {
  async function connectWith(folders: readonly { id: string; name: string }[]) {
    const calls: string[][] = [];
    const connector = new BitwardenConnectorService({
      findCli: () => Effect.succeed({ executable: "/fixture/bw" }),
      runCli: async (_executable, args) => {
        calls.push(args);
        if (args[0] === "sync") return "Sync complete.";
        if (args[1] === "folders") return JSON.stringify([{ id: null, name: "No Folder" }, ...folders]);
        return JSON.stringify([]);
      },
    });
    const result = await Effect.runPromise(Effect.result(connector.connect("fixture-session-key")));
    return { calls, result };
  }

  it("does not find a folder named Shared with OpenBot, and reads nothing from it", async () => {
    const { calls, result } = await connectWith([{ id: "other-product", name: OTHER_PRODUCT }]);
    expect(result._tag).toBe("Failure");
    expect(calls.flat().join(" ")).not.toContain("other-product");
  });

  it("uses the folder named Shared with E6 Code, and never the other one", async () => {
    const { calls, result } = await connectWith([
      { id: "other-product", name: OTHER_PRODUCT },
      { id: "this-product", name: THIS_PRODUCT },
    ]);
    expect(result._tag).toBe("Success");
    expect(calls.flat().join(" ")).not.toContain("other-product");
  });

  it("finds a folder of that name only once: two of them are not used", async () => {
    const { result } = await connectWith([
      { id: "one", name: THIS_PRODUCT },
      { id: "two", name: THIS_PRODUCT },
    ]);
    expect(result._tag).toBe("Failure");
  });
});

describe("1Password", () => {
  let directory = "";
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  async function connectWith(vaults: readonly { id: string; name: string }[]) {
    directory = await mkdtemp(join(tmpdir(), "e6-onepassword-"));
    const calls: string[][] = [];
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
      findCli: () => Effect.succeed(["/fixture/op"]),
      runCli: async (_executable, args) => {
        calls.push(args);
        if (args[0] === "--version") return "2.30.0";
        if (args[0] === "account") return JSON.stringify([{ account_uuid: "account-1", email: "a@example.test" }]);
        if (args[0] === "vault" && args[1] === "list") return JSON.stringify(vaults);
        if (args[0] === "vault" && args[1] === "create") return JSON.stringify({ id: "created-vault" });
        throw new Error("The fixture stops here.");
      },
    });
    await runCauseEffect(connector.connect({ accountId: null }));
    return calls;
  }

  it("does not find a vault named Shared with OpenBot: it makes its own, and never uses the other", async () => {
    const calls = await connectWith([{ id: "other-product", name: OTHER_PRODUCT }]);
    const created = calls.find((args) => args[0] === "vault" && args[1] === "create");
    expect(created?.[2]).toBe(THIS_PRODUCT);
    expect(calls.flat().join(" ")).not.toContain("other-product");
  });

  it("finds the vault named Shared with E6 Code, and makes none", async () => {
    const calls = await connectWith([
      { id: "other-product", name: OTHER_PRODUCT },
      { id: "this-product", name: THIS_PRODUCT },
    ]);
    expect(calls.some((args) => args[0] === "vault" && args[1] === "create")).toBe(false);
    expect(calls.flat().join(" ")).toContain("this-product");
    expect(calls.flat().join(" ")).not.toContain("other-product");
  });
});

describe("Proton Pass", () => {
  it("names the shared vault Shared with E6 Code", () => {
    expect(PROTON_PASS_SHARED_VAULT).toBe(THIS_PRODUCT);
  });

  it("makes its own vault when only a vault named Shared with OpenBot exists, and does not use that one", () => {
    expect(sharedVaultMissing([OTHER_PRODUCT, "Personal"])).toBe(true);
    expect(sharedVaultMissing([THIS_PRODUCT, OTHER_PRODUCT])).toBe(false);
  });

  it("puts only the vault of this product first in the list it reads", () => {
    expect(sharedVaultFirst(["Personal", OTHER_PRODUCT, THIS_PRODUCT])[0]).toBe(THIS_PRODUCT);
    expect(sharedVaultFirst(["Personal", OTHER_PRODUCT])[0]).toBe("Personal");
  });
});
