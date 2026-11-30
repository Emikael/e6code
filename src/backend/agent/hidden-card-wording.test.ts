import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { DEFAULT_AGENT_DEFAULTS } from "@openbot/contracts/ipc";
import { afterEach, describe, expect, it, vi } from "vitest";
import { developerInstructions } from "./developer-instructions";
import { toolGuidance } from "./tool-guidance";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "vault-cards": true };

/** Words that only payment cards and the Link account use. A UI "card" (a prompt in the chat) is not among them. */
const CARD_WORDING =
  /fill_card|request_link_payment|kind=card|[Ss]aved cards?|[Cc]ard (number|field|id)s?|\b[Cc]ards?\b(?! (that|asks|opens))|last4|hasSecurityCode|nameOnCard|[Bb]illing|\bLink\b/u;
const VAULT_TOOLS = ["list_vault_items", "save_vault_item", "request_vault_item", "delete_vault_item"];

const chief = {
  id: "chief",
  provider: "claude",
  name: "Chief",
  title: "Coordinator",
  description: "",
  notifications: true,
  model: "gpt-5.6-luna",
  reasoningEffort: "medium",
  threadId: "openbot-thread-chief",
  workspacePath: "/tmp/openbot-chief",
  preview: "",
  updatedAt: null,
  avatarSeed: "chief",
  avatarHue: null,
  avatarUrl: null,
} as const;

function instructions(hiddenFeatures: HiddenFeatures): string {
  return developerInstructions(chief, "/tmp/shared", [], "/tmp/automation", DEFAULT_AGENT_DEFAULTS, {
    hiddenFeatures,
    vaultItems: { available: true, cards: true, contacts: true, link: true },
  });
}

function vaultParagraph(text: string): string {
  const found = text.split("\n").find((line) => line.startsWith("The OpenBot Vault keeps"));
  if (found === undefined) throw new Error("The Vault paragraph is missing.");
  return found;
}

describe("the guidance of the Vault while payment cards are hidden", () => {
  it("has a Vault paragraph without a card, Link or card tool, even when the stored counts say there are cards", () => {
    const paragraph = vaultParagraph(instructions(hidden));
    expect(paragraph).not.toMatch(CARD_WORDING);
    expect(paragraph).toContain("openbot_browser.list_vault_items");
    expect(paragraph).toContain("kind=contact");
    expect(paragraph).toContain("kind=login");
    expect(paragraph).toContain("contact info");
  });

  it("has the card and Link sentences again when the entry is flipped", () => {
    const paragraph = vaultParagraph(instructions(none));
    expect(paragraph).toContain("logins, cards, and contact info");
    expect(paragraph).toContain("The user saved cards and contact info.");
    expect(paragraph).toContain("request_link_payment");
  });

  it("has the no-card sentence that sends the agent to request_vault_item kind=card only while cards exist as a feature", () => {
    const empty = developerInstructions(chief, "/tmp/shared", [], "/tmp/automation", DEFAULT_AGENT_DEFAULTS, {
      hiddenFeatures: none,
      vaultItems: { available: true, cards: false, contacts: false, link: false },
    });
    expect(vaultParagraph(empty)).toContain("request_vault_item kind=card");
    const emptyHidden = developerInstructions(chief, "/tmp/shared", [], "/tmp/automation", DEFAULT_AGENT_DEFAULTS, {
      hiddenFeatures: hidden,
      vaultItems: { available: true, cards: false, contacts: false, link: false },
    });
    expect(vaultParagraph(emptyHidden)).not.toMatch(CARD_WORDING);
  });

  it("gives the vault tools, the sign-in tools and fill_fields no card wording, and the same text back when flipped", () => {
    for (const tool of [...VAULT_TOOLS, "submit_secret", "list_logins", "request_takeover", "fill_fields"]) {
      const text = toolGuidance("openbot_browser", tool, { passwordVault: true, hiddenFeatures: hidden }).join("\n");
      expect(text, tool).not.toMatch(CARD_WORDING);
      const shown = toolGuidance("openbot_browser", tool, { passwordVault: true, hiddenFeatures: none }).join("\n");
      if (VAULT_TOOLS.includes(tool)) expect(shown, tool).toMatch(/fill_card/u);
    }
  });
});

