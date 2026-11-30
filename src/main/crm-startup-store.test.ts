// @vitest-environment node

import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CrmHandle } from "../backend/crm/crm";
import { runCauseEffect } from "../backend/effect-boundary";
import { OpenBotDatabase } from "../backend/openbot-database";
import { startCrm } from "./crm-startup";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const CRM_TABLES = ["crm_counters", "crm_customers", "crm_tags", "crm_customer_tags", "crm_statuses", "crm_sources"];
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

let directory: string;
let database: OpenBotDatabase;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "e6-crm-store-"));
  database = new OpenBotDatabase(directory);
  await runCauseEffect(database.initialize());
  const db = database.connection;
  const now = "2026-08-20T10:00:00.000Z";
  db.prepare("INSERT INTO crm_counters (name, value) VALUES ('customer', 2), ('payment', 0)").run();
  db.prepare(
    `INSERT INTO crm_customers (customer_id, number, name, status_id, currency, contact_email, created_at, updated_at)
     VALUES (?, 1, 'Acme Ltd', 'customer', 'USD', 'billing@acme.example', ?, ?), (?, 2, 'Bolt Inc', 'lead', 'EUR', '', ?, ?)`,
  ).run("a".repeat(32), now, now, "b".repeat(32), now, now);
  db.prepare("INSERT INTO crm_tags (tag_id, label, created_at) VALUES (?, 'vip', ?)").run("c".repeat(32), now);
  db.prepare("INSERT INTO crm_customer_tags (customer_id, tag_id) VALUES (?, ?)").run("a".repeat(32), "c".repeat(32));
  await writeFile(join(directory, "openbot-crm-v1.json"), `${JSON.stringify({ version: 1, enabled: true })}\n`);
  await writeFile(join(directory, "crm-stripe-key.json"), "an encrypted key file, as bytes");
});

afterEach(async () => {
  database.close();
  await rm(directory, { recursive: true, force: true });
});

/** One hash per CRM table, read straight from SQLite, and one per CRM file. */
async function stored(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const table of CRM_TABLES)
    out[table] = hash(JSON.stringify(database.connection.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()));
  for (const name of (await readdir(directory)).filter((file) => file.endsWith(".json")).sort())
    out[name] = hash(await readFile(join(directory, name), "utf8"));
  return out;
}

function startup(hiddenFeatures: HiddenFeatures, events: string[]) {
  const handle: CrmHandle = Object.create({});
  return {
    handle,
    startup: {
      hiddenFeatures,
      open: () => {
        events.push("opened the files");
        return {
          preference: { load: () => Effect.sync(() => void events.push("preference read")) },
          key: { load: () => Effect.sync(() => void events.push("key read")) },
        };
      },
      create: async () => {
        events.push(
          `created over ${database.connection.prepare("SELECT COUNT(*) AS n FROM crm_customers").get()?.n} customers`,
        );
        return handle;
      },
    },
  };
}

describe("a launch while the CRM is hidden, over a real database and the real CRM files", () => {
  it("leaves every CRM row and both CRM files exactly as they were", async () => {
    const before = await stored();
    expect(Object.keys(before)).toEqual([...CRM_TABLES, "crm-stripe-key.json", "openbot-crm-v1.json"]);
    const events: string[] = [];
    expect(await startCrm(startup({ ...none, crm: true }, events).startup)).toBeNull();
    expect(events).toEqual([]);
    expect(await stored()).toEqual(before);
  });

  it("starts over the same rows when the entry is flipped, and still changes none of them by starting", async () => {
    const before = await stored();
    const events: string[] = [];
    const run = startup(none, events);
    expect(await startCrm(run.startup)).toBe(run.handle);
    expect(events).toEqual(["opened the files", "preference read", "key read", "created over 2 customers"]);
    expect(await stored()).toEqual(before);
  });
});
