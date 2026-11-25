import { execFileSync } from "node:child_process";

/**
 * T9 (LIC-1): E6 Code 2 is never sold. The scan below is the one the task names; every file it still finds sits in one group
 * of this table, with the reason it is not a paid feature. `docs/e6/no-paid-features.md` shows the same table.
 */
export const PAID_TERMS = "stripe|billing|credits?|pricing|referral|hosted.?server|paywall|upgrade";
export const PAID_SCAN_PATHS = ["src", "packages/ui", "packages/contracts"] as const;

export interface InventoryGroup {
  readonly id: string;
  readonly reason: string;
  /** A path ending in "/" matches a directory, any other path matches that file. */
  readonly files: readonly string[];
}

export const INVENTORY: readonly InventoryGroup[] = [
  {
    id: "server-side-contracts",
    reason:
      "Contracts that apps/auth-api, the mobile app and the hosting scripts still use. Server-side, not in the desktop bundle: the desktop imports none of them except the stored-data and disk-size imports that the guard test lists, and from hosted-servers.ts only the connection helpers (the plan, checkout, catalog and create-order parsers in it have no desktop caller; a test proves it).",
    files: [
      "packages/contracts/src/hosted-servers.ts",
      "packages/contracts/package.json",
      "packages/contracts/src/billing.ts",
      "packages/contracts/src/billing-details.ts",
      "packages/contracts/src/credits.ts",
      "packages/contracts/src/credit-media.ts",
      "packages/contracts/src/license.ts",
      "packages/contracts/src/referral.ts",
      "packages/contracts/src/custom-server-plans.ts",
      "packages/contracts/src/team-protocol/usage-credits-v1.ts",
    ],
  },
  {
    id: "server-side-ui",
    reason:
      "UI helpers that only apps/auth-api renders (OrderForm, money, CreditIcon, MakerLogo, their CSS and package exports). No desktop or web-client file imports them; the guard test fails if one does.",
    files: ["packages/ui/package.json", "packages/ui/src/features/billing/", "packages/ui/src/features/credits/"],
  },
  {
    id: "hosted-server-connection",
    reason:
      "A hosted server as a place to connect to: list, join, start, wake, restart, delete, install claim, storage and memory display, and the safe-mode and WebSocket plumbing around it. No price, plan, order, upgrade or purchase. The account side stays behind CENTRAL_SERVICES_AVAILABLE (T7). Some of these files also name a provider's media or usage credits (third-party-credits below) or the CRM Stripe key store (application-services); the hosted-server wiring is their main content.",
    files: [
      "packages/contracts/src/ipc-team-host.ts",
      "packages/contracts/src/ipc-desktop-apis.ts",
      "packages/contracts/src/ipc-endpoints.ts",
      "packages/contracts/src/mobile-connect.ts",
      "packages/contracts/src/team-api-routes.ts",
      "packages/ui/src/features/servers/",
      "packages/ui/src/features/settings/hosted-servers.css",
      "packages/ui/src/features/settings/SettingsProfileTab.tsx",
      "src/backend/agent/openbot-tool-router.ts",
      "src/main/application-services.ts",
      "src/main/central-auth-manager.ts",
      "src/main/central-services-activation.test.ts",
      "src/main/central-services-services.test.ts",
      "src/main/external-destinations.test.ts",
      "src/main/host-release-service.ts",
      "src/main/hosted-server-activity.ts",
      "src/main/hosted-server-bootstrap.ts",
      "src/main/hosted-server-service.ts",
      "src/main/hosted-server-start-retry.ts",
      "src/main/index.ts",
      "src/main/ipc-call-log.test.ts",
      "src/main/ipc/hosted-server-handlers.ts",
      "src/main/local-account-manager.ts",
      "src/main/local-account-manager.test.ts",
      "src/main/remote-agent-decoding.ts",
      "src/main/remote-server-event-stream.ts",
      "src/main/remote-server-manager.ts",
      "src/main/request-log-config.ts",
      "src/main/server-memory.ts",
      "src/main/server-mode.ts",
      "src/main/start.ts",
      "src/preload/app-decoding.test.ts",
      "src/preload/app-decoding.ts",
      "src/preload/index.ts",
      "src/preload/team-decoding.test.ts",
      "src/preload/team-decoding.ts",
      "src/renderer/src/WorkspaceOverlays.tsx",
      "src/renderer/src/WorkspaceShell.tsx",
      "src/renderer/src/app-message-projection.ts",
      "src/renderer/src/app-port.ts",
      "src/renderer/src/features/files/ServerStoragePanel.tsx",
      "src/renderer/src/features/servers/",
      "src/renderer/src/features/sidebar/storage-card.ts",
      "src/renderer/src/features/usage/UsageMachine.tsx",
      "src/renderer/src/features/web-client/WebWorkspace.tsx",
      "src/renderer/src/features/web-client/web-account.ts",
      "src/renderer/src/features/web-client/web-client-context.tsx",
      "src/renderer/src/features/web-client/web-host-lifecycle.ts",
      "src/renderer/src/features/web-client/web-hosted-server-state.ts",
      "src/renderer/src/features/web-client/web-hosted-server-wake.ts",
      "src/renderer/src/features/web-client/web-hosted-servers.ts",
      "src/renderer/src/styles.css",
    ],
  },
  {
    id: "third-party-credits",
    reason:
      "Credits, balance, quota or billing of a service the user signs in to (Claude, Codex, Cursor, Grok, Muse, ACP agents, Sunra, Higgsfield): the provider's state shown as the user's own, never E6's. Includes the provider media services and their credit read-outs in the page rail, workflow media steps and the Team API.",
    files: [
      "packages/contracts/src/ipc-agent-events.ts",
      "packages/contracts/src/ipc-agent-status.ts",
      "packages/contracts/src/team-protocol/browser-egress-v1.ts",
      "packages/contracts/src/team-protocol/current.ts",
      "packages/contracts/src/team-protocol/fixtures/v10/baseline-capabilities.json",
      "packages/contracts/src/team-protocol/optional-events.ts",
      "packages/contracts/src/team-protocol/optional-routes.ts",
      "packages/contracts/src/team-protocol/provider-usage-reset-v1.ts",
      "packages/contracts/src/team-protocol/workflows-higgsfield-v1.ts",
      "packages/contracts/src/team-protocol/workflows-media-catalog-v1.ts",
      "packages/contracts/src/team-protocol/workflows-media-catalog-v2.ts",
      "packages/contracts/src/team-protocol/workflows-media-service-account-v1.ts",
      "packages/contracts/src/team-protocol/workflows-sunra-v1.ts",
      "packages/contracts/src/ipc-workflows.ts",
      "packages/ui/src/components/ProviderModelPicker.tsx",
      "packages/ui/src/features/conversation/ComposerNotice.tsx",
      "packages/ui/src/features/settings/ProviderSettingsPage.tsx",
      "packages/ui/src/features/window/",
      "packages/ui/src/features/workflows/",
      "src/backend/acp-flavor-opencode.ts",
      "src/backend/acp-flavor.ts",
      "src/backend/agent-service.ts",
      "src/backend/agent/account-usage.ts",
      "src/backend/agent/provider-accounts.ts",
      "src/backend/agent/provider-diagnostics.ts",
      "src/backend/agent/provider-runtime.ts",
      "src/backend/agent/turn-lifecycle.ts",
      "src/backend/claude-client.ts",
      "src/backend/cursor-usage.ts",
      "src/backend/grok-client.ts",
      "src/backend/muse-client.ts",
      "src/backend/pi-client.ts",
      "src/backend/protocol.ts",
      "src/backend/workflows/higgsfield-media.ts",
      "src/backend/workflows/mcp-media.ts",
      "src/backend/workflows/media-catalog.ts",
      "src/backend/workflows/sunra-media.ts",
      "src/backend/workflows/workflow-tools.ts",
      "src/main/browser-egress-mux.ts",
      "src/main/ipc/agent-handlers.ts",
      "src/main/ipc/workflow-handlers.ts",
      "src/main/team-api-server.ts",
      "src/main/team-api/client-use.ts",
      "src/main/team-api/dependencies.ts",
      "src/main/team-api/route-usage-credits.ts",
      "src/main/team-api/route-workflows.ts",
      "src/preload/workflow-decoding.ts",
      "src/renderer/src/features/account/account-context.tsx",
      "src/renderer/src/features/agents/agent-event-bridge.tsx",
      "src/renderer/src/features/conversation/ConversationComposer.tsx",
      "src/renderer/src/features/usage/plan-limit-rows.ts",
      "src/renderer/src/features/web-client/web-account-usage.ts",
      "src/renderer/src/features/web-client/web-runtime.ts",
      "src/renderer/src/features/web-client/web-workflows.ts",
      "src/renderer/src/features/window/WorkspacePageRail.tsx",
      "src/renderer/src/features/workflows/workflow-media-credits.ts",
      "src/renderer/src/features/workflows/WorkflowsCanvas.tsx",
      "src/renderer/src/features/workflows/workflows-port.ts",
    ],
  },
  {
    id: "credit-step-refusal",
    reason:
      "The T9 removal itself: the code that refuses to write, shows as unavailable and never runs a workflow step on a credit model, and the tests that prove it and that guard the removals.",
    files: [
      "src/backend/workflows/workflow-credit-policy.ts",
      "src/backend/workflows/workflow-credit-policy.test.ts",
      "src/backend/workflows/workflow-tools-central.test.ts",
      "src/backend/workflows/workflows-credit-guard.test.ts",
      "src/backend/workflows/workflows.ts",
      "src/main/paid-features-removed.test.ts",
      "src/main/ipc/email-code-verification.test.ts",
      "src/renderer/src/central-services-hidden.test.ts",
      "src/renderer/src/central-services-mount.test.ts",
      "src/renderer/src/features/marketplace/local-icon.test.ts",
      "src/renderer/src/features/settings/settings-tabs.test.ts",
      "src/renderer/src/features/workflows/WorkflowImageNode.credit.test.tsx",
      "src/renderer/src/features/workflows/workflow-media-catalog.test.ts",
      "src/renderer/src/no-referral-capture.test.ts",
    ],
  },
  {
    id: "crm-stripe",
    reason:
      "The CRM page's Stripe connector and customer fields: it reads the user's own Stripe account with the user's own read-only key. Not E6 billing.",
    files: [
      "packages/contracts/src/ipc-crm.ts",
      "packages/contracts/src/team-protocol/crm-v1.ts",
      "packages/ui/src/features/crm/",
      "packages/ui/src/features/settings/brand-marks.tsx",
      "src/backend/agent/crm-tool.ts",
      "src/backend/crm/",
      "src/renderer/src/preview/mock-crm.ts",
    ],
  },
  {
    id: "marketplace-apps",
    reason:
      "Marketplace entries for third-party apps (Stripe, RevenueCat, Higgsfield, Sunra and others) whose own description uses these words, and the MCP server list that offers Stripe's server. Not E6 features.",
    files: [
      "src/backend/mcp-server-store.ts",
      "src/renderer/src/features/settings/marketplace-plugin-catalog.ts",
      "src/renderer/src/features/settings/marketplace-plugin-text.ts",
    ],
  },
  {
    id: "vault-billing-contact",
    reason: "A vault card's billing-address contact: the user's own card autofill, not a purchase flow.",
    files: [
      "packages/contracts/src/ipc-vault.ts",
      "packages/contracts/src/team-protocol/vault-v1.ts",
      "packages/contracts/src/team-protocol/vault-v2.ts",
      "packages/contracts/src/team-protocol/vault-v3.ts",
      "packages/contracts/src/team-protocol/vault-v4.ts",
      "packages/ui/src/features/vault/",
      "src/backend/agent/attention-registry.ts",
      "src/backend/agent/tool-guidance.ts",
      "src/backend/browser-cdp.ts",
      "src/backend/browser-tools.ts",
      "src/backend/vault-items.ts",
      "src/main/link-account-service.ts",
      "src/main/vault-inputs.ts",
      "src/main/vault-service.test.ts",
      "src/main/vault-service.ts",
      "src/main/vault-store.ts",
      "src/preload/vault-decoding.test.ts",
      "src/preload/vault-decoding.ts",
    ],
  },
  {
    id: "other-meaning",
    reason:
      "The word means something else: a WebSocket or SQLite upgrade, a database upgrade note, a model's list price in a cost estimate, a feedback or channel icon name, a browser flow-control credit, a docs comment.",
    files: [
      "packages/contracts/src/feedback.ts",
      "packages/ui/src/features/channels/channel-icons.ts",
      "packages/ui/src/icons.ts",
      "src/backend/AGENTS.md",
      "src/backend/agent/background-model.ts",
      "src/backend/agent/commit-co-author-tool.ts",
      "src/backend/agent/setting-links.ts",
      "src/backend/agent/usage-pricing.ts",
      "src/backend/database/agent-usage.ts",
      "src/main/browser-view-gateway.ts",
      "src/main/remote-screen-gateway.ts",
      "src/main/remote-viewer-proxy.ts",
      "src/main/request-log.test.ts",
      "src/main/request-log.ts",
      "src/main/server-safe-mode.ts",
      "src/main/team-api/server-safe-mode-api.ts",
      "src/main/team-store.ts",
      "src/preload/conversation-decoding.test.ts",
      "src/renderer/src/custom-backdrops.ts",
    ],
  },
  {
    id: "stored-history",
    reason:
      "History that must stay readable: database migrations, released schemas and their tests, and the release notes of past versions in 15 languages. A past note is not an offer in this build.",
    files: [
      "src/backend/migrations/",
      "src/backend/released-schemas/",
      "src/backend/openbot-database",
      "src/backend/migration-harness.ts",
      "src/backend/agent-memory-site-migration.test.ts",
      "src/backend/agent-task-migration.test.ts",
      "src/backend/agent-thread-",
      "src/backend/agent-usage-migration.test.ts",
      "src/backend/attachment-owner-index-migration.test.ts",
      "src/backend/crm-migration.test.ts",
      "src/backend/event-type-index-migration.test.ts",
      "src/backend/migration-guard-migration.test.ts",
      "src/backend/pre-registry-schema-migration.test.ts",
      "src/backend/released-schema-upgrade-migration.test.ts",
      "src/backend/routine-",
      "src/backend/thread-message-ordinal-index-migration.test.ts",
      "src/backend/workflow-",
      "src/renderer/src/features/updates/",
    ],
  },
  {
    id: "fixtures",
    reason: "Stories, preview and mock data: sample text and fake rows, no behaviour.",
    files: ["src/renderer/stories/", "src/renderer/src/preview/"],
  },
];

