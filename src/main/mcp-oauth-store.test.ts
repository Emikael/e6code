import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { type McpOAuthRecord, mcpOAuthRecordSchema } from "../backend/mcp-oauth-provider";
import { McpOAuthStore } from "./mcp-oauth-store";
import type { SecretCipher } from "./provider-credential-store";

const LEGACY_DOCUMENT = `https://${["openbot", "run"].join(".")}/oauth/mcp-client.json`;
const ISSUER = "https://auth.example.test";
const LEGACY = "https://mcp.legacy.example.test/mcp";
const OWN_APP = "https://mcp.own-app.example.test/mcp";
const CURRENT = "https://mcp.current.example.test/mcp";

const cipher: SecretCipher = {
  encrypt: (value) => Buffer.from(`k:${value}`, "utf8"),
  decrypt: (value) => {
    const text = value.toString("utf8");
    if (!text.startsWith("k:")) throw new Error("decrypt failed");
    return text.slice(2);
  },
};

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function fileWith(servers: Record<string, McpOAuthRecord>): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "e6-mcp-oauth-store-"));
  folders.push(folder);
  const path = join(folder, "mcp-oauth.json");
  const encrypted = Object.fromEntries(
    Object.entries(servers).map(([resource, record]) => [
      resource,
      cipher.encrypt(JSON.stringify(record)).toString("base64"),
    ]),
  );
  await writeFile(path, `${JSON.stringify({ version: 1, servers: encrypted })}\n`);
  return path;
}

async function stored(path: string): Promise<Record<string, McpOAuthRecord>> {
  // The store removes its file when nothing is left in it.
  const text = await readFile(path, "utf8").catch(() => null);
  if (text === null) return {};
  const envelope: { servers: Record<string, string> } = JSON.parse(text);
  return Object.fromEntries(
    Object.entries(envelope.servers).map(([resource, text]) => [
      resource,
      mcpOAuthRecordSchema.parse(JSON.parse(cipher.decrypt(Buffer.from(text, "base64")))),
    ]),
  );
}

const legacyClient = { client_id: LEGACY_DOCUMENT, redirect_uris: ["http://127.0.0.1:28417/mcp-auth"], issuer: ISSUER };
const tokens = { access_token: "token", refresh_token: "refresh", token_type: "Bearer", issuer: ISSUER };

describe("the saved MCP sign-ins of an earlier build", () => {
  it("are migrated once, when the store loads: the legacy client and its tokens go, in memory and in the file", async () => {
    const path = await fileWith({ [LEGACY]: { client: legacyClient, tokens, obtainedAt: 1 } });
    const store = new McpOAuthStore(path, cipher);
    await Effect.runPromise(store.load());
    expect(store.read(LEGACY)?.client).toBeUndefined();
    expect(store.read(LEGACY)?.tokens).toBeUndefined();
    expect((await stored(path))[LEGACY]).toBeUndefined();
  });

  it("keep a user's own sign-in app with its tokens, and drop only the client", async () => {
    const path = await fileWith({
      [OWN_APP]: { client: legacyClient, app: { clientId: "own", issuer: ISSUER }, tokens, obtainedAt: 1 },
    });
    const store = new McpOAuthStore(path, cipher);
    await Effect.runPromise(store.load());
    expect(store.read(OWN_APP)?.client).toBeUndefined();
    expect(store.read(OWN_APP)?.app?.clientId).toBe("own");
    expect(store.read(OWN_APP)?.tokens?.access_token).toBe("token");
    expect((await stored(path))[OWN_APP]?.tokens?.access_token).toBe("token");
  });

  it("leave other records exactly as they were, and a save after the load is never overwritten by the migration", async () => {
    const current: McpOAuthRecord = {
      client: { client_id: "registered", redirect_uris: ["http://127.0.0.1:28417/mcp-auth"], issuer: ISSUER },
      tokens,
      obtainedAt: 2,
    };
    const path = await fileWith({ [LEGACY]: { client: legacyClient, tokens, obtainedAt: 1 }, [CURRENT]: current });
    const store = new McpOAuthStore(path, cipher);
    await Effect.runPromise(store.load());
    expect(store.read(CURRENT)).toEqual(current);
    const newer: McpOAuthRecord = {
      app: { clientId: "new-app", issuer: ISSUER },
      tokens: { ...tokens, access_token: "new" },
    };
    await Effect.runPromise(store.write(LEGACY, newer));
    expect(store.read(LEGACY)).toEqual(newer);
    expect((await stored(path))[LEGACY]).toEqual(newer);
    expect((await stored(path))[CURRENT]).toEqual(current);
  });

  it("are not rewritten when there is nothing to migrate", async () => {
    const path = await fileWith({ [CURRENT]: { tokens, obtainedAt: 2 } });
    const before = await readFile(path, "utf8");
    await Effect.runPromise(new McpOAuthStore(path, cipher).load());
    expect(await readFile(path, "utf8")).toBe(before);
  });
});
