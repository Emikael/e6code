/**
 * HIDE-1: features that are not developer work are hidden, not deleted. This table is the one place that says which,
 * and `HIDDEN_FEATURE_SURFACES` is the one place that says what each one takes away. Every consumer (the tool catalog,
 * the tool router, Server Settings, the rail, Marketplace, the Team API, background start-up, the managed skills)
 * reads them, so a test can flip one entry and see the entry points and the tools come back. Nothing here deletes
 * stored data, a contract, a translation or a style.
 */
export const HIDDEN_FEATURE_IDS = [
  "crm",
  "chat-bridges",
  "hosted-sites",
  "image-generation",
  "vault-cards",
  "github-connector",
] as const;
export type HiddenFeatureId = (typeof HIDDEN_FEATURE_IDS)[number];
export type HiddenFeatures = Readonly<Record<HiddenFeatureId, boolean>>;

/**
 * Each entry is switched on in the stage that hides that feature (T14, 14b to 14f): an entry that is `false` here has
 * its surfaces below filled in, but nothing reads it yet.
 */
export const HIDDEN_FEATURES: HiddenFeatures = {
  crm: true,
  "chat-bridges": true,
  "hosted-sites": true,
  "image-generation": true,
  "vault-cards": true,
  "github-connector": true,
};

export interface HiddenFeatureSurfaces {
  /** Tools of the `openbot` namespace. */
  readonly openbotTools: readonly string[];
  /** Tools of the `openbot_browser` namespace. */
  readonly browserTools: readonly string[];
  /** Sections of the Server Settings modal. */
  readonly serverSettingsSections: readonly string[];
  /** Pages of the rail and its More menu. */
  readonly railPages: readonly string[];
  /** Marketplace app ids. */
  readonly marketplaceAppIds: readonly string[];
  /** Team API capabilities that are not advertised. */
  readonly capabilities: readonly string[];
  /** Groups of the desktop IPC surface that refuse every call. */
  readonly ipcGroups: readonly string[];
  /** `e6code2://` link kinds that are ignored. */
  readonly deepLinkKinds: readonly string[];
  /** Managed skills (app-owned copies in agent workspaces) that are not kept in workspaces. */
  readonly managedSkills: readonly string[];
  /** Workflow trigger types that the editor does not offer (stored workflows keep them). */
  readonly workflowTriggers: readonly string[];
  /** Workflow output targets that the editor does not offer (stored workflows keep them). */
  readonly workflowOutputs: readonly string[];
}

const NOTHING: HiddenFeatureSurfaces = {
  openbotTools: [],
  browserTools: [],
  serverSettingsSections: [],
  railPages: [],
  marketplaceAppIds: [],
  capabilities: [],
  ipcGroups: [],
  deepLinkKinds: [],
  managedSkills: [],
  workflowTriggers: [],
  workflowOutputs: [],
};

export const HIDDEN_FEATURE_SURFACES: Readonly<Record<HiddenFeatureId, HiddenFeatureSurfaces>> = {
  crm: {
    ...NOTHING,
    openbotTools: ["crm_find", "crm_customer", "crm_payments", "crm_propose"],
    // The Experimental section holds nothing but the CRM switch.
    serverSettingsSections: ["experimental"],
    railPages: ["crm"],
    capabilities: ["crm-v1"],
    ipcGroups: ["crm"],
  },
  // The webhook relay and the shared Signal ingress are not part of this entry (the GitHub connector has its own);
  // the routine result destinations are bridge places but the feature (and its capability) stays, with no places to
  // offer.
  "chat-bridges": {
    ...NOTHING,
    openbotTools: [
      "messaging_remember",
      "messaging_forget_memory",
      "messaging_history",
      "messaging_list_places",
      "messaging_post",
    ],
    marketplaceAppIds: ["slack", "discord", "telegram", "whatsapp"],
    capabilities: [
      "discord-access-v1",
      "whatsapp-connector-v1",
      "whatsapp-working-message-v1",
      "whatsapp-status-reactions-v1",
    ],
    ipcGroups: ["messaging"],
    deepLinkKinds: ["slack-workspace", "discord-guild"],
    workflowTriggers: ["discord", "telegram", "slack"],
    // `channel` is the output to a place of a connected chat app; `chat-channel` (an OpenBot channel) stays.
    workflowOutputs: ["discord", "telegram", "slack", "channel"],
  },
  "hosted-sites": {
    ...NOTHING,
    openbotTools: ["list_sites", "publish_site", "replace_site", "delete_site"],
    serverSettingsSections: ["sites"],
    capabilities: ["hosted-sites-v1"],
    ipcGroups: ["hostedSites"],
    managedSkills: ["openbot-site-hosting"],
  },
  "image-generation": NOTHING,
  // The Vault tab, the login and contact tools and the vault capabilities stay: cards are filtered inside them.
  "vault-cards": {
    ...NOTHING,
    browserTools: ["fill_card", "request_link_payment"],
    // The Link account is a second source of cards (request_link_payment, the Link row of the Cards tab).
    ipcGroups: ["linkAccount"],
  },
  // Until E6 has its own GitHub App (ENG-392): the connector offers OpenBot's App, which sends the events of the
  // repositories it is installed on to OpenBot and can write to them. With the entry on there is no GitHub App at all,
  // also when the environment names another one (`githubAppConfig`). The stored sign-in is kept. `connectors-v1` is
  // not listed: the chat apps share it, so its GitHub routes refuse because no GitHub connector is passed.
  "github-connector": {
    ...NOTHING,
    marketplaceAppIds: ["github"],
    capabilities: ["workflows-github-v1"],
    ipcGroups: ["githubConnector"],
    workflowTriggers: ["github"],
    workflowOutputs: ["github"],
  },
};

export function isHidden(id: HiddenFeatureId, table: HiddenFeatures | undefined = HIDDEN_FEATURES): boolean {
  return table[id];
}

/** The values of one kind of surface, over every feature that is hidden in the table, in the order of the table. */
export function hiddenValues(kind: keyof HiddenFeatureSurfaces, table: HiddenFeatures = HIDDEN_FEATURES): string[] {
  return HIDDEN_FEATURE_IDS.filter((id) => table[id]).flatMap((id) => [...HIDDEN_FEATURE_SURFACES[id][kind]]);
}

/** Whether a Team API capability is one that a hidden feature takes away (it is not advertised, offered or used). */
export function isHiddenCapability(capability: string, table: HiddenFeatures = HIDDEN_FEATURES): boolean {
  return hiddenValues("capabilities", table).includes(capability);
}

/** A capability list without the capabilities that a hidden feature takes away. */
export function withoutHiddenCapabilities<Capability extends string>(
  capabilities: readonly Capability[],
  table: HiddenFeatures = HIDDEN_FEATURES,
): Capability[] {
  const hidden = hiddenValues("capabilities", table);
  return capabilities.filter((capability) => !hidden.includes(capability));
}
