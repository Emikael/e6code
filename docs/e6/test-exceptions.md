# Test exceptions

Provisional exceptions to the recommended test policy (OPEN-5, see [AGENTS.md, Tests](../../AGENTS.md#tests)), for the maintainer to decide.

The policy permits Vitest files for database migrations, the renderer-to-main trust boundary, secret redaction and lint or UI check rules, and for git and checkpoint logic ported from E6 Code 1.

E6 added 179 Vitest files since it imported OpenBot (commit `bfe96ba0`). None of them is ported git or checkpoint logic, a database migration test, or a Biome lint rule or UI check rule fixture. (`src/main/mcp-oauth-store.test.ts` tests a one-time change of a saved file, not of the database. Tests of E6's own check scripts are not lint or UI check rule fixtures. Both are listed.) None is wholly inside the policy, so all 179 are listed below: 2 mixed files and 177 others. No test was deleted.

This list covers added files only. It does not cover tests that E6 changed or added inside a file that came from OpenBot.

## Mixed: only a part is inside the policy (2)

| File | Inside the policy | Also tests | Added by |
| --- | --- | --- | --- |
| `src/main/external-destinations.test.ts` | trust boundary, navigation policy: the addresses that the window can ask the main process to open | the homepage that `package.json` names (line 13) | ENG-352 |
| `src/main/request-log.test.ts` | secret redaction on a log path: what the request log writes about a request | the header of the log file (line 719) and the wiring to Node's diagnostics channels (line 752) | ENG-343 |

## Other files (177)

A file is also here when it is not clear whether it is in a permitted area. Some entries test refusals at the IPC or Team API boundary of a feature that is off: they are listed because they are about the switch, not about the boundary rules that the policy names. The text in the second column is the first test group or test name in the file.

### Scripts: E6 guards, evidence tools, end-to-end verdict logic and development services (46)

| File | What it starts with | Added by |
| --- | --- | --- |
| `scripts/dev-bind-hosts.test.ts` | the one validator of a development bind address | ENG-351 |
| `scripts/dev-readiness.test.ts` | waiting for a development service to answer | ENG-351 |
| `scripts/dev-services-loopback.test.ts` | the dev services bind to the loopback address | ENG-351 |
| `scripts/e6-app-driver.test.ts` | the members of a process group, read with ps | ENG-351 |
| `scripts/e6-brand-assets-check.test.ts` | the denylist | ENG-345 |
| `scripts/e6-brand-assets-handoff.test.ts` | the E6 assets from the Designer's handoff | ENG-345 |
| `scripts/e6-brand-check.test.ts` | the forms of the name | ENG-344 |
| `scripts/e6-brand-lookups.test.ts` | finding the brand steps' controls reads no text and no name | ENG-344 |
| `scripts/e6-brand-surfaces.test.ts` | the three steps on pages that render the catalogs | ENG-344 |
| `scripts/e6-dock-tray-evidence.test.ts` | the images of the Dock and the menu bar | ENG-345 |
| `scripts/e6-fresh-profile.test.ts` | freshProfileNames | ENG-351 |
| `scripts/e6-gate-driver.test.ts` | the first-run screens the gate clicks through | ENG-351 |
| `scripts/e6-git-state.test.ts` | the git state of a worktree | ENG-351 |
| `scripts/e6-hidden-surfaces.test.ts` | the expected sets are real texts of the window | `5de4326d` |
| `scripts/e6-hidden-tool-dump.test.ts` | the tool dump that an agent sees while the features are hidden | `5de4326d` |
| `scripts/e6-image-hash.test.ts` | a PNG's picture hash | ENG-345 |
| `scripts/e6-isolation-control.test.ts` | ownershipGate | ENG-342 |
| `scripts/e6-isolation-verdicts.test.ts` | agent tool verdicts | ENG-342 |
| `scripts/e6-listeners.test.ts` | a listing that lsof answers with exit 0 | ENG-351 |
| `scripts/e6-marketplace-icons.test.ts` | the probe of what the Marketplace page loads | ENG-352 |
| `scripts/e6-no-openbot-links.test.ts` | no user-reachable OpenBot link in the application | ENG-352 |
| `scripts/e6-no-upstream-dns.test.ts` | resolvableName | ENG-351 |
| `scripts/e6-no-upstream-report.test.ts` | parseRequestLog | ENG-343 |
| `scripts/e6-offscreen-motion.test.ts` | the off-screen motion verdict | `1b544d66` |
| `scripts/e6-openbot-links.test.ts` | the finder of OpenBot links | ENG-352 |
| `scripts/e6-owned-stop.test.ts` | stopOwnedApp | ENG-343 |
| `scripts/e6-packaging-guard.test.ts` | what a package contains and fetches | ENG-351 |
| `scripts/e6-page-pointer.test.ts` | the point a real mouse press is sent to | `ee9d387d` |
| `scripts/e6-paid-surfaces.test.ts` | what the paid-surfaces steps of the e2e run accept | `f99f4623` |
| `scripts/e6-paid-term-inventory.test.ts` | the inventory of the paid-feature terms (T9, LIC-1) | `f99f4623` |
| `scripts/e6-plant-state.test.ts` | the planted profile state | ENG-351 |
| `scripts/e6-release-gate.test.ts` | the release gate's two launches | ENG-351 |
| `scripts/e6-release-guard.test.ts` | release file names | ENG-351 |
| `scripts/e6-release-on-failure.test.ts` | runOrClose | ENG-351 |
| `scripts/e6-run-files.test.ts` | run directory and exclusive files | ENG-343 |
| `scripts/e6-run-finish.test.ts` | finishRun | ENG-343 |
| `scripts/e6-screen-settled.test.ts` | the condition that says an onboarding screen has finished opening | ENG-351 |
| `scripts/e6-stop-proof.test.ts` | the stop proof with a real process group whose leader is gone and whose child is alive | ENG-351 |
| `scripts/e6-tripwire.test.ts` | the tripwire | ENG-351 |
| `scripts/e6-update-feed-config.test.ts` | the build config has no update feed | ENG-349 |
| `scripts/e6-upstream-hosts.test.ts` | hostKeysOf | ENG-343 |
| `scripts/e6-visor-surfaces.test.ts` | the required Visor steps | ENG-345 |
| `scripts/e6-web-app-info.test.ts` | the web client's central-services policy | ENG-344 |
| `scripts/host-manager-loop.test.ts` | the Host Manager release loop | ENG-349 |
| `scripts/install-git-hooks.test.ts` | install-git-hooks | ENG-342 |
| `scripts/provider-cli-canary-manager.test.ts` | the provider CLI canary's runtime manager | ENG-349 |

### Main process (55)

| File | What it starts with | Added by |
| --- | --- | --- |
| `src/main/analytics-inert.test.ts` | product analytics and error reports cannot be switched on in this build | ENG-352 |
| `src/main/app-icon.test.ts` | the icon of each logo colour | ENG-345 |
| `src/main/central-services-account.test.ts` | the account IPC while central services are off | ENG-351 |
| `src/main/central-services-activation.test.ts` | saved host start on launch | ENG-351 |
| `src/main/central-services-local-child.test.ts` | a local child server while central services are off | ENG-351 |
| `src/main/central-services-policy.test.ts` | the central services switch | ENG-351 |
| `src/main/central-services-saved-servers.test.ts` | a saved direct-HTTP server while central services are off | ENG-351 |
| `src/main/central-services-services.test.ts` | central-only services reject on their own | ENG-351 |
| `src/main/central-services-startup.test.ts` | startup with a stale API address in the environment | ENG-351 |
| `src/main/chat-bridges-hidden-relays.test.ts` | the shared Signal ingress while the chat bridges are hidden | `5de4326d` |
| `src/main/chat-bridges-startup.test.ts` | startChatBridges | `c9d5ceac` |
| `src/main/crm-startup-store.test.ts` | a launch while the CRM is hidden, over a real database and the real CRM files | `5de4326d` |
| `src/main/crm-startup.test.ts` | the CRM at launch | `6ea60059` |
| `src/main/deep-link-router.test.ts` | deepLinkRoute while central services are available | ENG-351 |
| `src/main/development-worktree-icon.test.ts` | the dev worktree tint on the rendered dev icon | ENG-345 |
| `src/main/hidden-features-wiring.test.ts` | how the HIDE-1 table reaches the services of the desktop app (source guard, supporting the behaviour tests) | `2f64c02f` |
| `src/main/host-events-restore-routine-online.test.ts` | a webhook routine that a transfer brings, while online services are on | ENG-377 |
| `src/main/host-events-restore-routine.test.ts` | a webhook routine of a (each kind) that a transfer brings, while online services are off | ENG-377 |
| `src/main/host-events-webhook-guard.test.ts` | the webhook routine write rule while central services are off | ENG-351 |
| `src/main/host-release-service.test.ts` | the release check of the host | ENG-349 |
| `src/main/host-service-local.test.ts` | the local host while central services are off | ENG-351 |
| `src/main/host-update-coordinator.test.ts` | the app side of the Host Manager update handoff while updates are off | ENG-349 |
| `src/main/host-update-startup.test.ts` | host-update state at startup and relaunch while updates are off | ENG-349 |
| `src/main/hosted-site-service.test.ts` | hosted site publishing | ENG-340 |
| `src/main/ipc-call-log.test.ts` | ipcCallRecorder | ENG-351 |
| `src/main/ipc/crm-handlers-hidden.test.ts` | the crm IPC group | `6ea60059` |
| `src/main/ipc/email-code-verification.test.ts` | the sign-in code that the app sends for verification | `34a8967c` |
| `src/main/ipc/hosted-site-handlers-hidden.test.ts` | the hostedSites IPC group | `2f64c02f` |
| `src/main/ipc/link-account-handlers-hidden.test.ts` | the linkAccount IPC group | `15e7b23b` |
| `src/main/ipc/messaging-handlers-hidden.test.ts` | the messaging IPC group | `c9d5ceac` |
| `src/main/ipc/vault-handlers-hidden.test.ts` | the Vault IPC group on a remote host that still has cards | `15e7b23b` |
| `src/main/link-account-startup.test.ts` | startLinkAccount | `15e7b23b` |
| `src/main/local-account-manager.test.ts` | the local account | ENG-351 |
| `src/main/local-host.test.ts` | local host provisioning | ENG-351 |
| `src/main/main-logs-path.test.ts` | main process folders | ENG-340 |
| `src/main/managed-skill-service-hidden.test.ts` | the site-hosting managed skill while hosted sites are hidden | `2f64c02f` |
| `src/main/mcp-oauth-store.test.ts` | the saved MCP sign-ins of an earlier build | ENG-352 |
| `src/main/newer-database-recovery.test.ts` | a database from a newer version, while updates are off | ENG-349 |
| `src/main/paid-features-removed.test.ts` | the IPC surface of the desktop app | `ba17b2b7` |
| `src/main/provider-runtime-blocklist-build.test.ts` | the blocklist as the build bundles it | ENG-349 |
| `src/main/provider-runtime-blocklist.test.ts` | the blocklist of provider runtime versions | ENG-349 |
| `src/main/remote-desktop-local-only.test.ts` | discovering a remote desktop runtime while central services are off | ENG-351 |
| `src/main/request-host.test.ts` | isValidHost | ENG-343 |
| `src/main/request-log-config.test.ts` | request log switch | ENG-343 |
| `src/main/request-log-gate.test.ts` | request log build switch | ENG-343 |
| `src/main/request-log-install.test.ts` | installRequestLog | ENG-343 |
| `src/main/request-log-peer.test.ts` | the remote address of a main-process request, real fetch and node:http | ENG-351 |
| `src/main/shared-vault-name.test.ts` | Bitwarden | ENG-344 |
| `src/main/shared-vault-use-time.test.ts` | 1Password at use time | ENG-344 |
| `src/main/skill-package.test.ts` | skill folder archive | ENG-340 |
| `src/main/start-recovery-window.test.ts` | the startup recovery window offers no upstream download | ENG-352 |
| `src/main/team-api/connector-routes-hidden.test.ts` | the Team API connector routes while the chat bridges are hidden (no messaging connector is passed) | `c9d5ceac` |
| `src/main/team-api/route-workflows-webhook.test.ts` | the Team API workflow routes while central services are off | ENG-351 |
| `src/main/update-policy.test.ts` | the update switch | ENG-349 |
| `src/main/vault-service-hidden-cards.test.ts` | the Vault service while payment cards are hidden | `15e7b23b` |

### Backend (25)

| File | What it starts with | Added by |
| --- | --- | --- |
| `src/backend/agent/developer-instructions.test.ts` | the agent instructions while central services are off | ENG-351 |
| `src/backend/agent/hidden-card-wording.test.ts` | the guidance of the Vault while payment cards are hidden | `15e7b23b` |
| `src/backend/agent/hosted-site-coordinator-restore.test.ts` | the hosted-site coordinator at start-up, while hosted sites are hidden | `4dd396af` |
| `src/backend/agent/image-generation-switch.test.ts` | the Codex features of a normal agent thread | `2928acd2` |
| `src/backend/agent/openbot-tool-router-central.test.ts` | the router with central services off | ENG-351 |
| `src/backend/app-home-folder.test.ts` | installed OpenBot guard | ENG-340 |
| `src/backend/attachment-files.test.ts` | attachment sources | ENG-340 |
| `src/backend/central-tools.test.ts` | the openbot tool list while central services are off | ENG-351 |
| `src/backend/guarded-walk.test.ts` | guarded walk | ENG-340 |
| `src/backend/hidden-tools.test.ts` | the HIDE-1 policy table | `2f64c02f` |
| `src/backend/hidden-vault.test.ts` | vaultCardGuard | `15e7b23b` |
| `src/backend/local-mcp-bridge-hidden.test.ts` | the local MCP bridge and the tools that a hidden feature takes away | `2f64c02f` |
| `src/backend/mcp-oauth-loopback.test.ts` | MCP sign-in with the app's own registration and a loopback redirect | ENG-352 |
| `src/backend/mcp-open-bot-refusing-fetch.test.ts` | the fetch of the silent MCP probe | `5cda8603` |
| `src/backend/messaging/messaging-store-hidden.test.ts` | the messaging store while the chat bridges are hidden | `c9d5ceac` |
| `src/backend/openbot-database-hidden-cards.test.ts` | the search of conversation messages while payment cards are hidden | `beeece97` |
| `src/backend/routine-results/routine-results-hidden.test.ts` | the routine results while the chat bridges are hidden | `c9d5ceac` |
| `src/backend/workflows/workflow-bridge-policy.test.ts` | a workflow write while the chat bridges are hidden | `c9d5ceac` |
| `src/backend/workflows/workflow-credit-policy.test.ts` | which steps are credit steps | `ad321d91` |
| `src/backend/workflows/workflow-tools-central.test.ts` | edit_workflow while central services are off | ENG-351 |
| `src/backend/workflows/workflow-webhook-policy.test.ts` | the webhook write policy while central services are off | ENG-351 |
| `src/backend/workflows/workflows-chat-bridge-guard.test.ts` | the workflow write path while the chat bridges are hidden | ENG-375 |
| `src/backend/workflows/workflows-credit-guard.test.ts` | the workflow write path and credit steps | `ad321d91` |
| `src/backend/workflows/workflows-media-concurrency.test.ts` | how many pictures a workflow makes at once | `3051c4bc` |
| `src/backend/workflows/workflows-webhook-guard.test.ts` | the workflow write path while central services are off | ENG-351 |

### Renderer (50)

| File | What it starts with | Added by |
| --- | --- | --- |
| `src/renderer/src/analytics-inert.test.ts` | the window sends no analytics and no error reports in this build | ENG-352 |
| `src/renderer/src/app-logo.test.tsx` | the logo for a reader | ENG-345 |
| `src/renderer/src/central-services-hidden.test.ts` | entries that are hidden while central services are off | ENG-351 |
| `src/renderer/src/central-services-mount.test.ts` | what the renderer asks the main process for on mount, while central services are off | ENG-351 |
| `src/renderer/src/central-services.test.ts` | centralServicesOff | ENG-351 |
| `src/renderer/src/e6-visor-toast.test.tsx` | what the screenshot run clicks on an update pop-up | `08db6eb3` |
| `src/renderer/src/features/connectors/connector-registry-hidden.test.ts` | the connector registry (Marketplace apps, Settings search rows, the suggestion card) | `b7dbb7c0` |
| `src/renderer/src/features/conversation/AgentRoutinesSettings.test.tsx` | the routine editor while central services are off | ENG-351 |
| `src/renderer/src/features/conversation/feedback-card-central.test.tsx` | a stored feedback-sent card | ENG-344 |
| `src/renderer/src/features/conversation/hosted-site-link.test.tsx` | a stored hosted-site publish event | ENG-352 |
| `src/renderer/src/features/conversation/marketplace-suggestion-known.test.tsx` | an old Marketplace suggestion in a conversation | `b7dbb7c0` |
| `src/renderer/src/features/conversation/ui-block-card-hidden.test.tsx` | an old card prompt in a conversation | `62e5fcfa` |
| `src/renderer/src/features/marketplace/local-icon.test.ts` | which icon addresses the Marketplace may load | ENG-352 |
| `src/renderer/src/features/marketplace/plugin-icon.test.tsx` | the Marketplace icon of an app | ENG-352 |
| `src/renderer/src/features/marketplace/skill-preview.test.tsx` | the skill preview of an installed skill | ENG-352 |
| `src/renderer/src/features/onboarding/FirstRunFlow.test.tsx` | the first-run screens, as the release gate clicks them | ENG-351 |
| `src/renderer/src/features/onboarding/LocalOnboardingGate.test.tsx` | the onboarding of a fresh local profile | ENG-351 |
| `src/renderer/src/features/onboarding/LocalProfileStep.test.tsx` | the local profile step of onboarding | ENG-351 |
| `src/renderer/src/features/onboarding/brand-anchors.test.tsx` | the brand anchors on the real onboarding components | ENG-344 |
| `src/renderer/src/features/servers/agent-import-hermes.test.tsx` | the Hermes import guide | ENG-352 |
| `src/renderer/src/features/servers/hidden-capabilities.test.ts` | the capabilities that a hidden feature takes away, in the renderer | `6ea60059` |
| `src/renderer/src/features/servers/local-server-menu.test.tsx` | localServerMenu | ENG-351 |
| `src/renderer/src/features/servers/server-settings-hidden.test.tsx` | the Server Settings sections with a hosted-sites capability | `2f64c02f` |
| `src/renderer/src/features/servers/server-settings-sections.test.ts` | the server settings sections hidden while central services are off | ENG-351 |
| `src/renderer/src/features/servers/servers-context.test.tsx` | the hosted-server list while the app has not said whether central services are off | ENG-351 |
| `src/renderer/src/features/settings/SettingsLocalProfileTab.test.tsx` | the local profile in Settings | ENG-351 |
| `src/renderer/src/features/settings/SettingsUpdatesTab.test.tsx` | the update entry of Settings while updates are switched off | ENG-349 |
| `src/renderer/src/features/settings/marketplace-central-off.test.tsx` | marketplaceTabs | ENG-351 |
| `src/renderer/src/features/settings/settings-tabs.test.ts` | settings tabs while central services are off | ENG-351 |
| `src/renderer/src/features/updates/host-restart-toast.dom.test.ts` | the notice that a server waits to restart | ENG-372 |
| `src/renderer/src/features/vault/vault-cards-hidden.test.tsx` | the Vault panel while payment cards are hidden | `15e7b23b` |
| `src/renderer/src/features/web-client/web-analytics.dom.test.ts` | a returning hosted-web user with an old, unsent consent choice | ENG-352 |
| `src/renderer/src/features/web-client/web-app-info.test.ts` | the web client's app info | ENG-344 |
| `src/renderer/src/features/web-client/web-vault-hidden.test.ts` | the web client's Vault of a host that still has cards | `15e7b23b` |
| `src/renderer/src/features/web-client/web-workflows-hidden.test.ts` | the web workflow host's chat lists | `b7dbb7c0` |
| `src/renderer/src/features/window/RailHelpMenu.test.tsx` | the Help menu | ENG-352 |
| `src/renderer/src/features/window/SettingsPageFrame.test.tsx` | the server link in the footer of Settings | ENG-351 |
| `src/renderer/src/features/workflows/WorkflowImageNode.credit.test.tsx` | a stored credit step on the canvas | `ad321d91` |
| `src/renderer/src/features/workflows/WorkflowTriggerNode.webhook.test.tsx` | a saved webhook trigger on the canvas | ENG-351 |
| `src/renderer/src/features/workflows/workflow-features.test.ts` | triggersWithoutWebhook | ENG-351 |
| `src/renderer/src/features/workflows/workflow-media-catalog.test.ts` | which models of a host's media catalog are offered | `3051c4bc` |
| `src/renderer/src/features/workflows/workflows-controller.test.tsx` | the workflow canvas when a save is refused | ENG-351 |
| `src/renderer/src/features/workflows/workflows-port-hidden.test.ts` | the workflow host's chat lists | `b7dbb7c0` |
| `src/renderer/src/loop-pieces.test.tsx` | the loader | ENG-345 |
| `src/renderer/src/no-referral-capture.test.ts` | sign-in in the app and in the web client | `34a8967c` |
| `src/renderer/src/server-tile.test.ts` | the tile's ink | ENG-345 |
| `src/renderer/src/visor-app.test.tsx` | the first agent's faces | ENG-345 |
| `src/renderer/src/visor-avatar.test.ts` | the resolved avatar | ENG-345 |
| `src/renderer/src/visor-crew.test.ts` | the splash's crew | ENG-345 |
| `src/renderer/src/visor-svg.dom.test.ts` | a label from a name | ENG-345 |

### Apps (1)

| File | What it starts with | Added by |
| --- | --- | --- |
| `apps/mobile/src/features/live-activity/live-activity-widget-avatar.test.ts` | the widget's pictures | `9c5b5de8` |
