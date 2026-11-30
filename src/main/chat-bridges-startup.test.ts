// @vitest-environment node

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startChatBridges } from "./chat-bridges-startup";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "e6-bridges-startup-"));
  await writeFile(join(directory, "openbot-messaging-credentials-v1.json"), "encrypted bot tokens");
  await writeFile(join(directory, "openbot-messaging-status-v1.json"), '{"status":"kept"}');
  await mkdir(join(directory, "whatsapp"));
  await writeFile(join(directory, "whatsapp", "session-1.sqlite"), "a linked WhatsApp session");
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

/** The bytes of every file that the bridges own next to the database. */
async function snapshot(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of (await readdir(directory, { recursive: true })).sort()) {
    try {
      out[name] = hash(await readFile(join(directory, name), "utf8"));
    } catch {
      out[name] = "directory";
    }
  }
  return out;
}

/** What the real start does: reads the token file, opens the WhatsApp directory, starts a prune loop and a holder. */
function start(events: string[]) {
  return async () => {
    events.push("credentials read");
    await readFile(join(directory, "openbot-messaging-credentials-v1.json"), "utf8");
    events.push("whatsapp opened");
    await readdir(join(directory, "whatsapp"));
    events.push("prune loop started", "ingress holder acquired");
    return { started: true };
  };
}

describe("startChatBridges", () => {
  it("starts nothing while the chat bridges are hidden, and leaves the stored files byte for byte as they were", async () => {
    const before = await snapshot();
    const events: string[] = [];
    expect(
      await startChatBridges({ hiddenFeatures: { ...none, "chat-bridges": true }, start: start(events) }),
    ).toBeNull();
    expect(events).toEqual([]);
    expect(await snapshot()).toEqual(before);
    expect(Object.keys(before)).toEqual([
      "openbot-messaging-credentials-v1.json",
      "openbot-messaging-status-v1.json",
      "whatsapp",
      "whatsapp/session-1.sqlite",
    ]);
  });

  it("starts them when the entry is flipped: the token file is read, WhatsApp opened, the loop and the holder started", async () => {
    const events: string[] = [];
    expect(await startChatBridges({ hiddenFeatures: none, start: start(events) })).toEqual({ started: true });
    expect(events).toEqual(["credentials read", "whatsapp opened", "prune loop started", "ingress holder acquired"]);
  });
});
