import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import {
  HIDDEN_FEATURE_IDS,
  HIDDEN_FEATURE_SURFACES,
  HIDDEN_FEATURES,
  hiddenValues,
  isHidden,
} from "@openbot/contracts/hidden-features";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CENTRAL_ONLY_TOOL_NAMES } from "./central-tools";
import { hiddenToolRefusal, withoutHiddenTools } from "./hidden-tools";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const only = (id: keyof HiddenFeatures): HiddenFeatures => ({ ...none, [id]: true });
const SITE_TOOLS = ["list_sites", "publish_site", "replace_site", "delete_site"];
const CRM_TOOLS = ["crm_find", "crm_customer", "crm_payments", "crm_propose"];
const CARD_BROWSER_TOOLS = ["fill_card", "request_link_payment"];
const MESSAGING_TOOLS = [
  "messaging_remember",
  "messaging_forget_memory",
  "messaging_history",
  "messaging_list_places",
  "messaging_post",
];

describe("the HIDE-1 policy table", () => {
  it("has exactly the six features, each with a surfaces entry", () => {
    expect([...HIDDEN_FEATURE_IDS]).toEqual([
      "crm",
      "chat-bridges",
      "hosted-sites",
      "image-generation",
      "vault-cards",
      "github-connector",
    ]);
    expect(Object.keys(HIDDEN_FEATURES)).toEqual([...HIDDEN_FEATURE_IDS]);
    expect(Object.keys(HIDDEN_FEATURE_SURFACES)).toEqual([...HIDDEN_FEATURE_IDS]);
  });

  it("hides hosted sites, the CRM, the Vault cards, the chat bridges and image generation in this build", () => {
    expect(isHidden("hosted-sites")).toBe(true);
    expect(isHidden("crm")).toBe(true);
    expect(isHidden("chat-bridges")).toBe(true);
    expect(isHidden("image-generation")).toBe(true);
    expect(isHidden("vault-cards")).toBe(true);
  });

  it("lists, for the CRM, the four crm tools, the Experimental section, the rail page, the IPC group and the capability, and nothing else", () => {
    const surfaces = HIDDEN_FEATURE_SURFACES.crm;
    expect(surfaces.openbotTools).toEqual(CRM_TOOLS);
    expect(surfaces.browserTools).toEqual([]);
    expect(surfaces.serverSettingsSections).toEqual(["experimental"]);
    expect(surfaces.railPages).toEqual(["crm"]);
    expect(surfaces.ipcGroups).toEqual(["crm"]);
    expect(surfaces.capabilities).toEqual(["crm-v1"]);
    expect(surfaces.marketplaceAppIds).toEqual([]);
    expect(surfaces.managedSkills).toEqual([]);
  });

  it("lists, for hosted sites, the four site tools, the Sites section, the IPC group and the capability, and nothing else", () => {
    const surfaces = HIDDEN_FEATURE_SURFACES["hosted-sites"];
    expect(surfaces.openbotTools).toEqual(SITE_TOOLS);
    expect(surfaces.browserTools).toEqual([]);
    expect(surfaces.serverSettingsSections).toEqual(["sites"]);
    expect(surfaces.ipcGroups).toEqual(["hostedSites"]);
    expect(surfaces.capabilities).toEqual(["hosted-sites-v1"]);
    expect(surfaces.managedSkills).toEqual(["openbot-site-hosting"]);
  });

  it("lists, for the Vault cards, the two card browser tools and the Link IPC group, and nothing else (the Vault tab and its capabilities stay)", () => {
    const surfaces = HIDDEN_FEATURE_SURFACES["vault-cards"];
    expect(surfaces.browserTools).toEqual(CARD_BROWSER_TOOLS);
    expect(surfaces.openbotTools).toEqual([]);
    expect(surfaces.ipcGroups).toEqual(["linkAccount"]);
    expect(surfaces.serverSettingsSections).toEqual([]);
    expect(surfaces.capabilities).toEqual([]);
  });

  it("lists, for the chat bridges, the five messaging tools, the four apps, the two install links, the IPC group, the four bridge capabilities and the bridge workflow choices, and nothing else", () => {
    const surfaces = HIDDEN_FEATURE_SURFACES["chat-bridges"];
    expect(surfaces.openbotTools).toEqual(MESSAGING_TOOLS);
    expect(surfaces.browserTools).toEqual([]);
    expect(surfaces.marketplaceAppIds).toEqual(["slack", "discord", "telegram", "whatsapp"]);
    expect(surfaces.deepLinkKinds).toEqual(["slack-workspace", "discord-guild"]);
    expect(surfaces.ipcGroups).toEqual(["messaging"]);
    expect(surfaces.capabilities).toEqual([
      "discord-access-v1",
      "whatsapp-connector-v1",
      "whatsapp-working-message-v1",
      "whatsapp-status-reactions-v1",
    ]);
    expect(surfaces.workflowTriggers).toEqual(["discord", "telegram", "slack"]);
    expect(surfaces.workflowOutputs).toEqual(["discord", "telegram", "slack", "channel"]);
    expect(surfaces.serverSettingsSections).toEqual([]);
    expect(surfaces.railPages).toEqual([]);
    expect(surfaces.managedSkills).toEqual([]);
  });

  it("lists, for the GitHub connector, its app id, the workflow GitHub capability, the IPC group and the workflow choice, and nothing else", () => {
    expect(HIDDEN_FEATURE_SURFACES["github-connector"]).toEqual({
      openbotTools: [],
      browserTools: [],
      serverSettingsSections: [],
      railPages: [],
      marketplaceAppIds: ["github"],
      capabilities: ["workflows-github-v1"],
      ipcGroups: ["githubConnector"],
      deepLinkKinds: [],
      managedSkills: [],
      workflowTriggers: ["github"],
      workflowOutputs: ["github"],
    });
  });

  it("unions the surfaces of the features that are hidden, and nothing when none is", () => {
    expect(hiddenValues("openbotTools", none)).toEqual([]);
    expect(hiddenValues("openbotTools", only("hosted-sites"))).toEqual(SITE_TOOLS);
    expect(hiddenValues("serverSettingsSections", { ...none, "hosted-sites": true })).toEqual(["sites"]);
  });
});

