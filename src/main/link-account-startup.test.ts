// @vitest-environment node

import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LinkAccountService } from "./link-account-service";
import { startLinkAccount } from "./link-account-startup";
import { LinkAccountStore } from "./link-account-store";
import type { SecretCipher } from "./provider-credential-store";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** A reversible stand-in cipher. It records every use, so a hidden Link can be shown to never decrypt. */
function recordingCipher(uses: string[]): SecretCipher {
  return {
    encrypt: (text) => {
      uses.push("encrypt");
      return Buffer.from(`enc:${text}`);
    },
    decrypt: (data) => {
      uses.push("decrypt");
      return data.toString().replace(/^enc:/u, "");
    },
  };
}

let directory: string;
let file: string;
let stored: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "e6-link-startup-"));
  file = join(directory, "openbot-link-account.json");
  const record = {
    accessToken: "access-token-x",
    accessTokenExpiresAt: null,
    refreshToken: "r",
    email: "me@example.test",
  };
  stored = `${JSON.stringify({ version: 1, record: Buffer.from(`enc:${JSON.stringify(record)}`).toString("base64") })}\n`;
  await writeFile(file, stored);
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function startup(hiddenFeatures: HiddenFeatures) {
  const uses: string[] = [];
  const requests: string[] = [];
  const run = startLinkAccount({
    hiddenFeatures,
    create: () =>
      new LinkAccountService({
        store: new LinkAccountStore(file, recordingCipher(uses)),
        openExternal: async (url) => void requests.push(url),
        fetch: async (url) => {
          requests.push(url);
          throw new Error("no network in this test");
        },
      }),
  });
  return { uses, requests, run };
}

describe("startLinkAccount", () => {
  it("does not create, read or decrypt the Link account while the Vault cards are hidden", async () => {
    const { uses, requests, run } = startup({ ...none, "vault-cards": true });
    expect(await run).toBeNull();
    expect(uses).toEqual([]);
    expect(requests).toEqual([]);
    expect(hash(await readFile(file, "utf8"))).toBe(hash(stored));
  });

  it("loads the stored Link account again when the entry is flipped, unchanged", async () => {
    const { uses, run } = startup(none);
    const service = await run;
    expect(service?.status()).toEqual({ state: "connected", email: "me@example.test", error: null });
    expect(uses).toEqual(["decrypt"]);
    expect(hash(await readFile(file, "utf8"))).toBe(hash(stored));
  });
});