/** The group of a file, or null when no group names it. A prefix without a trailing "/" matches a file name start. */
export function groupOf(file: string): InventoryGroup | null {
  for (const group of INVENTORY) {
    for (const entry of group.files) {
      if (entry.endsWith("/") ? file.startsWith(entry) : file === entry || file.startsWith(entry)) return group;
    }
  }
  return null;
}

/** The files with a hit, each with its number of hit lines, from the scan the task names. */
export function scan(root: string): Map<string, number> {
  const out = execFileSync("git", ["grep", "-c", "-i", "-E", PAID_TERMS, "--", ...PAID_SCAN_PATHS], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const counts = new Map<string, number>();
  for (const line of out.split("\n")) {
    const cut = line.lastIndexOf(":");
    if (cut > 0) counts.set(line.slice(0, cut), Number(line.slice(cut + 1)));
  }
  return counts;
}

export interface GroupTotals {
  readonly group: InventoryGroup;
  readonly files: number;
  readonly lines: number;
}

export function totals(counts: ReadonlyMap<string, number>): { groups: GroupTotals[]; unlisted: string[] } {
  const sums = new Map<string, { files: number; lines: number }>();
  const unlisted: string[] = [];
  for (const [file, lines] of counts) {
    const group = groupOf(file);
    if (!group) {
      unlisted.push(file);
      continue;
    }
    const sum = sums.get(group.id) ?? { files: 0, lines: 0 };
    sums.set(group.id, { files: sum.files + 1, lines: sum.lines + lines });
  }
  return {
    groups: INVENTORY.map((group) => ({ group, ...(sums.get(group.id) ?? { files: 0, lines: 0 }) })),
    unlisted: unlisted.sort(),
  };
}

if (import.meta.main) {
  const { groups, unlisted } = totals(scan(process.cwd()));
  const rows = groups.map(({ group, files, lines }) => `| \`${group.id}\` | ${files} | ${lines} |`);
  process.stdout.write(`${rows.join("\n")}\n${unlisted.length > 0 ? `UNLISTED\n${unlisted.join("\n")}\n` : ""}`);
}