describe("the tools that a hidden feature takes away", () => {
  const tools = [...SITE_TOOLS, ...CRM_TOOLS, ...MESSAGING_TOOLS, "list_agents", "send_message"].map((name) => ({
    name,
  }));

  it("are removed from a namespace list, in that namespace only", () => {
    expect(withoutHiddenTools("openbot", tools, only("hosted-sites")).map((tool) => tool.name)).toEqual([
      ...CRM_TOOLS,
      ...MESSAGING_TOOLS,
      "list_agents",
      "send_message",
    ]);
    expect(withoutHiddenTools("openbot", tools, only("crm")).map((tool) => tool.name)).toEqual([
      ...SITE_TOOLS,
      ...MESSAGING_TOOLS,
      "list_agents",
      "send_message",
    ]);
    expect(withoutHiddenTools("openbot", tools, only("chat-bridges")).map((tool) => tool.name)).toEqual([
      ...SITE_TOOLS,
      ...CRM_TOOLS,
      "list_agents",
      "send_message",
    ]);
    expect(withoutHiddenTools("openbot_browser", tools, only("crm"))).toEqual(tools);
  });

  it("come back when the entry is flipped", () => {
    expect(withoutHiddenTools("openbot", tools, none)).toEqual(tools);
  });

  it("are refused by name, with the same answer for a padded name, and not refused in another namespace", () => {
    for (const tool of SITE_TOOLS) {
      const refusal = hiddenToolRefusal("openbot", tool, only("hosted-sites"));
      expect(refusal, tool).toMatch(/not available in this build/u);
      expect(refusal).toMatch(/Do not call it again/u);
      expect(hiddenToolRefusal("openbot", `  ${tool}\n`, only("hosted-sites"))).toBe(refusal);
      expect(hiddenToolRefusal("openbot", tool, none)).toBeNull();
      expect(hiddenToolRefusal("openbot_browser", tool, only("hosted-sites"))).toBeNull();
    }
    expect(hiddenToolRefusal("openbot", "list_agents", only("hosted-sites"))).toBeNull();
  });

  it("refuses the four crm tools by name when the CRM is hidden, and only then", () => {
    for (const tool of CRM_TOOLS) {
      expect(hiddenToolRefusal("openbot", tool, only("crm")), tool).toMatch(/not available in this build/u);
      expect(hiddenToolRefusal("openbot", tool, none), tool).toBeNull();
      expect(hiddenToolRefusal("openbot", tool, only("hosted-sites")), tool).toBeNull();
    }
  });

  it("leave T7's own list untouched: the four site tools are still central-only", () => {
    for (const tool of SITE_TOOLS) expect(CENTRAL_ONLY_TOOL_NAMES).toContain(tool);
  });
});

