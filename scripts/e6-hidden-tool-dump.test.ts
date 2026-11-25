import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL_HIDDEN_NAMES, hiddenToolFailures, runHiddenToolProof } from "./e6-hidden-tool-dump";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
};

/** The proof with a table that is not the build's: the contracts module is re-read with that table. */
async function proofWith(table: HiddenFeatures, central: boolean) {
  vi.resetModules();
  vi.doMock("../src/main/central-services-policy", () => ({ CENTRAL_SERVICES_AVAILABLE: central }));
  vi.doMock("@openbot/contracts/hidden-features", async (original) => {
    const real = await original<typeof import("@openbot/contracts/hidden-features")>();
    return {
      ...real,
      HIDDEN_FEATURES: table,
      isHidden: (id: keyof HiddenFeatures, at: HiddenFeatures = table) => at[id],
      hiddenValues: (kind: keyof (typeof real.HIDDEN_FEATURE_SURFACES)["crm"], at: HiddenFeatures = table) =>
        real.HIDDEN_FEATURE_IDS.filter((id) => at[id]).flatMap((id) => [...real.HIDDEN_FEATURE_SURFACES[id][kind]]),
    };
  });
  return runHiddenToolProof();
}

describe("the tool dump that an agent sees while the features are hidden", () => {
  afterEach(() => {
    vi.doUnmock("../src/main/central-services-policy");
    vi.doUnmock("@openbot/contracts/hidden-features");
    vi.resetModules();
  });

  it("lists none of the hidden tools anywhere, refuses each by name in both namespaces, and refuses a card kind", async () => {
    const proof = await proofWith(
      { crm: true, "chat-bridges": true, "hosted-sites": true, "image-generation": true, "vault-cards": true },
      true,
    );
    expect(hiddenToolFailures(proof)).toEqual([]);
    expect(proof.refusals).toHaveLength(ALL_HIDDEN_NAMES.length * 2);
    expect(proof.provided.length).toBeGreaterThan(50);
  });

  it("fails the proof when an entry is flipped, naming the tools that came back (red first)", async () => {
    const proof = await proofWith(none, true);
    const failures = hiddenToolFailures(proof);
    for (const name of ALL_HIDDEN_NAMES) expect(failures.join("\n"), name).toContain(name);
    expect(failures.some((failure) => failure.startsWith("The MCP bridge tool list lists"))).toBe(true);
    expect(failures.some((failure) => failure.includes("was not refused"))).toBe(true);
    expect(failures.some((failure) => failure.includes("save_vault_item") && failure.includes("was not refused"))).toBe(
      true,
    );
  });

  it("keeps the proof with the real build defaults (central services off): the site tools are refused by T7's rule", async () => {
    const proof = await runHiddenToolProof();
    expect(hiddenToolFailures(proof)).toEqual([]);
  });
});
