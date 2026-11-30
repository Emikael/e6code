// @vitest-environment node

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CrmHandle } from "../backend/crm/crm";
import { startCrm } from "./crm-startup";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const PREFERENCE = `${JSON.stringify({ version: 1, enabled: true })}\n`;
const KEY = "an encrypted key file, as bytes";

let directory: string;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** The two files that the CRM owns outside the database, and a count of how often each is read or written. */
async function files(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of (await readdir(directory)).sort()) out[name] = hash(await readFile(join(directory, name), "utf8"));
  return out;
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "e6-crm-startup-"));
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "openbot-crm-v1.json"), PREFERENCE);
  await writeFile(join(directory, "crm-stripe-key.json"), KEY);
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function dependencies(hiddenFeatures: HiddenFeatures) {
  const loads: string[] = [];
  const handle: CrmHandle = Object.create({});
  const created: string[] = [];
  return {
    loads,
    created,
    handle,
    startup: {
      hiddenFeatures,
      open: () => {
        created.push("stores");
        return {
          preference: { load: () => Effect.sync(() => void loads.push("preference")) },
          key: { load: () => Effect.sync(() => void loads.push("key")) },
        };
      },
      create: vi.fn(async () => {
        created.push("crm");
        return handle;
      }),
    },
  };
}

describe("the CRM at launch", () => {
  it("does not start while it is hidden: no store opened, no preference or key loaded, no crm created (so no poller)", async () => {
    const run = dependencies({ ...none, crm: true });
    expect(await startCrm(run.startup)).toBeNull();
    expect(run.created).toEqual([]);
    expect(run.loads).toEqual([]);
    expect(run.startup.create).not.toHaveBeenCalled();
  });

  it("leaves the stored CRM files exactly as they were (hash before and after)", async () => {
    const before = await files();
    expect(Object.keys(before)).toEqual(["crm-stripe-key.json", "openbot-crm-v1.json"]);
    await startCrm(dependencies({ ...none, crm: true }).startup);
    expect(await files()).toEqual(before);
  });

  it("starts as before when the entry is flipped: the stores are opened and loaded, then the crm is created and returned", async () => {
    const run = dependencies(none);
    expect(await startCrm(run.startup)).toBe(run.handle);
    expect(run.created).toEqual(["stores", "crm"]);
    expect(run.loads).toEqual(["preference", "key"]);
  });

  it("starts the CRM only for its own entry: another hidden feature does not stop it", async () => {
    const run = dependencies({ ...none, "hosted-sites": true, "vault-cards": true });
    expect(await startCrm(run.startup)).toBe(run.handle);
  });
});