describe("the tool catalog while central services are available (so T7's rule is not what hides the tools)", () => {
  afterEach(() => {
    vi.doUnmock("../main/central-services-policy");
    vi.doUnmock("@openbot/contracts/hidden-features");
    vi.resetModules();
  });

  async function catalogNames(table: HiddenFeatures): Promise<string[]> {
    vi.resetModules();
    vi.doMock("../main/central-services-policy", () => ({ CENTRAL_SERVICES_AVAILABLE: true }));
    vi.doMock("@openbot/contracts/hidden-features", async (original) => ({
      ...(await original<typeof import("@openbot/contracts/hidden-features")>()),
      HIDDEN_FEATURES: table,
    }));
    const { BUILTIN_TOOL_CATALOG } = await import("./agent/tool-catalog");
    return BUILTIN_TOOL_CATALOG.map((entry) => entry.name);
  }

  it("does not know the four chat apps as Marketplace apps for suggest_marketplace_app while they are hidden, and keeps the others", async () => {
    async function appIds(table: HiddenFeatures): Promise<readonly string[]> {
      vi.resetModules();
      vi.doMock("@openbot/contracts/hidden-features", async (original) => ({
        ...(await original<typeof import("@openbot/contracts/hidden-features")>()),
        HIDDEN_FEATURES: table,
      }));
      return (await import("./openbot-tools")).MARKETPLACE_APP_IDS;
    }
    const hidden = await appIds(only("chat-bridges"));
    for (const id of ["slack", "discord", "telegram", "whatsapp"]) expect(hidden, id).not.toContain(id);
    for (const id of ["github", "onepassword", "bitwarden", "protonpass", "notion"]) expect(hidden, id).toContain(id);
    const shown = await appIds(none);
    expect(shown.filter((id) => !hidden.includes(id))).toEqual(["slack", "discord", "telegram", "whatsapp"]);
  });

  it("lacks the messaging tools when the chat bridges are hidden, and keeps every other tool", async () => {
    const hidden = await catalogNames(only("chat-bridges"));
    for (const tool of MESSAGING_TOOLS) expect(hidden).not.toContain(`openbot.${tool}`);
    for (const tool of [...SITE_TOOLS, ...CRM_TOOLS, "channel_history", "list_agents", "send_message"])
      expect(hidden, tool).toContain(`openbot.${tool}`);
    const shown = await catalogNames(none);
    expect(shown.filter((name) => !hidden.includes(name))).toEqual(MESSAGING_TOOLS.map((tool) => `openbot.${tool}`));
  });

  it("lacks the site tools when hosted sites are hidden, and the crm tools when the CRM is", async () => {
    const sites = await catalogNames(only("hosted-sites"));
    for (const tool of SITE_TOOLS) expect(sites).not.toContain(`openbot.${tool}`);
    for (const tool of CRM_TOOLS) expect(sites).toContain(`openbot.${tool}`);
    const crm = await catalogNames(only("crm"));
    for (const tool of CRM_TOOLS) expect(crm).not.toContain(`openbot.${tool}`);
    for (const tool of SITE_TOOLS) expect(crm).toContain(`openbot.${tool}`);
    expect(crm).toContain("openbot.list_agents");
  });

  it("lacks the two card browser tools when the Vault cards are hidden, and keeps the other vault tools", async () => {
    const names = await catalogNames(only("vault-cards"));
    for (const tool of CARD_BROWSER_TOOLS) expect(names).not.toContain(`openbot_browser.${tool}`);
    for (const tool of [
      "list_vault_items",
      "save_vault_item",
      "request_vault_item",
      "delete_vault_item",
      "list_logins",
    ]) {
      expect(names, tool).toContain(`openbot_browser.${tool}`);
    }
    const shown = await catalogNames(none);
    for (const tool of CARD_BROWSER_TOOLS) expect(shown).toContain(`openbot_browser.${tool}`);
    expect(shown.filter((name) => !names.includes(name))).toEqual(
      CARD_BROWSER_TOOLS.map((tool) => `openbot_browser.${tool}`),
    );
  });

  it("has them again when the entry is flipped, and nothing else changes", async () => {
    const shown = await catalogNames(none);
    for (const [id, tools] of [
      ["hosted-sites", SITE_TOOLS],
      ["crm", CRM_TOOLS],
      ["chat-bridges", MESSAGING_TOOLS],
    ] as const) {
      const hidden = await catalogNames(only(id));
      for (const tool of tools) expect(shown, `${id} ${tool}`).toContain(`openbot.${tool}`);
      expect(
        shown.filter((name) => !hidden.includes(name)),
        id,
      ).toEqual(tools.map((tool) => `openbot.${tool}`));
      expect(
        hidden.filter((name) => !shown.includes(name)),
        id,
      ).toEqual([]);
    }
  });
});