describe("the descriptions and schemas of the Vault tools while payment cards are hidden", () => {
  afterEach(() => {
    vi.doUnmock("@openbot/contracts/hidden-features");
    vi.resetModules();
  });

  async function advertised(table: HiddenFeatures) {
    vi.resetModules();
    vi.doMock("@openbot/contracts/hidden-features", async (original) => ({
      ...(await original<typeof import("@openbot/contracts/hidden-features")>()),
      HIDDEN_FEATURES: table,
    }));
    const { BROWSER_DYNAMIC_TOOLS } = await import("../browser-tools");
    return BROWSER_DYNAMIC_TOOLS.flatMap((namespace) => namespace.tools);
  }

  it("say nothing about cards in the tools that stay, and drop the card kind and the card fields", async () => {
    const tools = await advertised(hidden);
    const submit = tools.find((candidate) => candidate.name === "submit_secret");
    expect(`${submit?.description}`).not.toContain("fill_card");
    for (const name of [...VAULT_TOOLS, "request_takeover", "fill_fields"]) {
      const tool = tools.find((candidate) => candidate.name === name);
      expect(tool, name).toBeDefined();
      expect(`${tool?.description}\n${JSON.stringify(tool?.inputSchema)}`, name).not.toMatch(CARD_WORDING);
    }
    const save = JSON.stringify(tools.find((tool) => tool.name === "save_vault_item")?.inputSchema);
    expect(save).toContain('"contact"');
    expect(save).toContain('"login"');
    expect(save).not.toContain('"card"');
    expect(save).not.toMatch(/expMonth|expYear|securityCode|billingContactId/u);
    const request = JSON.stringify(tools.find((tool) => tool.name === "request_vault_item")?.inputSchema);
    expect(request).not.toContain('"card"');
    expect(request).not.toMatch(/expMonth|expYear/u);
  });

  it("still describe the cards, with the card kind and fields, when the entry is flipped", async () => {
    const tools = await advertised(none);
    const save = JSON.stringify(tools.find((tool) => tool.name === "save_vault_item")?.inputSchema);
    expect(save).toContain('"card"');
    expect(save).toMatch(/expMonth/u);
    expect(tools.find((tool) => tool.name === "list_vault_items")?.description).toMatch(/fill_card/u);
  });
});

describe("the workflow guidance while the chat bridges are hidden", () => {
  const BRIDGE_WORDING = /discord|telegram|slack|whatsapp|messaging_list_places|connectionId/iu;
  const workflowTools = ["edit_workflow", "run_workflow", "read_workflow_runs", "delete_workflow"];
  const hiddenBridges: HiddenFeatures = { ...none, "chat-bridges": true };

  it("names no chat app, no place and no messaging tool, for every workflow tool", () => {
    for (const tool of workflowTools) {
      const text = toolGuidance("openbot", tool, { hiddenFeatures: hiddenBridges }).join("\\n");
      expect(text, tool).not.toMatch(BRIDGE_WORDING);
    }
    expect(toolGuidance("openbot", "edit_workflow", { hiddenFeatures: hiddenBridges }).join("\\n")).toContain(
      "trigger trigger (manual|schedule|webhook|github)",
    );
    expect(toolGuidance("openbot", "edit_workflow", { hiddenFeatures: hiddenBridges }).join("\\n")).toContain(
      "output target notify|chat-channel channelId|github",
    );
  });

  it("names them again when the entry is flipped", () => {
    const text = toolGuidance("openbot", "edit_workflow", { hiddenFeatures: none }).join("\\n");
    expect(text).toContain("discord|telegram|slack");
    expect(text).toContain("openbot.messaging_list_places");
  });
});