describe("the router while central services are available", () => {
  afterEach(() => {
    vi.doUnmock("../main/central-services-policy");
    vi.doUnmock("@openbot/contracts/hidden-features");
    vi.resetModules();
  });

  type Call = { path: string };
  function standIn(path: string, calls: Call[]): () => undefined {
    const target = () => undefined;
    return new Proxy(target, {
      get: (_target, key) =>
        key === "then" || typeof key === "symbol" ? undefined : standIn(`${path}.${String(key)}`, calls),
      apply: () => {
        calls.push({ path });
        return undefined;
      },
    });
  }

  async function answer(
    table: HiddenFeatures,
    namespace: string,
    tool: string,
    browserTools: readonly string[] | undefined = undefined,
    argumentsOf: object = {},
    outer?: string,
  ): Promise<{ text: string; used: string[] }> {
    vi.resetModules();
    vi.doMock("../main/central-services-policy", () => ({ CENTRAL_SERVICES_AVAILABLE: true }));
    vi.doMock("@openbot/contracts/hidden-features", async (original) => {
      const real = await original<typeof import("@openbot/contracts/hidden-features")>();
      const surfaces = {
        ...real.HIDDEN_FEATURE_SURFACES,
        "vault-cards": {
          ...real.HIDDEN_FEATURE_SURFACES["vault-cards"],
          browserTools: browserTools ?? real.HIDDEN_FEATURE_SURFACES["vault-cards"].browserTools,
        },
      };
      return {
        ...real,
        HIDDEN_FEATURES: table,
        HIDDEN_FEATURE_SURFACES: surfaces,
        hiddenValues: (kind: keyof (typeof surfaces)["crm"], at: HiddenFeatures = table) =>
          real.HIDDEN_FEATURE_IDS.filter((id) => at[id]).flatMap((id) => [...surfaces[id][kind]]),
      };
    });
    const { OpenBotToolRouter } = await import("./agent/openbot-tool-router");
    const calls: Call[] = [];
    const options: ConstructorParameters<typeof OpenBotToolRouter>[0] = Object.create(
      new Proxy({}, { get: (_t, key) => (typeof key === "symbol" ? undefined : standIn(String(key), calls)) }),
    );
    const respond = vi.fn();
    const client = { running: true, provider: "claude", respond, respondError: vi.fn() };
    const request = {
      id: 9,
      method: "item/tool/call",
      params:
        outer === undefined
          ? { threadId: "t1", turnId: "u1", callId: "c1", namespace, tool, arguments: argumentsOf }
          : {
              threadId: "t1",
              turnId: "u1",
              callId: "c1",
              namespace: "openbot",
              tool: "tool_call",
              arguments: { name: outer, arguments: argumentsOf },
            },
    };
    await Effect.runPromise(
      new OpenBotToolRouter(options).handle(Object.create(client), Object.create(request)).pipe(Effect.ignore),
    );
    return {
      text: JSON.stringify(respond.mock.calls[0]?.[1] ?? null),
      used: calls.map((call) => call.path).filter((path) => !/^(?:conversation|hooks|codexSubagentParent)/u.test(path)),
    };
  }

  for (const [id, tools] of [
    ["hosted-sites", SITE_TOOLS],
    ["crm", CRM_TOOLS],
    ["chat-bridges", MESSAGING_TOOLS],
  ] as const) {
    for (const tool of tools) {
      it(`refuses ${tool} by name, before it uses any dependency, because ${id} is hidden`, async () => {
        const result = await answer(only(id), "openbot", tool);
        expect(result.text).toMatch(/not available in this build/iu);
        expect(result.text).not.toMatch(/online services/iu);
        expect(result.used).toEqual([]);
      });

      it(`refuses ${tool} through openbot.tool_call the same way`, async () => {
        const result = await answer(only(id), "openbot", "tool_call", [], {}, `openbot.${tool}`);
        expect(result.text).toMatch(/not available in this build/iu);
        expect(result.used).toEqual([]);
      });

      it(`does not refuse ${tool} on the hidden-feature rule once the entry is flipped (and central services are available)`, async () => {
        const result = await answer(none, "openbot", tool);
        expect(result.text).not.toMatch(/not available in this build/iu);
      });
    }
  }

  it("refuses a hidden tool of the browser namespace by name, called directly, before it uses any dependency", async () => {
    const result = await answer({ ...none, "vault-cards": true }, "openbot_browser", "fill_card", ["fill_card"]);
    expect(result.text).toMatch(/not available in this build/iu);
    expect(result.used).toEqual([]);
  });

  it("refuses it the same way through openbot.tool_call, and lets a browser tool that is not hidden through to dispatch", async () => {
    const through = await answer(
      { ...none, "vault-cards": true },
      "openbot",
      "tool_call",
      ["fill_card"],
      {},
      "openbot_browser.fill_card",
    );
    expect(through.text).toMatch(/not available in this build/iu);
    expect(through.used).toEqual([]);
    const other = await answer({ ...none, "vault-cards": true }, "openbot_browser", "list_tabs", ["fill_card"]);
    expect(other.text).not.toMatch(/not available in this build/iu);
  });

  it("does not refuse the browser tool once its feature is flipped back", async () => {
    const result = await answer(none, "openbot_browser", "fill_card", ["fill_card"]);
    expect(result.text).not.toMatch(/not available in this build/iu);
  });

  for (const tool of CARD_BROWSER_TOOLS) {
    it(`refuses ${tool} by name, direct and through openbot.tool_call, before it uses any dependency, because the Vault cards are hidden`, async () => {
      const direct = await answer(only("vault-cards"), "openbot_browser", tool);
      expect(direct.text).toMatch(/not available in this build/iu);
      expect(direct.used).toEqual([]);
      const through = await answer(
        only("vault-cards"),
        "openbot",
        "tool_call",
        undefined,
        {},
        `openbot_browser.${tool}`,
      );
      expect(through.text).toMatch(/not available in this build/iu);
      expect(through.used).toEqual([]);
    });
  }

  for (const tool of ["save_vault_item", "request_vault_item"]) {
    it(`refuses ${tool} with kind card before any approval or prompt, and lets kind login and contact through`, async () => {
      const refused = await answer(only("vault-cards"), "openbot_browser", tool, undefined, { kind: "card" });
      expect(refused.text).toMatch(/not available in this build/iu);
      expect(refused.used).toEqual([]);
      for (const kind of ["login", "contact"]) {
        const allowed = await answer(only("vault-cards"), "openbot_browser", tool, undefined, { kind });
        expect(allowed.text, `${tool} ${kind}`).not.toMatch(/not available in this build/iu);
      }
      const flipped = await answer(none, "openbot_browser", tool, undefined, { kind: "card" });
      expect(flipped.text).not.toMatch(/not available in this build/iu);
    });

    it(`refuses ${tool} with kind card through openbot.tool_call (the deferred path) before any approval or prompt`, async () => {
      const through = await answer(
        only("vault-cards"),
        "openbot",
        "tool_call",
        undefined,
        { kind: "card" },
        `openbot_browser.${tool}`,
      );
      expect(through.text).toMatch(/not available in this build/iu);
      expect(through.used).toEqual([]);
      const login = await answer(
        only("vault-cards"),
        "openbot",
        "tool_call",
        undefined,
        { kind: "login" },
        `openbot_browser.${tool}`,
      );
      expect(login.text).not.toMatch(/not available in this build/iu);
    });
  }
});
