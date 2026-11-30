# Hidden features for developer work (T14, ENG-347, HIDE-1)

Status: 14a inventory and design proposal. No product code changed. Branch `eng-347-t14-hide-non-dev-features`, from `e6-next` `72a76f7a`. Provisional hide list (Manager's default under the Phase 1 authorization; the maintainer may change it, so everything below must stay reversible):

1. CRM.
2. The WhatsApp, Telegram, Slack and Discord bridges.
3. Hosted sites (publishing to and managing sites on `openbot.site`, and the site tools), hidden by its own rule and not only through T7's `CENTRAL_SERVICES_AVAILABLE`.
4. The agent's built-in image-generation tool and its Settings entry.
5. Payment cards in the Vault (logins and contacts stay).

Decided by the maintainer: Computer Use and the workflow Image and Video steps stay visible and unchanged. T9's `paid-model-list` and `paid-step-menu` (10 nodes) steps stay as they are. Core features that must not change: channels, routines, agent messaging, memory, skills, the embedded browser.

How this document was made: five read-only inventories (one per feature) by `git grep` and file reads at `72a76f7a`. A script checked that all 582 `path:line` references point to an existing file and a line inside it (6 over-long ranges were trimmed); I read every section and spot-checked about 25 lines against the source. Anything an inventory could not run is marked "unverified". Sections 1 to 5 below are the inventories; sections A to E are the cross-cutting answer and the 14b design.

## A. Answers and findings that change the brief

**A1. Does the T9 `paid-settings` step reach the Server Settings modal? No.** `paid-settings` presses the 11 tabs of the app Settings window (`SETTINGS_TABS_CENTRAL_OFF`, `scripts/e6-paid-surfaces.ts`). The Server Settings modal opens from the footer button of that window ("Settings for this computer's server") or from the server menu; no T9 step presses either (the `server-menu` step only lists the menu entries). So QA's Sites sighting is outside T9's checks. By code, Sites is shown only when the modal gets a `hostedSites` prop and `sectionSupported("sites")` is true; on desktop `WorkspaceOverlays.tsx:699` passes `centralServicesUnavailable` and `ServerSettingsModal.tsx:406-407` then removes `sites` (it is in `CENTRAL_ONLY_SECTIONS`, `:281`). The web client does not pass the flag (`WebWorkspace.tsx:3231`), so Sites shows there whenever the host advertises `hosted-sites-v1`. I opened the modal once in the existing dev profile and its section list was empty, so I could not reproduce QA's sighting there; the modal needs a run-owned fresh profile to be judged. 14b starts with a read-only step that lists the modal's section ids and fails on any outside an exact set: that is the red step for Sites.

**A2. Image generation has no Settings entry and no OpenBot tool.** OpenBot registers no image-generation tool and has no Settings row, model picker, key, Marketplace entry, search item, deep link or onboarding for it. The tool is provider-native: Codex `image_gen` (flag `features.image_generation`) and Grok `image_gen` / `image_edit` (+ `image_to_video`, `reference_to_video`). OpenBot is not in the call path: it sees only the resulting item (`turn-lifecycle.ts:3159`). So "hidden tool refused when called by name" cannot be done in OpenBot's router; hiding means switching the tool off in the provider's own config for normal agent threads (`thread-lifecycle.ts:843-859` for Codex; the normal-mode argv at `grok-client.ts:63-64` for Grok), without touching the "media" side-client that workflow Image and Video steps use. The Grok switch (`--deny image_gen`) is unverified against the Grok CLI. See section 4.

**A3. Hosted sites are hidden today only by the T7 flag.** The four site tools, the Sites tab, the prompt line and the "open site" button disappear only because `CENTRAL_SERVICES_AVAILABLE` is false. There is no site-specific rule. Still active today: the managed skill `openbot-site-hosting` (written into every agent workspace at launch and on agent create, listed in the skills lists and the composer picker), the IPC group `hostedSites` and the Team API routes `hosted-sites-v1` (they fail locally), and the web-client Sites tab.

**A4. No OpenBot gate exists for the other four.** CRM: `enabled` is off by default and gates the UI, the agent calls and the Stripe poll, but not the IPC group or the Team API routes; the four `crm_*` tools are listed and found by `tool_search` today. Bridges: no gate; connectors report `available: () => true`; the `messaging_*` tools are registered. Vault cards: no gate; a direct `openbot_browser` call by name is never checked against the catalog (`openbot-tool-router.ts:856`). The only existing gate is `central-tools.ts` (the `openbot` namespace, three call sites: `:732`, `:759`, `:1832`).

**A5. Hiding in the UI alone is not enough for cards.** All kinds share one `items` list (the "All" tab shows cards), and the admin Team API `reveal` returns raw card numbers and security codes (`route-vault.ts:115-116`). The filter belongs in `VaultService`.

**A6. Decisions I need from you (my recommendation first):**

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | Link wallet (`request_link_payment`, the Link row in the Vault Cards tab, `link-account-service`) is a second card source that reuses `fill_card`. In or out of "payment cards"? | In. Hide it with the cards. |
| D2 | The managed skill `openbot-site-hosting` is app-owned and copied into each agent workspace. When sites are hidden, also remove those app-owned copies (they regenerate when the entry is flipped back)? Otherwise provider CLIs still read the skill from `.agents/skills`. | Decided (Manager, replacing the first answer): no removal at all; see F5 in the Amendments. |
| D3 | Image generation: confirm the scope is Codex `image_gen` and Grok `image_gen` / `image_edit`. The Grok video tools (`image_to_video`, `reference_to_video`) stay (the maintainer kept video). | Decided: image only; video stays unless it cannot be switched separately (then report, do not guess). |
| D4 | Stored workflows with a Discord, Telegram or Slack trigger or output, and the "Integrations" sidebar section with the per-connection orchestrator agents: leave rendering as stored (hidden feature does not run, nothing is deleted)? | Yes. |
| D5 | The web client (`WebWorkspace.tsx`, same components) follows the same table; `apps/mobile` stays out of scope (out of release 1 per `no-central-api.md`). | Yes. |
| D6 | IPC groups and Team API routes: refuse at the handler ("not available in this build") and do not advertise the capability; do not remove them from `packages/contracts`. | Yes (no contract pruning). |
| D7 | Third-party Marketplace apps that happen to match (fal, Runway, Omneky for images; HubSpot, Pipedrive for CRM; 2Chat, Composio for WhatsApp) are other apps, not these features. Leave them. | Leave. |
| D8 | "What's new" release notes name CRM and the bridges: history, leave. | Leave. |

## B. Existing mechanisms the design builds on

- Compile-time policy constants: `CENTRAL_SERVICES_AVAILABLE` (`src/main/central-services-policy.ts:1`), `UPDATES_AVAILABLE`, `ANALYTICS_AVAILABLE` (`packages/telemetry/src/policy.ts:6`). The renderer gets `centralServicesUnavailable` through app info (unknown means off, `src/renderer/src/central-services.ts:14-16`).
- Tool hiding for the `openbot` namespace: `src/backend/central-tools.ts` (`CENTRAL_ONLY_TOOL_NAMES` `:9`, `withoutCentralTools` `:21`, `centralToolRefusal` `:28`), applied at `openbot-tools.ts:876-877`, `openbot-tool-router.ts:732`, `:759`, `:1832`. Pinned by `central-tools.test.ts`. Nothing equivalent exists for the `openbot_browser` namespace.
- Tool catalog: `BUILTIN_TOOL_CATALOG` is built at import from `OPENBOT_DYNAMIC_TOOLS` and `BROWSER_DYNAMIC_TOOLS` (`tool-catalog.ts:14-22`), then exposed per provider (`visibleToolDefinitions`, `visibleDynamicTools`, `catalogNames()` in the `tool_search` description).
- Server Settings sections: `NAV_SECTIONS`, `SECTION_ROWS`, `CENTRAL_ONLY_SECTIONS`, `sectionSupported` (`ServerSettingsModal.tsx:223-281,406-462`). Rail pages: `PageRail.tsx:402-413,624-633`, `WorkspacePageRail.tsx:69-76`. Marketplace connectors: `connector-registry.ts:35-90`, `marketplace-controller.ts:861-872`, `SettingsPage.tsx:142-147`.
- Capability advertisement: a Team API capability is advertised only when its option is passed (`team-api-server.ts` `options.crm`, `options.hostedSites`, `options.connectors`), the single chokepoint per feature.
- T9 guards that will notice edits: `scripts/e6-paid-term-manifest.json` (a new file that matches the paid terms, or a removed or renamed listed file, fails), `src/main/paid-features-removed.test.ts`, `SETTINGS_TABS_CENTRAL_OFF`, `docs/e6/no-paid-features.md` counts.

## C. Proposed design (14b and later)

I agree with your expectations and propose these refinements.

1. **One table, passed in, not read globally.** `packages/contracts/src/hidden-features.ts`:
   `HIDDEN_FEATURE_IDS = ["crm", "chat-bridges", "hosted-sites", "image-generation", "vault-cards"]`, `type HiddenFeatures = Readonly<Record<HiddenFeatureId, boolean>>`, `HIDDEN_FEATURES: HiddenFeatures` (all `true` today), and `isHidden(id, table = HIDDEN_FEATURES)`. Compile-time like T6 to T8 (no setting, no user toggle). Every consumer takes the table as an optional argument or reads a provider that defaults to the constant, so a test flips one entry without touching globals. Imported by main, backend, renderer and `packages/ui` alike (the renderer needs no new IPC). Image generation and the other four share the table; each entry is also described in one `HIDDEN_FEATURE_SURFACES` map (feature to tool names, Server Settings sections, rail pages, Marketplace ids, capabilities, deep-link kinds, managed skills) so the tests can compute their expected sets from that one source instead of retyping them.
2. **Tools: one gate for both namespaces.** Generalise `central-tools.ts` into a `hiddenToolRefusal(namespace, tool, table)` that covers `openbot` and `openbot_browser`, applied at the same three call sites plus the direct `openbot_browser` branch (`openbot-tool-router.ts:856`). The catalog is built by a function of the table (today a module constant), so `tool_search`, `tool_describe`, `catalogNames()` and the Pi MCP server all drop hidden tools. A hidden tool is refused by name even when called directly, and the refusal text says "not available in this build". `CENTRAL_ONLY_TOOL_NAMES` stays untouched (T7 is not loosened); site tools stay in it too, plus the new rule.
3. **Background work does not start.** `application-services.ts` skips building the feature's service when hidden: no `createCrm` (no Stripe poller, no `crm-stripe-key.json` load, no preference load), no `createMessagingServices` start (no WhatsApp runtime, no listeners, no history prune loop, no signal-ingress platform holders), no site coordinator wiring beyond what agent-service needs, no managed-skill sync of the site skill, no Link account load. Stored files and tables are neither read nor written. Handlers for hidden IPC groups answer "not available" before touching a store.
4. **Stored data stays.** No migration, no table drop, no schema or contract pruning, no i18n key or CSS removal (the 9b lesson). The vault store keeps its required `cards` array; `VaultService` filters cards on the host (`summary()`, `listForAgent`, `hasCards`, `cardSecret`, `reveal`, `#put` card, `decodeItem` card, `agentSaveInput`) so the UI, the agent tools, the Team API and `reveal` all see no cards, and flipping the entry brings them back unchanged. If `i18n:check` or `check:ui` flags something that became unused, I stop and tell you instead of pruning.
5. **UI: filter at the registries, not per component.** Rail pages (`PAGE_RAIL_PINNABLE_PAGES`), Server Settings sections (`NAV_SECTIONS` and its search rows, `sectionSupported`, the Experimental tab that holds only the CRM switch), Marketplace connector ids and the Settings search rows (`CONNECTOR_IDS`, `marketplace-controller.ts:861-872`, `SettingsPage.tsx:142-147`), the workflow trigger and output pickers (platform entries), the agent-suggestion card, deep links (`e6code2://plugins/<slug>` for the four bridges, `slack-workspace`, `discord-guild` are ignored), the vault card sections and the Link row, and the web-client equivalents. Components receive the filtered list, so no "if hidden" in dozens of places.
6. **Guidance follows the table.** The core browser guidance (`tool-guidance.ts:51-52`, `:68`), `vaultInstruction()` (`developer-instructions.ts:171-189`), the site line (`:480`), the two image-tool sentences (`:398`, `:479`) and per-tool guidance are built from the table. Bundled skills: only the managed site skill (D2). The marketplace skill `prototype-build` that mentions the site tools comes from the central catalog, not from this app (unverified how the app sees it); noted, not changed.
7. **Image generation is configuration, so its proof is configuration.** Codex: add `features.image_generation = false` to the normal-thread config (`thread-lifecycle.ts:843-859`); the media side-thread keeps its own `features` (`profile-generation.ts:229`). Grok: `--deny image_gen --deny image_edit` (the video pair stays, D3) in the normal-mode argv only (`grok-client.ts:63-64`), never in `extraEnv` or the shared config (they feed the media client). Before relying on `--deny`, 14f verifies it against the installed Grok CLI; if it cannot be verified, that provider is reported as "not hidden, no switch found" rather than guessed.
8. **Proof rules (from T9).** Expected sets come from `HIDDEN_FEATURE_SURFACES` (one source), never a count; every capture must be non-empty and readable; UI checks use real pointer input; any step that writes runs only on a run-owned profile with cleanup in `finally`; each new check is shown red first (a fixture or a deliberate mutation); existing exact checks (Settings tab ids, T9 manifest) are updated only when they legitimately change, never loosened. Reversibility: for each feature, a test flips its entry and sees the entry points and the tool come back (renderer through the provider, backend through the table argument, catalog through `vi.resetModules` with a different table).
9. **Tool catalog dump from the real router.** The runtime proof extends `scripts/agent-mcp-tools-e2e.ts`: it boots the real tool router and MCP bridge, dumps what an agent sees through `tool_search` / `tool_describe` / the tool list, requires that none of the hidden tools appears, then calls each hidden tool by name (direct and through `tool_call`, both namespaces) and requires the refusal. For image generation (not an OpenBot tool) the proof is the thread config and Grok argv under test, and an optional live Codex or Grok turn only if the maintainer wants it (non-deterministic, needs a signed-in provider).

## D. Proposed stages

| Stage | Content | Red first | Done when |
| --- | --- | --- | --- |
| 14b | Foundation and hosted sites (done in 14b; see Amendments). `hidden-features.ts` table and surfaces map; `hiddenToolRefusal` for both namespaces; tool catalog as a function of the table; renderer provider; flip-test harness. Sites: Server Settings `sites` section and the web-client tab (own rule), four tools, IPC and Team API route refusal and no `hosted-sites-v1` advertisement, prompt line, managed skill sync and (D2) removal of owned copies. The read-only e2e step for the exact set of Server Settings section ids moved to 14g (no run before 14g, and the expected set needs one to settle). | The rendered modal lists Sites while the entry is off and not when it is on; the catalog and the MCP bridge list the four site tools only when the entry is flipped. | Tests, reviewer, no gate yet. |
| 14c | CRM. Rail and More menu, page switcher, Experimental tab, web client, four `crm_*` tools and refusal, IPC `crm` group and Team API routes refuse, no `crm-v1` advertisement, no `createCrm` at launch (no poller, no Stripe key load). | Rail/More menu exact set contains `crm` when flipped; tool dump contains `crm_*`. | Tests, reviewer. |
| 14d | Vault cards (and Link, D1). `VaultService` host-side filter, Vault panel card sections and the "All" tab, vault request card, the card branches of `save_vault_item` / `request_vault_item` / `list_vault_items`, `fill_card` and `request_link_payment` hidden and refused, Team API `reveal`, guidance text. | A seeded card (run-owned profile) shows in the Vault list, in `list_vault_items` and in Team API `reveal` before the change; none after; flip brings it back unchanged. | Tests, reviewer. |
| 14e | Chat bridges. Marketplace connector ids, Settings search rows, suggestion card, `suggest_marketplace_app` ids, deep links, workflow pickers, `messaging_*` tools and refusal, IPC `messaging` group, Team API connector routes (`connectors: { github, messaging: undefined }`), no messaging start at launch (no WhatsApp runtime, prune loop or ingress holders). Largest stage. | Marketplace Apps exact set lists the four apps before; none after. | Tests, reviewer. |
| 14f | Image generation. Codex and Grok switches in normal threads only; the two prompt sentences; verify the Grok switch against the CLI. | Config-builder test shows no `features.image_generation` flag and no `--deny`; the media client still gets its flags. | Tests, reviewer; provider verification reported. |
| 14g | Integration proof. Extended `agent-mcp-tools-e2e` dump and by-name refusals for all hidden tools; e2e steps for Server Settings section ids, rail/More menu set, Marketplace Apps set, Vault with no card sections; T9 manifest and doc counts updated if files changed; one default-scenario e2e run and one release gate, each only on your go at 6 GB free or more. | Every step shown red by a flipped entry. | QA pass, then gate. |

Cost and risk, honestly: 14e is the largest (bridge code reaches the agent core through `MessagingThreads`, which stays built but inert) and 14d touches the most security-sensitive store. New files must avoid the T9 paid terms (`stripe`, `billing`, `credits`, `pricing`, `referral`, `hosted server`, `paywall`, `upgrade`) or be added to the manifest with a reason; the card work touches `billingContactId` in files the manifest already lists, which is allowed (edit, not add or remove).

## E. Things not verified in 14a

- Whether the Grok CLI accepts `--deny image_gen` (14f).
- Whether any non-Codex, non-Grok provider CLI ships its own image tool (OpenBot has no handling for one).
- Whether the central Marketplace catalog skill `prototype-build` reaches the app (it is not in the app bundle).
- The mobile app files and the web client's real use (listed, not line-verified or served).
- Live behaviour of WhatsApp end to end (no central dependency in the wiring, never run in this build).

## Amendments (made in the 14b commit)

**Decisions on A6 (Manager, after 14a).** D1: Link goes with the cards. D2: first "yes, remove only marked copies", replaced by the Manager after Reviewer's second round: no removal or move at all (see F5). D3: hide only `image_gen` and `image_edit`; the Grok video tools stay unless they cannot be switched separately (then report, do not guess). D4 to D8 as recommended. Also: T7's rules stay exactly as they are (`CENTRAL_ONLY_TOOL_NAMES`, `CENTRAL_ONLY_SECTIONS`); HIDE-1 adds its own rule on top. Computer Use and the workflow Image and Video steps stay visible and unchanged.

**Reviewer's design read, by stage.**

| Id | Amendment | Stage | In 14b |
| --- | --- | --- | --- |
| F1 | The table is fixed at startup; one policy object is passed through the composed factories (`application-services.ts`, `index.ts`); no module re-reads it. | 14b | `index.ts` takes `HIDDEN_FEATURES` once and hands it to `createApplicationServices` and `hostedSiteIpcHandlers`; the services read that object (`ManagedSkillService`, the Team API options). The tool catalogs and the tool router are module-level and are built once at import from the same constant (they cannot be handed an object without rewriting every importer); tests flip them with a module reset or the table argument. |
| F2 | Apply the policy when the catalog is built and on the final provider and MCP namespace lists (`withCatalogTools` keeps fallback tools). | 14b | Done: `withoutHiddenNamespaceTools` is applied to `visibleToolDefinitions`, `visibleDynamicTools`, `withCatalogTools`, `withChannelTools` and to the sessions of the local MCP bridge. |
| F3 | The local MCP bridge rejects unknown names before the router: test `tools/list` and a stale `tools/call` separately. | 14b | Done with a real bridge and an MCP client (`src/backend/local-mcp-bridge-hidden.test.ts`). |
| F4 | Tests keep their own per-feature expected sets, written independently of `HIDDEN_FEATURE_SURFACES`. | all | The 14b tests spell out the four site tools, the `sites` section, the IPC group, the capability and the skill slug as literals and compare the map with them. |
| F5 | Keep the app-owned managed skill bytes outside provider discovery and restore them on flip-back; test a user-edited, an unowned and a symlinked copy. | 14b | Replaced by the Manager's decision on D2 (after two Reviewer rounds): the managed-skill service never moves or deletes anything in a workspace for HIDE-1. While `hosted-sites` is hidden, the sync does not write `openbot-site-hosting`, the managed skill lists and the composer picker (`listManagedSkillsForChat`) do not list it, and a copy that is already in a workspace is left exactly as it is and is not probed: while hidden the service makes no file-system call at all (no `lstat`, `stat`, `readdir`, `readFile`, `open` or `realpath`, not even through a symlinked `.agents` or `skills`), so nothing is read, logged, moved or removed. When the entry is flipped, the normal sync writes the skill again with the bundled bytes. Why no removal: release 1 starts fresh (DATA-1) with sites hidden from the first build, so no released workspace will ever get a copy, only dev and test workspaces have one (ENG-367 covers those leftovers); safe removal needs anchored no-follow directory operations that Node does not have (an entry swapped for a symlink between a check and the next call is followed by `readdir`, `lstat`, `unlink`, `mkdir` and `rename`); T2's threat model puts mid-operation swaps by a same-account process out of scope; and T17 (ENG-362) covers symlink hardening. A copy that stays is still read by a provider that scans `.agents/skills`: a limit, not changed. |
| B1 | Split chat-bridge startup from the shared Signal ingress (GitHub and webhook relays keep T7's rules); guard the resume listeners and the Link subscription (`application-services.ts:2495,2523,2688,2732`, `index.ts:1658,1709,1846`). | 14e | Not in 14b. |
| B2 | Gate the stored bridge paths: routine destinations that list saved enabled connections without a transport; workflow retries and startup recovery (`messaging-threads.ts:514`, `workflows.ts:1117`, `agent-service.ts:1414,5165`). Cover dormant stored rows; show local routines and channels unchanged. | 14e | Not in 14b. |
| V1 | `VaultService` is the boundary; also cover delete by known id, agent delete, fill approval and reset semantics. | 14d | Not in 14b. |
| V2 | Filter the desktop and web remote lists (`vault-handlers.ts:79,83`, `web-vault.ts:29`); stop card changes and `reveal` before any request goes to an older peer. | 14d | Not in 14b. |
| V3 | Refuse a card at the argument level (`request_vault_item kind=card`, `save_vault_item kind=card`, `fill_card`) before any approval UI. | 14d | Not in 14b. |
| V4 | Keep secret scrubbing for logins and cards. | 14d | Not in 14b. |
| I1 | Prove each provider's switch with local read-only CLI checks: Codex on start and resume (`thread-lifecycle.ts:843,1307,1328`), Grok with an image-only deny that keeps the video tools, the media side-client unchanged; if a switch cannot be verified, report "not hidden, no verified switch". Also check the Codex switch against the installed Codex CLI. | 14f | Not in 14b. |
| I2 | Align D3 and C7 with the decision to keep video. | doc | Done above. |

Reviewer found no vault file export, browser-native Vault autofill or generic Team API tool dispatch. Feature routes and the workflow and routine paths bypass the tool router, so each stage gates them at their own handlers.

**What 14b changed (and did not).**
- `packages/contracts/src/hidden-features.ts`: the table, the surfaces map, `isHidden`, `hiddenValues`. An entry is `true` only in the stage that hides that feature; today only `hosted-sites` is `true`, the other four have their surfaces empty and are `false` until 14c to 14f.
- `src/backend/hidden-tools.ts`: `withoutHiddenTools`, `hiddenToolRefusal` and `withoutHiddenNamespaceTools` for both namespaces. The router refuses a hidden tool by name at its three existing call sites and also at the direct `openbot_browser` branch and through `tool_call`; `central-tools.ts` is untouched and still runs first.
- Hosted sites: the four tools are out of the catalog, the provider lists and the MCP bridge and are refused by name (with central services available, so T7's flag is not what hides them); the Sites section is not in the Server Settings modal (nav, search rows, panel, initial section; the web client uses the same default); the `hostedSites` IPC group refuses every channel before touching a service, a dialog or a remote server; the Team API gets no `hostedSites` option, so the route answers "unsupported" and `hosted-sites-v1` is not advertised; the agent prompt line about site tools and the "open site" button are off; the site skill is no longer written into agent workspaces and is not listed (F5); a copy that is already there is left as it is, and the normal sync writes it again when the entry is flipped.
- Not changed: stored data (events, receipts), contracts, i18n, CSS, the web client's own code, `CENTRAL_ONLY_TOOL_NAMES`, `CENTRAL_ONLY_SECTIONS`.
- The hosted-site coordinator still starts and reconciles the historical running site events on this computer (`hosted-site-coordinator.ts:107,386,492`: it marks them interrupted and records terminal markers in the local database). That is local work on stored data, not a service; `src/backend/agent/hosted-site-coordinator-restore.test.ts` shows it makes no network call and never calls the site service.
- Existing exact checks updated because their subject legitimately changed, not loosened: the developer-instructions test now says the site line is present only when sites are not hidden (and still requires the feedback and webhook tools); `hostedSiteOpener` has a table argument and its test covers both values.

**What 14c changed (CRM).** The T9 paid-term manifest gained the two new files that mention the CRM's Stripe key file (`crm-startup.ts` and its test, group `crm-stripe`); no file was removed or renamed.
- `hidden-features.ts`: `crm` is `true`; its surfaces are the four `crm_*` tools, the `experimental` Server Settings section (it holds only the CRM switch), the `crm` rail page, the `crm` IPC group and the `crm-v1` capability. `isHiddenCapability` and `withoutHiddenCapabilities` are new.
- Tools: the four `crm_*` tools are out of the catalog, the provider lists and the MCP bridge sessions and are refused by name (same gate as 14b); `central-tools.test.ts` no longer lists them as offered tools.
- Renderer: `serverSupportsCapability` and `serverCanAdminister` say no for a hidden capability on every server, the local one included (`serverCanAdminister` returned true for a local server whatever the capability was), so the rail item, the More menu, the page switcher, the `crm:settings` read at load and the CRM auto-close all follow without a CRM-specific line; the Server Settings modal drops the Experimental section (surface rule and capability) and passes its own table to the check; the web client reads its host's capabilities through `withoutHiddenCapabilities` (`web-runtime.ts`, `web-host-connections.ts`).
- Main: `crmIpcHandlers` refuses all ten channels, local or remote, before touching a store or a server (new text `error.app.featureHidden`, translated into the 14 other locales; an addition, nothing pruned); `startCrm` (new `src/main/crm-startup.ts`) does not open, read or start anything while the CRM is hidden: no preference file, no `crm-stripe-key.json`, no Stripe sync fiber (the preference load moved from the early start-up batch to this call; it was only used by the CRM); `ApplicationServices.crm` is `null` then, so the host gets no `crm` option, the Team API does not advertise `crm-v1`, and its routes answer "unsupported".
- Not changed: the CRM tables and their migration, `openbot-crm-v1.json`, `crm-stripe-key.json`, the contracts, the translations of the CRM screens, the CSS, release notes. The existing 14b tests that spelled out the central list were updated only where the CRM tools left the offered set.

**What 14d changed (Vault cards and Link).** The T9 paid-term manifest gained seven files that name a card's billing contact (group `vault-billing-contact`: `hidden-tools.ts` and six tests); no file was removed or renamed.
- `hidden-features.ts`: `vault-cards` is `true`; its surfaces are the browser tools `fill_card` and `request_link_payment` and the `linkAccount` IPC group. Logins, contacts, API keys, the Vault tab and the vault capabilities stay.
- Host (`VaultService`, option `hiddenFeatures`): while hidden, a card is not in the summary, the agent lists, `hasCards`, `cardSecret`, `cardFillApproved`, `reveal`, `#put`, `decodeItem`, the agent save and delete paths, delete by a known id, or the fill approval; a card is refused with `error.app.featureHidden` wherever it is written. The stored file is never rewritten for a card: `reset` of a readable Vault clears the visible items and keeps `cards` as they are, and `reset` of an unreadable file never deletes it: `VaultStore.clearKeepingUnreadable` copies it next to itself under `<file>.unreadable-<time>-<random>` (created exclusively, nothing overwritten, at most five names tried; no copy means no reset) and only then removes the original, deleting a contact does not unlink a hidden card's billing contact. The vault file schema still requires a `cards` array, so it cannot be dropped.
- Argument level (`hiddenArgumentRefusal`, in the router next to the name refusal, before any approval UI, directly or through `tool_call`): `save_vault_item` and `request_vault_item` with `kind: "card"`. `fill_card` and `request_link_payment` are refused by name and are out of the catalog; the advertised schema of the two vault tools has no `card` kind and none of the card fields (`visibleSchema`); the tool descriptions, `vaultInstruction()` and the browser guidance (core line, vault paragraph, `fill_fields`, `submit_secret`, `request_takeover`) carry no card or Link wording.
- Link: `startLinkAccount` does not create the service while hidden (no file read or decrypt, no token refresh, no request to Link); `ApplicationServices.linkAccount` is `null`, the agent gets no `linkWallet`, and the `linkAccount` IPC group refuses its four channels. The stored Link file stays as it is.
- Remote Vaults (`vaultCardGuard` in `@openbot/contracts/hidden-vault`; desktop `vault-handlers.ts`, web client `web-vault.ts`): while cards are hidden a remote Vault is read-only. Lists come back without cards; every remote write (save, delete, reset, CSV import) and every reveal or copy is refused with `featureHidden` before any request is sent (an older peer may still hold cards, and a delete of a linked contact or a reset on it would change them). There are no remote servers in release 1, so nothing is lost.
- Old card prompts: `UiBlockPrompt` shows the neutral line `error.app.featureHidden` instead of a card prompt (answered or not) while cards are hidden, so the saved brand, last four digits and expiry are not shown; the stored history is not rewritten.
- Search: `searchConversationMessages` leaves out a stored Vault card prompt (`uiBlock.vault.kind = card`) before matching and paging while cards are hidden, so it gives no hit, count or snippet (the composer thread picker reads the same search); the stored message is unchanged.
- Known limit (accepted, for when remote access returns): the dock and notice previews of live fallback questions that an older remote peer sends carry no card marker, so they are not hidden. Release 1 has no remote peers (T7).
- Before release (14g): `vault.resetDescription` still says that the Vault file is deleted; reword it in all 15 locales (an unreadable file is now kept).
- UI: `VaultPanel` takes `cards`; without cards it has no Cards tab, no new Card choice, no card in "All" and no Link row. `ServerVaultPanel` passes the table and neither reads nor subscribes to the Link account, and `WorkspaceOverlays` creates no Link store, so no `linkAccount` IPC call is made.
- Not changed: stored vault bytes, the Link file, the contracts of the vault and Link, the translations of the card and Link screens, the CSS, the `UiVaultRequest` kinds, release notes.

**What 14e changed, host side (chat bridges: Slack, Discord, Telegram, WhatsApp).** The renderer half is a second commit.
- `hidden-features.ts`: `chat-bridges` is `true`; its surfaces are the five `messaging_*` tools, the four Marketplace app ids, the two install link kinds (`slack-workspace`, `discord-guild`), the `messaging` IPC group, the four bridge capabilities (`discord-access-v1`, `whatsapp-connector-v1`, `whatsapp-working-message-v1`, `whatsapp-status-reactions-v1`) and two new kinds, `workflowTriggers` (discord, telegram, slack) and `workflowOutputs` (discord, telegram, slack, channel). `connectors-v1` and `routine-results-v1` stay: GitHub shares the first and local routines the second.
- Startup (B1): `createMessagingServices` is split. The Signal ingress is built by `createSignalIngress`, always, because the GitHub and webhook relays share it and keep T7's rules. The bridges start only through `startChatBridges`: while hidden there is no token file read, no WhatsApp runtime or directory, no history prune loop, no ingress holder, no development Slack callback, and `ApplicationServices.messaging` is `null` (resume listeners use `?.`; `hasLiveConnection` is false; the Link subscription was guarded in 14d).
- Stored paths (B2): `MessagingStore` takes `hidden`: every read answers as if there were no rows (connections, links, roles, senders, pings, execution threads) and every write that adds or changes a row is refused; removing an agent still deletes its rows. `MessagingThreads` and `AgentService` pass it on (`chatBridgesHidden`). `RoutineResults` takes `hidden`: no place is offered, no destination or delivery is shown, nothing is swept, recovered or resent, and the store is not touched, so stored destinations and deliveries stay as they are and local routines are unchanged. Workflows: `chatBridgeWriteRefusal` (next to the webhook and credit-step rules, used by the canvas, the agent tool and the Team API) refuses a new or changed Discord, Telegram, Slack or place node; a stored one is kept as it is, and a stored output step fails at once because the connection does not exist while hidden.
- Tools and guidance: the five tools are out of every list and refused by name (14b gate); `suggest_marketplace_app` no longer knows the four ids; the workflow guidance lists only the triggers and outputs that are still offered.
- IPC, Team API, links: the `messaging` group answers all 58 request channels with the refusal (`refusedGroup`); the Team API gets `connectors: { github, messaging: undefined }`, so only the GitHub routes are served (until ENG-392, below) and the four bridge capabilities are not advertised; the two install links and the plugin links for the four apps are ignored in the main process, without a dialog.
- Renderer (second 14e commit): `connectorAccess` answers `hidden` for the four chat apps (the one rule that the Marketplace Apps list, the Settings search rows, the suggestion card and the registry's reloads all read), so no controller of theirs is reached and `e6code2://plugins/<slug>` for them finds no app; an old suggestion for one of them is left out of the chat (`marketplaceSuggestionKnown`); the workflow editor does not offer the three chat triggers and the four chat outputs (`withoutHiddenWorkflowChoices`), and the desktop and web workflow hosts ask for no place, Discord server, Telegram chat or Slack workspace. The `messaging` and bridge capabilities are hidden for every server by the 14c rule. The mobile app is not changed.
- Not changed: the messaging tables and their migrations, `openbot-messaging-credentials-v1.json`, `openbot-messaging-status-v1.json`, the `whatsapp/` directory, `messaging-downloads/`, the shared ingress queue key, the contracts, the translations and CSS of the bridge screens, the mobile app.

**What 14f changed (image generation, the agent's own tool).** `image-generation` is `true`; it has no tool, section or capability surface, because the tool belongs to the provider.
- Codex (verified): a normal agent thread gets `features.image_generation = false`, on start and on resume (both build their config through `codexConfigEffect`, which spreads `codexFeaturesConfig()`). Checked read-only against the installed `codex-cli 0.172.0`: `codex features list` shows `image_generation stable true`, and `codex -c features.image_generation=false features list` shows it `false`; no sign-in, no turn. The side thread of the workflow Image and Video steps keeps `features.image_generation = true` (`toollessConfig(..., "media")`, covered by a test), and Computer Use is untouched.
- Grok (not hidden, no verified switch): the installed machine has no Grok CLI (`grok` resolves only to a Superset wrapper that finds no real binary), so `--deny image_gen` and `--deny image_edit` for the normal-mode argv could not be checked, and nothing is guessed. The existing media-mode argv (`--deny <tool>` for the non-media tools) is unchanged, and the Grok video tools stay either way. To finish Grok: install the CLI, confirm that `--deny image_gen` and `--deny image_edit` are accepted and leave `image_to_video` and `reference_to_video` available, then add the pair to the normal-mode argv in `grok-client.ts` and extend the provider list in `developer-instructions.ts`.
- Prompt: for a provider whose switch is verified (Codex), the two image-tool sentences are dropped (`image_gen` in the exec note, and the "except an image from your image generation tool" exception). Grok keeps them, because its tool is still there.
- Other providers: none was checked for a built-in image tool; OpenBot has no handling for one.

**What 14g adds (integration proof, code and tests; no e2e run yet).**
- `scripts/e6-hidden-tool-dump.ts` (with a test that flips every entry): runs the real tool catalog, `tool_search`, `tool_describe`, the real local MCP bridge with an MCP client, and the real tool router, and requires that none of the site, `crm_*`, `messaging_*`, `fill_card` and `request_link_payment` tools is listed, found or described, that each one is refused by name (direct and through `tool_call`, both namespaces) before the router touches anything, and that a `card` kind to `save_vault_item` and `request_vault_item` is refused while the other kinds are not. The expected lists are the file's own literals. `scripts/agent-mcp-tools-e2e.ts` runs it as its last step.
- `scripts/e6-hidden-surfaces.ts` (with a test): exact lists for the Server Settings sections, the rail and More-menu pages, the connector apps of the Marketplace Apps list and the Vault panel's item types, with an empty or unreadable capture as a failure. `scripts/e6-no-upstream-e2e.ts` has four read-only steps for them (`hidden-server-settings`, opened with a real pointer from the server menu, `hidden-vault-tabs`, `hidden-rail`, `hidden-marketplace-apps`) in its required list. The expected lists come from reading the code and were confirmed by a real run: it showed that the local server's Server Settings has no Updates section (the overlay gives it only to a remote server, not a hidden feature), so Updates is not in the list; the other three lists needed no change.
- Real-store proofs: the vault backup removes a partial copy and keeps the original when a write fails after the exclusive open; the CRM database rows and both CRM files are unchanged across a hidden start; the Signal ingress starts for the GitHub and webhook relays with no chat-app route asked for while the bridges are hidden.
- QA round (final): the tool proof requires each expected refusal (namespace, tool, route, arguments) exactly once among the observed ones, built from the file's own literals, and names a missing, a duplicated and an unexpected record. While cards are hidden the Vault shows card-free copy, as new keys in all 15 locales (`vault.items.descriptionNoCards`, `vault.items.scopedDescriptionNoCards`, `vault.emptyNoCards`, `server.settings.vaultDescriptionNoCards`); the old keys stay in the catalog and show again when the entry is flipped. `hidden-vault-tabs` also reads two things only, the intro under "Saved items" and the static empty-state copy, each through its own `data-vault-copy` marker (`VAULT_COPY_SELECTORS`), never an item row and never the no-match row, which shows the user's own search, so a user's labels, usernames and notes are never read, and a diagnostic names the element and the word class, never the text. The Server Settings modal resolves the table once (its own, else the one its Vault options carry, else the build's) and gives that one value to its sections, the Vault line, the CRM switch and the Vault panel, so flipping one table flips them together.
- Not changed by 14g: `vault.resetDescription` is reworded in English and translated in every other locale: the five that already translated it, and the nine that used the English text got their own translation (no English fallback, not in `packages/i18n/untranslated.json`).

## The GitHub connector (ENG-392, entry `github-connector`)

Maintainer decision, 2026-11-30: the whole connector is hidden until E6 has its own GitHub App. It was not in the 14a list.

**Why (security finding S-04, high).** The connector uses OpenBot's GitHub App `openbotgit`. In the repository, its manifest (`scripts/github-app/manifest.json`) has an active webhook to `https://signal.openbot.run/v1/github/events` for `issues`, `issue_comment`, `pull_request`, `pull_request_review` and `check_suite`, and asks for write access to `administration`, `contents`, `issues`, `pull_requests` and `workflows`. A user who installs the App makes GitHub send the events of those repositories to OpenBot's publisher, and the App's private key, which the publisher holds, can write to them. Whether the webhook is active on GitHub was not checked. The device-flow sign-in itself needs no OpenBot server. Hiding only the install page was not chosen: a user could still sign in, and the connector's `gh` settings would stay in place for agents. GitHub's documentation says that an App can access resources only in an account where it is installed; what a sign-in with no installation can reach was not checked.

**What the entry takes away.** Its surfaces are the Marketplace app id `github`, the capability `workflows-github-v1`, the `githubConnector` IPC group, and the workflow trigger and output `github`.

- No App: `githubAppConfig()` returns `null`, also when `OPENBOT_GITHUB_CLIENT_ID` or `OPENBOT_GITHUB_APP_SLUG` names another App. With no App the connector starts no MCP proxy and no refresh timer, gives no install or revoke address, no `gh` and `git` environment, no MCP server and no access token (so also none for skills from GitHub and the workflow GitHub client), and removes the token files in `<userData>/provider-state/github`. That removal is best effort: if it fails, the app logs a warning and continues, so a token file can stay. The stored sign-in (`openbot-github-connector-v1.json`) is kept. Nothing refreshes it, so it can be expired when the connector returns.
- IPC and Team API: the `githubConnector` group refuses every request channel, local or remote, so also a host's install and sign-in pages. The host passes no GitHub connector, so the five GitHub routes of `connectors-v1` answer "unsupported" (`connectors-v1` stays advertised: the chat apps share the file), and no workflow GitHub directory, so `workflows-github-v1` is not advertised and its routes refuse.
- Screens: `connectorAccess` answers `hidden` for `github` (Marketplace Apps, Settings search rows, the suggestion card, the registry's reloads); `suggest_marketplace_app` does not know the id, and `e6code2://plugins/github` is ignored. The web client's GitHub connector refuses every call: it asks its host for nothing and opens no page, so no address that a host gives is followed.
- Workflows: the editor offers no GitHub trigger or output, and the agent's workflow guidance lists none. `chatBridgeWriteRefusal` refuses a new or changed GitHub node (canvas, agent tool, Team API); a stored one is kept as it is. A stored GitHub trigger gets no event: the Signal ingress that carries GitHub events does not connect while central services are off (T7's rule, not this entry). A stored GitHub output step fails because the connector gives no token. The local workflow calls for GitHub (catalog, repository options, history, last event) are not refused: the catalog answers "not connected", options and the last event get no token, and the history is local data. `scripts/workflow-agent-tools-e2e.ts`, `scripts/workflow-output-templates-e2e.ts` and `scripts/github-workflow-e2e.ts` (not in CI) pass the table with the entry flipped (`hiddenFeatures` on the workflow service and the workflow tool) to keep covering GitHub steps; `workflow-format-e2e.ts` and `workflow-trigger-fields-e2e.ts` require the refusal and then store the workflow as an import does.

**Not undone.** Hiding the connector changes only this app. Existing installations of the `openbotgit` App on GitHub, and their webhooks, keep running until the user removes the App on GitHub: hiding cannot revoke them.

**Not hidden:** skills that are installed from public GitHub addresses; an MCP server that the user adds, also one named `github`; the user's own `gh` and `git`; the feedback tools' GitHub text; the device-flow code; the commit co-author trailer, which names `openbotgit[bot]` (finding S-11); `PRIVACY.md`; the provider and MCP sign-in pages that a host gives; the mobile app (out of release 1; a host of this build refuses its connector calls, but its GitHub connector page still opens a `github.com` address that another host gives). One prompt sentence in `developer-instructions.ts` still says to use GitHub MCP tools "when you have them", and otherwise `gh`; while the entry is on, it no longer says that the OpenBot app is then the author.

**Before the entry is flipped (ENG-392).** E6 needs its own GitHub App, with no webhook to a third party and the least permissions. Also fix this first: while it is connected, the connector sets `GH_CONFIG_DIR` for agents to its own directory, so it can replace a working `gh` login of the user with the App's token, which reaches only the repositories where the App is installed.

## E2E steps that left CI (ENG-375)

The subject of each of these tests is something this build refuses, so its step is out of `.github/workflows/ci.yml`. The script and its `package.json` entry stay, so the step can go back when the feature does. The last column is the check that runs in CI instead and proves the refusal.

| Step | What it tests | Refused since | Check that proves the refusal |
| --- | --- | --- | --- |
| `test:workflow-discord` | A Discord workflow trigger and the reply and reaction outputs | T14 14e (ENG-347, `c9d5ceac`), chat bridges | `src/backend/workflows/workflows-chat-bridge-guard.test.ts` (the service refuses to create or add the step) and `workflow-bridge-policy.test.ts` (the rule) |
| `test:workflow-telegram` | The same for Telegram | the same | the same two |
| `test:workflow-slack` | The same for Slack | the same | the same two |
| `test:messaging-owner-card` | `send_feedback` from a Discord thread and from the owner's chat, with its approval card and the phone report | T7 (ENG-351, `8f370fcb`), no online services; its Discord part is also hidden by T14 14e | `src/backend/agent/openbot-tool-router-central.test.ts` (`send_feedback` is refused by name and through `tool_call`, before any dependency) and `src/backend/central-tools.test.ts` (it is not offered) |
| `test:remote-connect-analytics` | The analytics events for remote connection attempts | T8 (ENG-352, `228a8812`): no analytics client is built, and there is no switch | `src/main/analytics-inert.test.ts` (the host builds no client, even with a client factory and told it is enabled) |

If `test:remote-connect-analytics` goes back, first give its waits a time limit: without events it never ends.

`test:discord-github-files` stays in CI: a Discord run that is already saved still reaches its GitHub output, through the startup sweep or a retry. In this build such an output fails in the app, because the connector gives no token (ENG-392); the check gives the run its own GitHub API stand-in.

## 1. CRM

Read-only inventory via `git grep` / Read. Line numbers verified in the working tree. Paths are repo-relative.

KEY FACTS (read first)
- CRM is already OFF by default: `DEFAULT_CRM_SETTINGS = { enabled: false }` (packages/contracts/src/ipc-crm.ts:77). The switch is per server (host-side file `openbot-crm-v1.json`).
- The `enabled` flag gates ONLY: the UI (rail, page, auto-close), the agent ops (`agentAttempt`, src/backend/crm/crm.ts:53-56) and the Stripe poll (src/backend/crm/crm-source.ts:130). It does NOT gate the people ops (overview/customers/payments/activity/apply/sourceConnect/sourceDisconnect/sourceSync, crm.ts:60-83), so the IPC group `crm` and Team API `POST /v1/crm/*` work whether or not the toggle is on. Gates there are only: admin role + `crm-v1` capability (remote) or nothing (local IPC).
- Agent tools `crm_*` are listed in the tool catalog and found by `tool_search` regardless of the toggle (they only fail at call time with `error.crm.off`).
- Third-party CRM connector plugins in the Marketplace (HubSpot, Pipedrive...) are a DIFFERENT feature (name collision only); listed at the end of 1.1.

### 1.1 UI entry points

#### Page rail / More menu / page switcher (desktop)
- packages/ui/src/features/window/PageRail.tsx:402 - `"crm"` member of `PageRailPage` type.
- packages/ui/src/features/window/PageRail.tsx:413 - `"crm"` in `PAGE_RAIL_PINNABLE_PAGES` (makes it pinnable and listed in the More menu).
- packages/ui/src/features/window/PageRail.tsx:434-435 - props `onCrm`, `onCrmConnectors`.
- packages/ui/src/features/window/PageRail.tsx:624-633 - rail item `id: "crm"`, label `app.rail.crm`, BriefcaseBusiness icon, context menu entry "Connectors" (`crm.connectors.title`, Plug icon). Item only pushed when `onCrm` is passed.
- packages/ui/src/features/window/PageRail.tsx:453-505 - `RailMoreMenu` (renders every item of `pages()` incl. crm with a pin checkbox; no crm-specific code, driven by the list above).
- src/renderer/src/layout.tsx:48 - `"crm"` in `RAIL_PINNED_BY_DEFAULT` (pinned by default once the item exists).
- src/renderer/src/layout.tsx:90-92 - `railPinned` memo built from `PAGE_RAIL_PINNABLE_PAGES` (includes crm).
- src/renderer/src/features/window/WorkspacePageRail.tsx:3 - import `CRM_CAPABILITY`.
- src/renderer/src/features/window/WorkspacePageRail.tsx:69 - `crmShown()` = admin on server with `crm-v1` AND `usage.crmEnabled() === true` (the effective runtime gate of the rail entry).
- src/renderer/src/features/window/WorkspacePageRail.tsx:70-76 - `crmRailAction` / `crmConnectorsAction` (undefined when not shown).
- src/renderer/src/features/window/WorkspacePageRail.tsx:109-110 - passes `onCrm`, `onCrmConnectors` to `PageRail`.
- src/renderer/src/features/window/window-page-context.tsx:16 - `"crm"` in the window page union.
- src/renderer/src/features/window/window-page-context.tsx:140-143 - `openCrm(source, connectors)` page-switcher action.
- src/renderer/src/features/usage/usage-context.tsx:1,4,5 - imports (`CRM_CAPABILITY`, `createCrmEnabled`, `desktopCrmHost`).
- src/renderer/src/features/usage/usage-context.tsx:9 - `"crm"` in `HostPaneView`.
- src/renderer/src/features/usage/usage-context.tsx:23 - `crmConnectorsRequest` signal ("Connect Stripe" deep request to the page).
- src/renderer/src/features/usage/usage-context.tsx:25-35 - `crmServerId` memo + `createCrmEnabled(...)`: at load, calls `crm:settings` on the active server when the member can administer it.
- src/renderer/src/features/usage/usage-context.tsx:68-71 - `openCrm`.
- src/renderer/src/features/usage/usage-context.tsx:86 - clears connectors request in `clear()`.
- src/renderer/src/features/usage/usage-context.tsx:102-105 - exports `openCrm`, `crmEnabled`, `crmConnectorsRequest`, `takeCrmConnectorsRequest`.
- src/renderer/src/features/window/WindowPageView.tsx:3 - lazy import `CrmPage`.
- src/renderer/src/features/window/WindowPageView.tsx:60-64 - `<Match when={usage.state.view === "crm"}>` renders `<CrmPage>` (route in page switcher).
- src/renderer/src/WorkspaceShell.tsx:3,130-139 - auto-closes the CRM view when `crmEnabled() === false` or capability/role is missing (`usage.closeUsage()`).
- src/renderer/src/lazy-views.ts:14 - `CrmPage` lazy export.
- src/renderer/src/lazy-views.ts:15-17 - `CrmScreen` lazy export (used by web client).
- src/renderer/src/features/crm/CrmPage.tsx:1-35 - desktop page; own `allowed()` gate (crmEnabled + admin + capability).
- src/renderer/src/features/crm/CrmScreen.tsx - shared screen (CRM view + Connectors dialog "Connect Stripe" CTA).
- src/renderer/src/features/crm/crm-enabled.ts:1-40 - `createCrmEnabled` (reads `settings()`, listens `onChanged`).
- src/renderer/src/features/crm/crm-port.ts:25-52 - `CrmHost` interface + `desktopCrmHost` (calls `window.openbot.crm.*`, listens `crm-changed` at :47).
- src/renderer/src/features/crm/crm-controller.ts, src/renderer/src/features/crm/crm-page.css - controller and styles of the page.
- src/renderer/src/styles.css:66 - `@import "./features/crm/crm-page.css"`.
- src/renderer/src/styles.css:98 - `@import "@openbot/ui/features/crm/crm.css"`.
- src/renderer/src/styles/window-glass.css:86,106-114 - glass-mode overrides for `.crm-drawer`, `.crm-sheet*`.
- packages/ui/src/features/crm/ (CrmView.tsx, CrmCustomers.tsx, CrmCustomerPanel.tsx, CrmPayments.tsx, CrmReview.tsx, CrmSheet.tsx, CrmFilters.tsx, CrmDialog.tsx, CrmSourceDialog.tsx, CrmParts.tsx, crm-model.ts, crm-state.ts, crm-text.ts, crm.css) - the whole page UI (customers, payments, plans, sources, suggestions).
- packages/ui/package.json:529-532 - package exports `features/crm/CrmView`, `crm-model`, `crm-state`, `crm.css`.
- packages/ui/src/features/crm/crm-model.ts:182 - opens `dashboard.stripe.com` (create-key link).
- packages/ui/src/features/crm/CrmSourceDialog.tsx:16,23 - Stripe tile (`StripeTile`) in the Connectors dialog.

#### Server Settings modal (all tabs; Experimental tab)
- src/renderer/src/features/servers/ServerSettingsModal.tsx:12 - import `CRM_CAPABILITY`; :63 import `CrmHost`; :81 import `ServerCrmSetting`.
- src/renderer/src/features/servers/ServerSettingsModal.tsx:162 - prop `crm?: CrmHost`.
- src/renderer/src/features/servers/ServerSettingsModal.tsx:197 - `"experimental"` in `ServerSettingsSection`.
- src/renderer/src/features/servers/ServerSettingsModal.tsx:218-221 - `sections.experimental` (title `server.settings.experimentalTitle`, description).
- src/renderer/src/features/servers/ServerSettingsModal.tsx:257 - `SECTION_ROWS.experimental = ["server.settings.experimentalCrm"]` (in-modal settings search).
- src/renderer/src/features/servers/ServerSettingsModal.tsx:278 - `NAV_SECTIONS` entry `experimental` (FlaskConical icon, group "server").
- src/renderer/src/features/servers/ServerSettingsModal.tsx:357-360 - `crmHost()` (needs `props.crm`, actions available, admin + `crm-v1`).
- src/renderer/src/features/servers/ServerSettingsModal.tsx:442-443 - section availability: Experimental tab shown only if `crmHost()`.
- src/renderer/src/features/servers/ServerSettingsModal.tsx:639 - `"experimental"` accepted by the section setter.
- src/renderer/src/features/servers/ServerSettingsModal.tsx:960-974 - Experimental `Tabs.Content`; the only content is `ServerCrmSetting`. So the whole Experimental tab IS the CRM toggle (no other experimental feature lives there).
- src/renderer/src/features/servers/ServerCrmSetting.tsx:1-32 - the CRM switch (`server.settings.experimentalCrm`), writes `crm:set-settings`.
- src/renderer/src/WorkspaceOverlays.tsx:33 - import `desktopCrmHost`; :821 `crm={desktopCrmHost(server().id)}` passed to the modal.
- Other tabs of Server Settings: no CRM content found (searched: crm/Crm in ServerSettingsModal and src/renderer/src/features/servers).
- src/renderer/src/features/servers/server-capabilities.ts:52 - `"crm-v1"` in the capability allowlist of `serverCanAdminister`/support check (shared function, see 1.6).

#### App Settings tabs and rows, agent settings panel, Settings search
- App Settings tabs/rows: none found (searched: crm/Crm/customer/stripe in src/renderer/src/features/settings except marketplace-plugin-catalog.ts, packages/ui/src/features/settings).
- Agent settings panel: none found (searched: crm in src/renderer/src/features/agents, packages/ui). The per-agent CRM access list is inside the CRM page (Suggestions > agents button) per `error.crm.agentNotAllowed`, packages/i18n/src/messages/en/error/crm.ts:24-25.
- Settings search items / `show_setting` index: none found for CRM (searched: crm, experimental in src/backend/agent/setting-links.ts and `SETTING_LINK_IDS` consumers). Only the in-modal search at ServerSettingsModal.tsx:257 (above).
- Roles settings (agent visibility to members) is referenced by text only: src/backend/agent/openbot-tool-router.ts:2292.

#### Marketplace entries
- This feature: none found (searched: crm in marketplace/, resources/plugin-catalog, src/renderer/src/features/settings/marketplace-plugin-catalog.ts, apps/mobile).
- Name collision, NOT this feature (third-party CRM connector plugins; decide separately): src/renderer/src/features/settings/marketplace-plugin-catalog.ts:2294 (Affinity), :2926, :3675, :4959, :5568, :5711 (HubSpot), :7649 (Pipedrive); also marketplace/plugin-catalog/plugins/{affinity,attio,close,folk,highlevel,hubspot,pipedrive}/plugin.json, resources/plugin-catalog/*/*.json, apps/auth-api/src/lib/plugin-catalog.generated.ts, apps/mobile/src/features/marketplace/model/plugin-catalog.generated.ts:2004 etc.

#### Command palette / global search / keyboard shortcuts / deep links / onboarding / notifications
- Command palette / global search: none found (searched: crm in packages/ui/src/components/GlobalSearch*.tsx, packages/ui/src/features/sidebar/SidebarSearch.tsx, src/renderer/src/WorkspaceOverlayViews.tsx; whole-repo crm grep has no hit there).
- Keyboard shortcut: none found (searched: crm in packages/ui/src/features/settings/keyboard-shortcuts.ts).
- Deep links `e6code2://` / `openbot://`: none found for CRM (handlers: src/main/deep-link-router.ts, packages/contracts/src/{agent-template-links,invite-links,marketplace-links,plugin-links,company-sign-in}.ts; searched crm in src/main/deep-link-router.ts: no match).
- Onboarding: none found (searched: crm in src/renderer/src/features/onboarding*, src/renderer/src).
- Notifications: none found as UI; the only runtime signal is the agent event `crm-changed` (1.4/6). The "What's new" dialog text mentions the CRM: src/renderer/src/features/updates/whats-new-releases.json:162 (notice) and :169 (added item "Keep leads, customers and payments on the new CRM page..."); translated copies in src/renderer/src/features/updates/whats-new/{ar,de,es,fr,he,it,ja,ko,nl,pl,pt,ru,tr,zh}.json.
- Empty states / links elsewhere pointing at the CRM: none found in the app. (Unrelated sample text only: packages/i18n/src/messages/en/conversation.ts:175-176 "Clean the CRM export..." sample task, generic CSV example, not the feature.)

#### Mobile / web client
- src/renderer/src/features/web-client/WebWorkspace.tsx:69 - import `CRM_CAPABILITY`.
- src/renderer/src/features/web-client/WebWorkspace.tsx:207 - lazy `CrmScreen` import; :268 `createCrmEnabled`; :346 `webCrmHost`.
- src/renderer/src/features/web-client/WebWorkspace.tsx:401 - `"crm"` in `HostPageView`.
- src/renderer/src/features/web-client/WebWorkspace.tsx:680,698 - `crmConnectorsRequest` signal and its reset.
- src/renderer/src/features/web-client/WebWorkspace.tsx:1263-1275 - `crmAllowed`, `crmHost`, `crmServerId`, `crmEnabled`, `crmSupported`, auto-close effect (page "crm" closed when not allowed/enabled).
- src/renderer/src/features/web-client/WebWorkspace.tsx:1276-1292 - `crmRailAction`, `crmConnectorsAction`.
- src/renderer/src/features/web-client/WebWorkspace.tsx:2752-2753 - passes `onCrm`, `onCrmConnectors` to `PageRail`.
- src/renderer/src/features/web-client/WebWorkspace.tsx:2825 - `page() === "crm"` in host-page `when`.
- src/renderer/src/features/web-client/WebWorkspace.tsx:2980-2995 - `<Match when={page() === "crm"}>` renders `CrmScreen`.
- src/renderer/src/features/web-client/WebWorkspace.tsx:3317 - `crm={crmHost}` passed to `ServerSettingsModal` (Experimental tab on web).
- src/renderer/src/features/web-client/web-crm.ts - `webCrmHost`: posts to `/v1/crm/*` over the host request channel and listens `crm-changed`.
- apps/mobile: none found (searched: crm in apps/mobile/src: only plugin-catalog.generated.ts taglines of third-party CRMs).
- Storybook/preview (not shipped UI): src/renderer/stories/Crm.stories.tsx, src/renderer/stories/crm-fixtures.ts, src/renderer/stories/PageRail.stories.tsx:142-151, src/renderer/src/preview/mock-crm.ts, src/renderer/src/preview/mock-openbot.ts:245,300,1698.

### 1.2 Agent side

#### Registration / discovery
- src/backend/agent/crm-tool.ts:117-141 - `CRM_TOOL_DEFINITIONS`: `crm_find` (:119), `crm_customer` (:125), `crm_payments` (:131), `crm_propose` (:136); descriptions mention "CRM", "Private fields", "A person approves it first".
- src/backend/agent/crm-tool.ts:143 - `CRM_TOOL_NAMES` set; :145-180 `handleCrmTool` (returns null if not a CRM tool; :154 fails with "The CRM is unavailable." when handle is null; :174 text "approves or rejects it on the CRM page").
- src/backend/openbot-tools.ts:25 - import; :289 `...CRM_TOOL_DEFINITIONS` inside `ALL_OPENBOT_TOOL_DEFINITIONS`.
- src/backend/openbot-tools.ts:876-877 - `OPENBOT_TOOL_DEFINITIONS = withoutCentralTools(ALL...)`; :879-891 `OPENBOT_DYNAMIC_TOOLS` (namespace `openbot`, includes crm tools). CRM names are NOT in `CENTRAL_ONLY_TOOL_NAMES` (src/backend/central-tools.ts:9-19), so they are always in the list.
- src/backend/agent/tool-catalog.ts:14-22 - `BUILTIN_TOOL_CATALOG` is built from `OPENBOT_DYNAMIC_TOOLS` (so crm_* are catalog entries; no crm-specific code in this file).
- src/backend/agent/tool-catalog.ts:24-40 - `DIRECT_NAMES` does NOT include crm_*; they are reachable only via `tool_search` / `tool_describe` / `tool_call` (deferred) on providers using `visibleDynamicTools`.
- src/backend/agent/tool-catalog.ts:116-136 `toolDefinitions`, :204-216 `toolCatalogNames` / `visibleToolDefinitions` / `visibleDynamicTools` - per-provider exposure (`catalogNames()` at :80-84 lists every catalog tool, so `crm_find, crm_customer, crm_payments, crm_propose` appear by name inside the `tool_search` description at :121 and in `toolCatalogNames` :204-206 for every provider).
- src/backend/agent/tool-catalog.ts:510-585 - `discoverTools`: `tool_search` scores names/descriptions, so words like "customer", "payment", "crm" return crm_* tools; `tool_describe` returns schemas + guidance (toolGuidanceFor at :506-508). No enabled/setting check.
- Provider-specific registration (all consume the same catalog, no crm-specific code): src/backend/claude-client.ts:2988 (`visibleToolDefinitions("claude")` as MCP tools: only direct names + tool_search/describe/call), src/backend/acp-client.ts:713,1525, src/backend/agent/thread-lifecycle.ts:656,923,1194,1306, src/backend/pi-mcp.ts:51 (Pi: search-only note).
- MCP tools / `src/backend/*-tools.ts`: none found for CRM (searched: crm in src/backend/*-tools.ts, src/backend/agent/mcp-*.ts).
- src/backend/central-tools.test.ts:40-43 - test pin: the four crm_* names in `LOCAL_ONLY_TOOL_LIST` (a hiding change must update this list).

#### CALL-BY-NAME path (the dispatcher)
- src/backend/agent/openbot-tool-router.ts:685 - entry `case "item/tool/call"`; :695 `tool_search`/`tool_describe` branch; :730-754 `tool_call` branch: `deferredCall` -> `centralToolRefusal` (:732-733) -> `resolveDeferredTool(params, provider)`; `resolveDeferredTool` (tool-catalog.ts:468-478) looks the name up in the catalog, so an unlisted name fails here ("unknown tool"). Gate = catalog membership only.
- src/backend/agent/openbot-tool-router.ts:756-762 - for `namespace === "openbot"` calls (direct OR resolved) only `centralToolRefusal(params.tool)` is checked (pattern from src/backend/central-tools.ts:21-35, the existing "unavailable in this build" gate).
- src/backend/agent/openbot-tool-router.ts:1013 - `CRM_TOOL_NAMES` makes a ZodError "correctable" (returned to the model).
- src/backend/agent/openbot-tool-router.ts:1823,1832-1833 - `#handleOpenBotTool` start; again `centralToolRefusal`.
- src/backend/agent/openbot-tool-router.ts:2287-2309 - the CRM dispatch: refuses remote team-member turns (:2288-2289), refuses when team members can see the agent (`#crmAgentVisibleToMembers`, :2290-2293), refuses in external chat/channel (:2294-2300), then `handleCrmTool(... this.#crm() ...)` (:2301-2309). There is NO check of the Experimental `enabled` flag, of a hide flag, or of catalog visibility here. A direct dynamic-tool call `openbot.crm_find` that bypasses `tool_call` is NOT checked against the catalog (no catalog check at :756-762 for direct calls). The only `enabled` check is deeper: src/backend/crm/crm.ts:53-56 (`error.crm.off`, message in packages/i18n/src/messages/en/error/crm.ts:43).
- src/backend/agent/openbot-tool-router.ts:98,165 - imports; :502-503 option types `crm`, `crmAgentVisibleToMembers`; :557-558 fields; :622-623 defaults (`crm` -> `() => null`; `crmAgentVisibleToMembers` -> `() => true`).
- src/backend/agent-service.ts:337 import `CrmHandle`; :446-447 options; :2084-2087 forwarded to the router; :2763-2764 `notifyCrmChanged()` emits `crm-changed`.
- src/main/application-services.ts:2185-2186 - wires `crm: () => crmHandle` and `crmAgentVisibleToMembers` into the agent service.
- Agent ops in the CRM backend: src/backend/crm/crm-agent-view.ts:1-599 (`CrmAgentView`: find/customer/payments/propose; access list check at :205 `error.crm.agentNotAllowed`; private-field refusal at :325,:426); src/backend/crm/crm.ts:84-97 `agentFind/agentCustomer/agentPayments/agentPropose`.

#### IPC / Team API a client (or agent via local HTTP) could call
- packages/contracts/src/ipc-endpoints.ts:1656-1666 - IPC group `crm`: `crm:overview`, `crm:customers`, `crm:payments`, `crm:activity`, `crm:apply`, `crm:source-connect`, `crm:source-disconnect`, `crm:source-sync`, `crm:settings`, `crm:set-settings`; :2028 group name `crm`; :313-325 type imports.
- packages/contracts/src/ipc.ts:55 - `export * from "./ipc-crm"`; packages/contracts/src/ipc-crm.ts - all CRM types, limits (`CRM_LIMITS` :4), `CRM_METHODS` :36, `CRM_SOURCE_KINDS` :42, `DEFAULT_CRM_SETTINGS` :77, validators.
- src/preload/index.ts:298-304 - decoder imports; :936-947 `crm: bridgeGroup(IPC_ENDPOINTS.crm, {...})` exposes `window.openbot.crm`.
- src/preload/crm-decoding.ts - preload response decoders.
- src/main/index.ts:94 import; :830 destructure `crm`; :1012 `...crmIpcHandlers({ crm, remoteServers })` registers the IPC handlers.
- src/main/ipc/crm-handlers.ts:47-95 - handlers (local -> `crm.*`; remote -> POST `/v1/crm/*` to joined server, requires `crm-v1` capability, :48-52). No `enabled` check, no role check on the local path.
- src/main/ipc/crm-inputs.ts - input parsers (shared by IPC and Team API).
- src/main/team-api-server.ts:79 import `CRM_CAPABILITY`; :418 import `routeCrm`; :1407 `routeCrm(context, this.#options.crm)` in the route chain; :1790 `crm-changed` events only sent to admins; :2864 capability `crm-v1` advertised iff `options.crm !== undefined`; :3092 event -> capability map.
- src/main/team-api/route-crm.ts:20,69-95 - `POST /v1/crm/{overview,customers,payments,activity,apply,source-connect,source-disconnect,source-sync,settings,set-settings}`; :73 refuses if no crm or capability; :74 `requireAdmin`. Does NOT check `settings.enabled`.
- src/main/team-api/dependencies.ts:30 import; :414 `TeamApiCrm = CrmPeopleOperations`; :643 `crm?: TeamApiCrm`.
- src/main/host-service.ts:160 option `crm`; :501 forwarded into Team API options. src/main/application-services.ts:3217 (`crm,` into host options), :4267 (`crm,` in returned `ApplicationServices`), :662 type field.
- packages/contracts/src/team-protocol/crm-v1.ts:18 `CRM_CAPABILITY = "crm-v1"`; :20-31 `CRM_ROUTES`; :33-38 `CrmEvent`/`crmEvent`; :259+ `CRM_CODECS`.
- packages/contracts/src/team-protocol/current.ts:95 import; :366 in capability list; :774 `[CRM_CAPABILITY, V9]` (introduced at protocol V9).
- packages/contracts/src/team-protocol/optional-routes.ts:65,348 (`...CRM_CODECS`); optional-events.ts:13,57,91 (`CrmEvent`, `crmEvent`).
- packages/contracts/src/team-protocol/fixtures/v10/baseline-capabilities.json:245 - `"crm-v1"` (fixture pinned by tests: removing the capability breaks protocol tests).
- packages/contracts/package.json:248 - export `./team-protocol/crm-v1`.
- packages/team-client/src/crm-decoding.ts + packages/team-client/package.json:48 - remote response decoders.
- packages/contracts/src/ipc-agent-events.ts:78 (`{ type: "crm-changed" }`), :223 (validator case).

### 1.3 Guidance that points agents to the feature
- src/backend/agent/tool-guidance.ts:150-154 - `toolGuidance` for crm_find/crm_customer/crm_payments/crm_propose: long text "The CRM holds the server's customers, plans and payments... approves the proposal on the CRM page... CRM data is private" (returned on `tool_search`/`tool_describe` ready entries, via tool-catalog.ts:506-508).
- src/backend/agent/crm-tool.ts:121,127,132,138 - tool descriptions (also in catalog name list and `tool_search` output).
- src/backend/agent/crm-tool.ts:173-175 - tool result `next` text ("approves or rejects it on the CRM page").
- src/backend/agent/openbot-tool-router.ts:2289,2292,2299 - refusal texts naming the CRM page / Roles settings.
- packages/i18n/src/messages/en/error/crm.ts:24-25 (`error.crm.agentNotAllowed`: "open the CRM page, click Suggestions..."), :43 (`error.crm.off`: "...turn it on in Server Settings > Experimental"), :30 (`fieldPrivate`) - sourceText strings returned to the agent as refusals (src/backend/crm/crm.ts:56, crm-agent-view.ts:205,325,426). Same keys exist in the 14 other locales (packages/i18n/src/messages/{ar,de,es,fr,he,it,ja,ko,nl,pl,pt,ru,tr,zh}/error/crm.ts) and are wired at packages/i18n/src/messages/en/source.ts:9,48.
- System prompt / prompts.ts / developer-instructions.ts / setting-links.ts / skill-tools.ts: none found (searched: crm, customer, stripe in src/backend/agent/prompts.ts, setting-links.ts, developer-instructions.ts, skill-tools.ts).
- Bundled skills: none found (searched: crm in resources/managed-skills, resources/agent-import, .agents/skills, marketplace/production-catalog/skills|bundles). Mentions of "CRM" in marketplace/production-catalog/skills/{account-brief,call-scorecard,spend-audit}/SKILL.md and catalog.json:454,464 are about the user's own third-party CRM, not this feature.
- Docs for devs/agents (not injected into prompts): docs/architecture/agents.md:512-575 (CRM section), docs/architecture/servers.md:705-716, src/backend/AGENTS.md:114 (mentions `CrmStore.#decide` as an example).

### 1.4 Background work
- src/backend/crm/crm-source.ts:125-138 - Stripe sync poller: forked fiber in the CRM scope; every `MINUTE` (:50) it wakes, syncs every stored source when >= `SYNC_EVERY` = 5 min (:51) elapsed AND `enabled()` is true (:130). Trigger: starts at launch with the CRM runtime (see next lines); does network calls only if a `crm_sources` row exists (stored config) and the CRM is enabled.
- src/backend/crm/crm-source.ts:123,146-178 - on-demand sync forks: `sourceConnect` (:146), `sourceSync` (:172), `sourceDisconnect` (:166); triggered by IPC/Team API.
- src/backend/crm/crm.ts:104-111 - `createCrm` builds a `ManagedRuntime` with the poller; closed by `close()`.
- src/main/application-services.ts:2446-2450 - `stripeCrmKey` = `VoiceApiKeyStore` at `<userData>/crm-stripe-key.json`, loaded at launch.
- src/main/application-services.ts:2451-2484 - `createCrm({...})` at launch: `settings: crmSettingsStore(crmPreference)` (:2455), `sources.keys` (:2456-2473), adapter `stripeSource` with `net.fetch` and dev base `OPENBOT_DEV_STRIPE_API_BASE` when unpackaged (:2475-2481). Always created, no condition on the toggle.
- src/main/application-services.ts:2485-2489 - `crmHandle = crm`; teardown `TEARDOWN_ORDER.crm` ("the CRM").
- src/main/application-services.ts:606 - `TEARDOWN_ORDER.crm: 103.75`; :1333 `let crmHandle`; :1471 `createCrmPreferenceStore(<userData>/openbot-crm-v1.json)`; :1516 `crmPreference.load()` at launch; :96-98 imports (`createCrm`, `CrmError`, `stripeSource`); :229 import of the preference store.
- src/backend/crm/crm-stripe.ts:108-355 - `stripeSource` adapter (REST to `https://api.stripe.com`, base at :114); only network client of the feature.
- src/main/ipc/crm-handlers.ts:47 + src/main/index.ts:1012 - IPC listeners registered at launch.
- src/main/team-api-server.ts:1407 - Team API route, active whenever the host serves Team API (local server with remote members / hosted).
- src/backend/agent-service.ts:2763-2764 - `notifyCrmChanged` fired by `changed` callback (application-services.ts:2454) on every write/sync/toggle; consumers: renderer `crm-port.ts:47`, `web-crm.ts`, team-api-server.ts:1790.
- Renderer launch-time work: usage-context.tsx:25-35 and WebWorkspace.tsx:1266-1267 call `crm:settings` on the active server when the member is admin (per server switch).
- Webhook routes: none found (docs/architecture/agents.md:566 states "No webhook"; searched: crm, stripe in src/backend, src/main, apps/auth-api for CRM webhooks; `apps/auth-api` Stripe webhook is the billing feature, not CRM).
- Other bridges/pollers for the feature: none found.

### 1.5 Stored data the feature owns (do not touch)
- DB migration: src/backend/migrations/0063-crm.ts:27 `CRM_SCHEMA_SQL`, :177-183 migration `{ version: 63, name: "crm" }`; registered at src/backend/migrations/registry.ts:56 (import) and :121 (list).
- Tables (src/backend/migrations/0063-crm.ts): `crm_counters` :28, `crm_statuses` :32, `crm_sources` :46, `crm_source_ignored` :59, `crm_customers` :62, `crm_tags` :89, `crm_customer_tags` :94, `crm_plans` :100, `crm_payments` :116, `crm_activity` :136, `crm_proposals` :148, `crm_private_fields` :166, `crm_agent_access` :171; plus indexes :86-88, :99, :114-115, :131-135, :147, :162-165. Seeds the 3 built-in statuses (lead, customer, former).
- src/backend/crm/crm-schema.ts:1-19 - `CRM_TABLES_AFTER_MIGRATION` (test helper: expected empty tables/seeds).
- src/backend/openbot-database-schema-history.json:301-316+ - frozen schema snapshot entries for crm_* indexes/tables; src/backend/released-schemas/releases.json (28 crm hits) - released schema record.
- src/backend/migration-harness.ts:135 - `crm_sources: { count: 1 ... }` fixture.
- Store classes: src/backend/crm/crm-store.ts (1380 lines, sole writer), src/backend/crm/crm-source-store.ts, src/backend/crm/crm-handle.ts (interfaces + `CrmError`).
- Settings file: `<userData>/openbot-crm-v1.json` (`{version:1, enabled}`), src/main/application-services.ts:531 `CRM_PREFERENCE_FILE`, :1471; reader/writer src/main/crm-preference-store.ts:1-27.
- Secret file: `<userData>/crm-stripe-key.json` (encrypted restricted Stripe key), src/main/application-services.ts:2446-2449; documented in PRIVACY.md:1010-1014, :1272-1275.
- localStorage: `openbot:rail-pins` (src/renderer/src/layout-constants.ts:6) can hold a `crm` pin choice (shared key; read at layout.tsx:55-61, written at :160-161). No CRM-only localStorage key found (searched: crm in src/renderer/src, packages/ui/src).
- Other settings keys: none found beyond `enabled` (searched: crm in src/backend/settings*, src/main).
- Docs/manifests that record these files: docs/e6/no-paid-features.md:33 (`crm-stripe` bucket), scripts/e6-paid-term-manifest.json (lines 13,24,49-56,63,92,105-110,119,265,283,299), docs/e6/upstream-services.md:42,217, docs/e6/upstream-hosts.md:377,855.

### 1.6 Shared code the feature uses that other features also use (hiding must not break them)
- src/main/preference-file.ts (`PreferenceStore`) - used by many preference files; CRM store is one instance (src/main/crm-preference-store.ts).
- src/main/voice-api-key-store.ts `VoiceApiKeyStore` - reused for `crm-stripe-key.json`; also used by voice keys at src/main/application-services.ts:3887,3892,3938,3957.
- src/main/team-api-server.ts / src/main/team-api/{route-*.ts,request-helpers.ts (requireAdmin, readJson, WEBRTC_FRAME_BODY_BUDGET),dependencies.ts} - generic Team API; CRM is one optional route.
- packages/contracts/src/team-protocol/{current.ts,optional-routes.ts,optional-events.ts} + fixtures/v10/baseline-capabilities.json - protocol capability list pinned by tests; `crm-v1` is a member and was introduced at V9 (current.ts:774).
- packages/contracts/src/ipc-endpoints.ts group table (:2028) and `IPC_ENDPOINTS` consumed by preload `bridgeGroup` (src/preload/index.ts:936) and `defineIpcGroup`; removing `crm` changes typed `window.openbot`.
- packages/contracts/src/ipc-agent-events.ts:78,223 - `AgentEvent` union shared with every event consumer.
- src/renderer/src/features/servers/server-capabilities.ts:52 (shared allowlist for `serverCanAdminister`), `serverCanAdminister` used by other pages.
- ServerSettingsModal.tsx (shared modal; `Section` union, `NAV_SECTIONS`, `SECTION_ROWS`), `SettingsSection`, `ItemGroup`, Tabs.
- packages/ui/src/features/window/PageRail.tsx (`PageRailPage`, `PAGE_RAIL_PINNABLE_PAGES`, `RailMoreMenu`) and src/renderer/src/layout.tsx rail-pin logic: shared by all rail pages; pin state in `openbot:rail-pins`.
- src/renderer/src/features/usage/usage-context.tsx `HostPaneView` + `open()` shared with usage/schedule/tasks/workflows/library.
- src/renderer/src/features/window/{window-page-context.tsx,WindowPageView.tsx,WorkspacePageRail.tsx,WorkspaceShell.tsx}: shared page switcher.
- src/renderer/src/features/web-client/WebWorkspace.tsx: shared web workspace (`HostPageView`, host page switch, `ServerSettingsModal` props).
- packages/ui/src/features/settings/brand-marks.tsx:94 `StripeTile` (also exported there; only CRM uses it by grep: CrmSourceDialog.tsx:16) and packages/brand/src/connector-mark-shape.ts:21 `STRIPE_MARK_PATH`.
- src/backend/openbot-tools.ts (`ALL_OPENBOT_TOOL_DEFINITIONS`), src/backend/agent/tool-catalog.ts, tool-guidance.ts, openbot-tool-router.ts (shared dispatcher/catalog), src/backend/central-tools.ts (existing "hide/refuse tools" mechanism: `withoutCentralTools` + `centralToolRefusal`, reusable pattern), src/backend/central-tools.test.ts:7-... (`LOCAL_ONLY_TOOL_LIST` pins every tool name).
- src/backend/agent-service.ts options plumbing (`crm`, `crmAgentVisibleToMembers`), and `host.agentVisibleToMembers` (src/main/application-services.ts:2186) which is a Roles feature shared with other agent-gated features.
- Migrations: v63 is in the middle of the numbered chain; later migrations/tests assume the CRM tables exist. 18 backend test files import `CRM_TABLES_AFTER_MIGRATION` (src/backend/crm/crm-schema.ts) via `git grep -c` over src/backend/*.test.ts (e.g. src/backend/workflow-migration.test.ts:4, messaging-history-migration.test.ts:4). Any change to schema or table list breaks them.
- scripts/crm-team-api-e2e.ts, scripts/crm-stripe-sync-e2e.ts; package.json:442 `test:crm-team-api`; .github/workflows/ci.yml:332-334,347 (CI step "Run the CRM Team API E2E test", artifacts at .openbot-build/crm-team-api-e2e/). scripts/agent-mcp-tools-e2e.ts also mentions crm (shared tool e2e).
- i18n: packages/i18n/src/messages/<15 locales>/{crm.ts,error/crm.ts} plus `app.rail.crm` (en/app.ts:61), `server.settings.experimental*` (en/server.ts:243-248), and `index.ts`/`source.ts` wiring (en/index.ts:16,105; en/source.ts:9,48); key-parity tests across locales likely require all locales stay in sync (unverified).

## 2. WhatsApp, Telegram, Slack and Discord bridges

Repo: `<repo>` (the `eng-342` worktree) @ 72a76f7a. All paths relative to it. Read-only; line numbers taken from `git grep -n` / `sed -n` output of the files at that commit.

**Key facts before the lists (one-liners)**
- Code name is "messaging": `src/backend/messaging/**`, IPC group `messaging`, tools `messaging_*`; platforms `MESSAGING_PLATFORMS = slack, discord, telegram, whatsapp` (`packages/contracts/src/ipc-messaging.ts:7`), connector-style ones `CONNECTOR_MESSAGING_PLATFORMS = slack, discord, telegram` (`:9`).
- `CENTRAL_SERVICES_AVAILABLE = false` (`src/main/central-services-policy.ts:1`); `SignalIngress.#start` opens its socket only when available (`src/main/signal-ingress.ts:217`) and `reconnect()` returns early if unheld, else `#close()` then `#start()` (`:326-331`), so Slack/Discord/Telegram relay sockets cannot open in this build (the connect calls also go to central: `application-services.ts:887,922,949`).
- WhatsApp has no central dependency in the wiring (local Baileys socket, `application-services.ts:844-848`); end-to-end behaviour in this build is unverified.
- No gate of any kind exists on the messaging code: `git grep -i central` over `src/renderer/src/features/connectors`, `packages/ui/src/features/connectors`, `SlackIntegrationPanel.tsx` and `src/backend/messaging` returns nothing; connectors report `available: () => true` (`messaging-connector.ts:220`, `whatsapp-connector.ts:167`), so all four entries show in Marketplace > Apps. `docs/e6/no-central-api.md:77` planned hiding them; not implemented.
- Existing gate pattern for tools to copy: `src/backend/central-tools.ts` (`CENTRAL_ONLY_TOOL_NAMES` :9, `withoutCentralTools` :21, `centralToolRefusal` :28).
- Naming trap: workflow output target `channel` (label `workflow.node.place.channel`) = a bridge place; `chat-channel` = OpenBot channel (out of scope, keep).

### 2.1 UI entry points

#### 1a. Sidebar / page rail / More menu
- none found (searched: slack|discord|telegram|whatsapp|integration|messaging in `src/renderer/src` minus connectors/web-client/workflows/updates/preview; `NAV_SECTIONS` of server settings; `settings-tabs.ts`).
- Indirect: orchestrator agents of a connection are auto-placed in a sidebar section named "Integrations": `src/backend/messaging/messaging-service.ts:596-612` (`#placeInIntegrations`), `:2336` (`integrationsSection`), i18n `packages/i18n/src/messages/en/status/messaging.ts:32`; `src/backend/agent-service.ts:2244` (section name special-cased in `sectionTeammates`). The section is created only when a connection gets an orchestrator.

#### 1b. App Settings tabs and rows
- none found as a tab/row (searched: `src/renderer/src/features/settings/settings-tabs.ts`, `setting-link-targets.ts`, `src/backend/agent/setting-links.ts`, `packages/contracts/src/setting-links.ts`: no platform names). Bridges live only under Marketplace > Apps (1d) and are reachable from Settings search (1e).

#### 1c. Server Settings modal (all tabs)
- none found (searched: `src/renderer/src/features/servers/ServerSettingsModal.tsx`, `NAV_SECTIONS` at `:260-278` has no messaging/connectors tab; grep of `src/renderer/src/features/servers/*.tsx` for the platform names returns nothing).
- Generic, not bridge-specific: "Marketplace apps" search result button `ServerSettingsModal.tsx:748` (prop `:170`, wired `WorkspaceOverlays.tsx:705`, `WebWorkspace.tsx:3237`); it opens the Apps list that contains the bridge entries.

#### 1d. Marketplace entries (the main UI surface)
- `packages/contracts/src/marketplace-suggestion-events.ts:6-15` `CONNECTOR_IDS` = slack, discord, telegram, whatsapp (+ github, onepassword, bitwarden, protonpass: shared, see 6).
- `src/renderer/src/features/connectors/connector-registry.ts:35-48` `createConnectorSet`: creates `set.slack/discord/telegram` (`:39-41`, via `createMessagingConnector`) and `set.whatsapp` (`:43`). `:72-82,83-90` registry entries over `CONNECTOR_IDS`.
- `src/renderer/src/features/connectors/connectors-context.tsx:76-80` (local `computer` set incl. `messaging`, `whatsapp: whatsappPort`), `:86-114` (remote host registry incl. `hostMessagingApi`, `hostWhatsAppPort`); provider mounted `src/renderer/src/WorkspaceShell.tsx:332`.
- `src/renderer/src/features/connectors/connector-access.ts:7-13` (access rule: local = available; remote needs capability).
- `src/renderer/src/features/settings/marketplace-controller.ts:852-856` (`connector()` lookup), `:861-872` (connector apps prepended to Apps list), `:1786` (exported).
- `packages/ui/src/features/connectors/connector-catalog.tsx:24-46` (title/tagline/Mark for slack, discord, telegram, whatsapp); `packages/ui/src/features/connectors/connectors.ts:16-19` (capability per id).
- `packages/ui/src/features/marketplace/marketplace-model.ts:84-87` (`CONNECTOR_SETUP` = "channel"), `MarketplaceParts.tsx:142` (`AppMark`), `MarketplaceAppPage.tsx:582-585` (website links), `:597-600` (developer names), `:786` (renders `ConnectorDetailPanel`).
- `packages/ui/src/features/connectors/ConnectorDetailPanel.tsx:28-44` (imports of the three panels), `:51-53` (detail union), `:129-205` (summary per platform), `:227-233` (descriptions), `:289,300,310` (renders `SlackIntegrationPanel`, `TelegramIntegrationPanel`, `WhatsAppIntegrationPanel`).
- Connect dialogs and panels: `packages/ui/src/features/settings/SlackIntegrationPanel.tsx` (Slack+Discord; `SlackConnectDialog` used at `:420`; Discord access control `:56-62,398-399,461`), `TelegramIntegrationPanel.tsx`, `WhatsAppIntegrationPanel.tsx` (QR/link, groups, senders, working message, status reactions), `ChannelParts.tsx` (shared pieces of those), `brand-marks.tsx`, `slack-integration.css` (imported `src/renderer/src/styles.css:74`).
- Renderer-side connector controllers: `src/renderer/src/features/connectors/messaging-connector.ts` (`ready :219`, `available :220` always true), `whatsapp-connector.ts` (`:165,176` id "whatsapp", `ready :166`, `available :167` always true), `host-messaging-port.ts`.
- Marketplace Apps tab itself is kept by `marketplaceTabs(centralOff)` (`packages/ui/src/features/marketplace/marketplace-view.ts:38-40`, only "apps" tab when central off): so the Apps tab with these entries is visible.
- Third-party MCP plugins that merely mention these apps are NOT the bridges (do not hide as part of this): `marketplace/plugin-catalog/plugins/{2chat,bird,composio,ifttt}/plugin.json` (2chat `:4,5,11,22` WhatsApp via 2Chat MCP; bird `:4,5`; composio `:4,5`; ifttt `:5`), mirrored `resources/plugin-catalog/{2chat/1.0.0,bird/1.0.0,composio/1.2.0,ifttt/1.0.0}.json`, and bundled TS catalog `src/renderer/src/features/settings/marketplace-plugin-catalog.ts:1926,1928,2176,2178,2184,2192,3160,3162,5811`. No Slack/Discord/Telegram/WhatsApp slug exists in the plugin catalogs (searched `git ls-files marketplace resources/plugin-catalog`).
- Mock/preview data: `src/renderer/src/preview/mock-messaging.ts`, stories `src/renderer/stories/connector-fixtures.ts:27,28,30,44`, `marketplace-story-support.tsx:317`.

#### 1e. Settings search items
- `src/renderer/src/features/window/SettingsPage.tsx:3-4` imports, `:109` `useConnectors`, `:141` `MARKETPLACE_APPS_ROW` (generic), `:142-147` one search row per available connector (includes slack/discord/telegram/whatsapp), `:166-171` click handler opens Marketplace on that app (`setPendingPluginSlug`).

#### 1f. Command palette / global search
- none found (searched: `packages/ui/src/components/GlobalSearch.tsx` has 0 matches for connector|marketplace|slack; no palette file matches the platform names).

#### 1g. Deep links
- `src/main/deep-link-router.ts:12-13` (`DeepLink` kinds `slack-workspace`, `discord-guild`), `:15` (`"messaging"` route), `:25-27` routing, `:40-41` host names, `:61` (`parseSlackUrl` in the chain), `:64-83` parser for `e6code2://slack-workspace?nonce&grant` and `e6code2://discord-guild?nonce&grant`.
- `src/main/index.ts:503` (type excludes them from renderer links), `:1338-1340` (dispatch to `receiveMessagingInstall`), `:1380` (excluded from `takeRendererDeepLink`), `:1389-1410` (`receiveMessagingInstall`: `completeSlackWorkspace`/`completeDiscordGuild`, else forwards via `relayedMessagingInstalls.forward`).
- `src/main/relayed-messaging-installs.ts` (forward to remote servers), `packages/team-client/src/team-admin-requests.ts:2216` (forward request).
- Telegram has no deep link (uses bot link code). WhatsApp has none.
- Plugin deep link `e6code2://plugins/<slug>` (`packages/contracts/src/plugin-links.ts:27-29`) -> `src/renderer/src/app-bootstrap.tsx:26-33` -> `WorkspaceOverlays.tsx:199` -> `WorkspaceOverlayViews.tsx:152` -> `src/renderer/src/features/settings/MarketplaceModal.tsx:57-66`, which opens `{kind:"app", id: slug}` when `controller.model.apps()` has that id; connector entries are in that list (`marketplace-controller.ts:861-872`), so `e6code2://plugins/whatsapp` (or slack/discord/telegram) opens the bridge page. Web client twin: `WebApp.tsx:110,163,562`, `WebWorkspace.tsx:418,1342,2858`.
- No `openbot://` handler: the only protocol client registered is `e6code2` (`src/main/index.ts:1220`); `openbot://` occurs only as the mobile-connect / company-sign-in return value (`packages/contracts/src/company-sign-in.ts:3`, previews/stories), not a bridge link.
- Web client install handoff (browser tab -> app): `src/renderer/src/features/web-client/web-messaging-connector.ts:45-150`, `packages/contracts/src/web-messaging-install.ts` (whole file).
- Dev-only loopback callback for Slack: `src/main/slack-dev-callback-server.ts:12` (started only when `!app.isPackaged` and env `OPENBOT_DEV_SLACK_CALLBACK_PORT>0`: `application-services.ts:843,975-981`).

#### 1h. Onboarding
- none found (searched: platform names in `src/renderer/src` outside the files listed in this document; no onboarding/setup file matched).

#### 1i. Notifications
- none found as OS/in-app notifications (searched: `Notification|notify(` in `src/backend/messaging`; platform names in `src/main/*notif*`, `src/renderer/src` notification code). WhatsApp unknown-sender approval is a code prompt inside the connector panel, not a notification (`src/renderer/src/features/connectors/whatsapp-connector.ts:31,79,230`). In-chat status posts only: `src/backend/messaging/messaging-status-posts.ts`, strings `packages/i18n/src/messages/en/status/messaging.ts` (30 platform-name lines); where each is shown: unverified.

#### 1j. Empty states, CTAs and links elsewhere that point to the feature
- Agent-triggered "connect app" chat card: `src/renderer/src/features/conversation/MarketplaceSuggestionChatCard.tsx:3-5,13,22,28,36-40,60` (reads `CONNECTOR_LISTINGS` and registry); mounted `ConversationTimeline.tsx:1136-1139`; registry passed from `WorkspaceConversation.tsx:78,476`, `features/channels/WorkspaceChannelConversation.tsx:48,135` (OpenBot channels page; passes the registry only for this card: mixed, bridge part is the registry), `WorkspaceOverlays.tsx:89-92,174,207`, `WorkspaceOverlayViews.tsx:62,126`, `features/conversation/conversation-types.ts:112`.
- Routine "result destination" picker (routine itself is out of scope; destination = bridge place): `src/renderer/src/features/conversation/AgentRoutinesSettings.tsx:47-48,1195` (shown only `when props.port.results && (resultOptions().length>0 || savedDestination())`, `:1194`, so it is already empty-hidden with no connection), `packages/ui/src/features/conversation/RoutineResultDestinationField.tsx` (whole file), `src/renderer/src/features/conversation/routines-port.ts:75-100`, `packages/ui/src/features/conversation/RoutineRunHistory.tsx:5-6` (delivery status), `AgentSettingsPanel.tsx:105,231`, `ConversationPanels.tsx:330-332,792`.
- In-app release notes that name the bridges (text only, shown by `WhatsNewProvider` `src/renderer/src/app-providers.tsx:76`): `src/renderer/src/features/updates/whats-new-releases.json` lines 34,209,507,564,633,634,676,697,810,863,967,1021,1035,1292,1374,1592,1610,1638,1652,1688,1720,1724,1754; translated copies `src/renderer/src/features/updates/whats-new/{ar:7,de:8,es:8,fr:8,he:8,it:8,ja:8,ko:8,nl:8,pl:8,pt:8,ru:8,tr:8,zh:8}.json` (match counts, lines not listed).
- Analytics enum values: `src/renderer/src/analytics.ts:274,584`.
- Server capability matrix: `src/renderer/src/features/servers/server-capabilities.ts:50,112-114`.
- Web-client WebRTC message types (signal relay): `src/renderer/src/features/team/team-webrtc.ts:392-400`.

#### 1k. Web-client surfaces (`src/renderer/src/features/web-client`)
- `WebWorkspace.tsx:71,102` (capability imports), `:250-251,353,368` (imports), `:1199` (`connectorTarget`), `:1304-1311` (`webHostMessaging`, `webHostWhatsApp`, `hostWhatsAppPort`), `:1313-1326` (registry with messaging+whatsapp), `:2839,3502,3598` (`connectors` passed to views), `:3237` (Marketplace apps CTA).
- `web-messaging-connector.ts` (all), `web-whatsapp-connector.ts` (all, `:29-71`), `web-workflows.ts:345-357` (discord/telegram/slack lists for the workflow editor).

#### 1l. Workflow editor node pickers (trigger/output nodes for these apps)
- `packages/ui/src/features/workflows/WorkflowTriggerNode.tsx:24,29,30` (imports), `:32` (type), `:52-54` (picker options discord/telegram/slack), `:63-65` (`TRIGGER_TYPES`), `:68` (`HOST_TYPES`), `:72-74` (defaults), `:268-275` (rows).
- `packages/ui/src/features/workflows/WorkflowOutputNode.tsx:7,23,24` (imports), `:26` (type), `:33-35` (picker options), `:43-45` (`TARGET_TYPES`), `:49` (`HOST_TARGETS`), `:53-55` (defaults), `:190-197` (rows); generic bridge-place target `channel`: `:29`, place chooser `workflow-setting-rows.tsx:270-273` (platform marks incl. whatsapp).
- `packages/ui/src/features/workflows/WorkflowCanvas.tsx:344-345` (`HOST_TRIGGERS`, `HOST_OUTPUTS`), `workflow-discord-parts.tsx`, `workflow-slack-parts.tsx`, `workflow-telegram-parts.tsx` (whole files), `workflow-model.ts:53,60,65,103-105` (types), `workflow-file-text.ts:28-30` (export labels).
- Feature gating that already exists: `src/renderer/src/features/workflows/WorkflowsCanvas.tsx:228-230` (a platform trigger/output is offered only if admin AND `workflows.<platform>().length > 0`), `:235-240` (added to `triggers`/`outputs`), `:138-145` (getters); `workflows-controller.ts:154-156,535-542,860-862`; `workflows-port.ts:53-55,223-262` (data from `messaging.getDiscordOverview`, `routineResults.options`); `:119-120` (capability `workflows-chats-v1`). The `channel` output is offered only if `workflows.places().length>0` (`WorkflowsCanvas.tsx:232`). So with no connection the pickers are already empty; stored workflows that use them still render.
- Stories: `src/renderer/stories/workflow-story-data.tsx`, `workflow-story-host.tsx`.

#### 1m. Mobile app (separate app, `apps/mobile`)
- `apps/mobile/src/app/(app)/server-settings/{_layout.tsx,whatsapp-contact.tsx,whatsapp-group.tsx,whatsapp-link.tsx}`; `src/features/servers/{components/connector-logo.tsx,components/messaging-connector-page.tsx,components/whatsapp-connector-page.tsx,model/connectors.ts (MOBILE_CONNECTOR_IDS :4),model/use-connector-rows.ts,model/use-server-connectors.ts,screens/server-connector-screen.tsx,screens/server-whatsapp-*.tsx}`; `src/features/workflows/{components/workflow-chat-fields.tsx,workflow-discord-fields.tsx,workflow-kind-tile.tsx,model/workflow-chats.ts,workflow-steps.ts,screens/workflow-step-screen.tsx,workflow-trigger-screen.tsx}`; `src/features/marketplace/model/{marketplace-listings.ts,plugin-catalog.generated.ts}`; `src/features/settings/screens/support-settings-screen.tsx`; `src/features/chat/components/chat-composer.tsx`, `screens/turn-thinking-screen.tsx`; `src/features/workspace/context/{host-request-actions.ts,mobile-workspace-context.tsx}`, `model/workspace-types.ts`. Line numbers not verified (out of desktop scope; decide whether T14 covers mobile).

### 2.2 Agent side

#### 2a. Tool registration
- Definitions: `src/backend/messaging/messaging-tools.ts:114` `MESSAGING_TOOL_DEFINITIONS`: `messaging_remember` (`:116`), `messaging_forget_memory` (`:122`), `messaging_history` (`:128`), `messaging_list_places` (`:137`), `messaging_post` (`:143`; description names Slack/Discord/Telegram/WhatsApp, embeds Discord-only).
- Registered into the openbot namespace: `src/backend/openbot-tools.ts:73` (import), `:282` (`...MESSAGING_TOOL_DEFINITIONS` inside `ALL_OPENBOT_TOOL_DEFINITIONS`, declared `:280`); filtered only by `withoutCentralTools` at `:876-877` (`OPENBOT_TOOL_DEFINITIONS`), `:879-890` (`OPENBOT_DYNAMIC_TOOLS`). `messaging_*` are NOT in the central-only list (`src/backend/central-tools.ts:9-19`), so they stay registered.
- Catalog: `src/backend/agent/tool-catalog.ts:14` (`BUILTIN_TOOL_CATALOG` from `OPENBOT_DYNAMIC_TOOLS`), `:24` (`DIRECT_NAMES`: no messaging tool is direct, so they are reachable only through `tool_search`/`tool_describe`/`tool_call`), `:76` (`catalogFor`), `:116-141` (`toolDefinitions`), `:208` (`visibleToolDefinitions`), `:239` (`withCatalogTools` adds catalog tools to provider namespaces/MCP bridge), `:468` (`resolveDeferredTool`), `:498-512` (search). The tool search description embeds the catalog names (`:121`), so `openbot.messaging_*` names are listed to the model there.
- Marketplace app tool: `src/backend/openbot-tools.ts:275-278` `MARKETPLACE_APP_IDS` = plugin slugs + `CONNECTOR_IDS` (so `suggest_marketplace_app app=slack|discord|telegram|whatsapp` is valid); tool `:766` (description names Slack).
- Workflow tool schemas with these platforms: `src/backend/workflows/workflow-tools.ts:8,15,17` (imports), `:406-408` (`TRIGGER_EVENTS` discord/telegram/slack, `checkTriggerEvent`), `packages/contracts/src/ipc-workflow-nodes.ts:52` (`CHAT_APPS`), `:62,108-110,121`.
- Provider-specific registration: all providers get the same catalog through `visibleDynamicTools`/`withCatalogTools` (`tool-catalog.ts:208-239`); no provider-specific messaging registration found.
- Other tool lists that name them: `src/backend/agent/turn-lifecycle.ts:3568-3572` (`NARRATION_KEEPING_TOOLS`), `openbot-tool-router.ts:1008` (`correctableTool` includes `messaging_post`).

#### 2b. Call-by-name path (dispatcher)
- Router: `src/backend/agent/openbot-tool-router.ts`. `tool_call` is resolved at `:731-755` (`resolveDeferredTool`), then the only gate is the central one: `:732` (`centralToolRefusal` on the `openbot.` name), `:759` (before handling), `:1832` (inside `#handleOpenBotTool`). No gate exists for `messaging_*`.
- Dispatch: `:1893-1916` `isMessagingOutboundCall(...)` (`messaging_list_places`, `messaging_post`, and `messaging_history` with connection+place) -> `MessagingThreads.outboundTool` (`src/backend/messaging/messaging-threads.ts:405`); `:1917-1921` other `messaging_*` -> `MessagingThreads.tool` (`messaging-threads.ts:543`), refused unless the turn is a linked external-chat turn.
- Effect if a hidden tool is called anyway: with no enabled connection `messaging_list_places` returns an empty list and `messaging_post` fails on "no connection" (`messaging-threads.ts:423-433`: "No enabled connection has that id" at `:433`); `messaging_remember/forget/history` fail with "Messaging tools work only in a turn that answers an external chat message" (`router:1920`). So call-by-name is harmless without a connection but is NOT refused by a gate; with an existing enabled WhatsApp connection it would post. A gate would go next to `:759` and `:1832` (same pattern as `centralToolRefusal`).
- `suggest_marketplace_app` branch: `router:2430-2510` (`MARKETPLACE_APP_IDS` check `:2433`, reads `messaging.store.connections()` `:2463-2466`, texts naming `messaging_post`/`messaging_list_places` `:2476,2482,2492`); `show_setting` text naming Telegram/Slack `:2521`.
- Router guards keyed on "this thread is an external chat" (inert when no link exists): `:1182,1214,1291,1975,2295,2653,2854,2953,3068`; mailbox return path `:3596-3597,3644-3656`.

#### 2c. Workflow tools / workflow engine
- `src/backend/workflows/workflows.ts:81-99,121-133` (imports of `*-matching`), `:321-331` (deps `discordSend/telegramSend/slackSend`), `:395-397` (`receiveDiscord/Telegram/Slack`), `:905-968` (send plans), `:1117-1130` (resume output), `:1224-1233` (output dispatch), `:1811-1850` (mention -> run). Channel output uses `connectionOn`/`post` (`:309,822,917,928`).
- `src/backend/workflows/{discord,slack,telegram}-matching.ts` (whole files).
- Wiring: `src/main/application-services.ts:2380-2385` (deps: `connectionOn`, `post`, `discordSend`, `telegramSend`, `slackSend` from `service.messaging`), `:2410-2443` (mention handlers `setMentionHandler`, `setTelegramMentionHandler`, `setSlackMentionHandler` -> `workflowRuntime.receive*`).
- Contracts: `packages/contracts/src/ipc-workflows.ts:44-46` (`WORKFLOW_TRIGGER_TYPES`), `:55-57` (`WORKFLOW_OUTPUT_TARGETS`), `:641-643` (`WORKFLOW_RUN_SOURCES`); `ipc-workflow-discord.ts:1`, `ipc-workflow-slack.ts:1`, `ipc-workflow-telegram.ts:1` (events), `ipc-workflow-trigger-fields.ts:61,68,74,88-90`.
- Routine results delivery to a bridge place: `src/backend/routine-results/routine-results.ts:3,35-41`, `routine-result-store.ts:2,277`; wiring `application-services.ts:2496-2500`; IPC `src/main/ipc` (`routineResultIpcHandlers`, `index.ts:1013`); Team API `src/main/team-api/route-routine-results.ts:9-11,37-38` + `packages/contracts/src/team-protocol/routine-results-whatsapp-v1.ts:5`, `routine-results-v1.ts:14-26`.

#### 2d. IPC and Team API routes a remote client could call
- Desktop IPC group `messaging`: `packages/contracts/src/ipc-endpoints.ts:1093-1196` (Slack/Discord/Telegram/WhatsApp overview, connect, disconnect, reconnect, enable, orchestrator, Discord access/roles, WhatsApp link/groups/senders/own number/working message/status reactions, plus `host*` remote variants); types `packages/contracts/src/ipc-messaging.ts` (whole file; `:7,9`) and `ipc-routine-results.ts`.
- Preload bridge: `src/preload/index.ts:1218-1278` (`messaging: bridgeGroup(...)`), decoders `src/preload/messaging-decoding.ts` (whole file; `:30-56`), imports `index.ts:315-322`.
- Main handlers: `src/main/ipc/messaging-handlers.ts:151` (`messagingIpcHandlers`), `:190` (group object), `:181` (opens external URL), `src/main/ipc/messaging-inputs.ts` (validators); mounted `src/main/index.ts:1063-1068`.
- Team API (all `POST`; each route calls `requireAdmin(member)`: `route-connectors.ts:22`, `route-discord-access.ts:20`, `route-whatsapp-connector.ts:40`, `route-whatsapp-working-message.ts:23`, `route-whatsapp-status-reactions.ts:23`): `src/main/team-api-server.ts:1197` `routeConnectors` (`src/main/team-api/route-connectors.ts:10,19-20`; messaging cases `:39-90`; file also serves GitHub), `:1198` `routeDiscordAccess` (`route-discord-access.ts:12-27`), `:1199` `routeWhatsAppConnector` (`route-whatsapp-connector.ts:32-68`), `:1200` `routeWhatsAppWorkingMessage`, `:1201` `routeWhatsAppStatusReactions`; imports `:413,421,498-500`.
- Capability advertisement: `team-api-server.ts:2698-2702` (all true iff `options.connectors !== undefined`), `:2421,2844` (routine results WhatsApp), option wired `application-services.ts:3177` `connectors: { github, messaging }` (single chokepoint to stop advertising/serving the bridge routes; GitHub shares the object); dependencies type `src/main/team-api/dependencies.ts:225-257`; `PASSIVE_ROUTES` set of read-only routes a client-use token may call (`src/main/team-api/client-use.ts:108`, bridge members `:150-154`: Discord access, WhatsApp overview/link state/working messages/status reactions; imports `:45,98-100`).
- Wire contracts: `packages/contracts/src/team-protocol/connectors-v1.ts:15,17-30,49-` (routes `/v1/admin/connectors/messaging/*`, shared with GitHub), `discord-access-v1.ts:3`, `whatsapp-connector-v1.ts:14`, `whatsapp-working-message-v1.ts:3`, `whatsapp-status-reactions-v1.ts:3`, `routine-results-whatsapp-v1.ts:5`; registration `current.ts:89,100,187,250-252,361,371,490-492,608,627,689,735,773,795`; `optional-routes.ts:60,70,168-170,226,261,318-320`; `side-routes.ts:20,36,117-118`; fixtures `team-protocol/fixtures/v9|v10/*.json`.
- Team client: `packages/team-client/src/team-admin-requests.ts:2216` (forward install), `:2253-2290` (Discord access), `:2294-2440` (WhatsApp), `remote-peer.ts:1631`; `src/main/remote-server-http.ts:118`, `team-webrtc-client-transport.ts:563`, `team-webrtc-host-peer.ts:44,842` (flags `routineResultsWhatsApp`).
- Local-server marketplace proxy allow-list for connect start: `src/main/local-servers/local-servers.ts:137`.

### 2.3 Guidance that points agents to the feature
- Bundled skills: none found (searched: `git grep -il slack|discord|telegram|whatsapp` over `marketplace` (excluding plugin-catalog), `resources` (excluding plugin-catalog), `resources/managed-skills`, `.agents/skills`, `skills-lock.json`; only `.agents/skills/{openpanel,prototype,release-upgrade-safety,signal-deploy}/SKILL.md` match, and those are repo-dev skills, not shipped to agents).
- System prompt / developer instructions: `src/backend/agent/prompts.ts` and `setting-links.ts`: none found (no platform names). `src/backend/agent/developer-instructions.ts:537` mentions "an external chat" inside the acknowledge_request text (generic wording, no platform name).
- Tool guidance: `src/backend/agent/tool-guidance.ts:14` (`["schedule","github","discord","telegram","slack"]` workflow trigger list), `:146` (workflow field guide: discord|telegram|slack triggers/outputs, `openbot.messaging_list_places`), `:182-185` (messaging_remember/forget/history guidance), `:186-188` (list_places/post guidance).
- Tool descriptions: `messaging-tools.ts:116-146` (esp. `:129,144`), `openbot-tools.ts:766-768` (names Slack as example), `src/backend/browser-tools.ts:326` (request_vault_item: "Not in a Slack, Discord or Telegram chat"), `openbot-tools.ts:718,740` (external chat caveats).
- Turn/prompt text for bridge turns: `src/backend/messaging/messaging-prompt.ts:29-32` (platform words), `:35-38` (mention guidance), `:45-115` (prompt text; whole file), `src/backend/agent/delivery-content.ts:21,97-99,122,221,472-482` (run labels, `EXTERNAL_CHAT_ANSWER`), `src/backend/agent/attention-registry.ts:202-205,223,231,469-470,516-517,545-546,1246-1247,1298,1585,1631-1633,1767-1777,1840-1850,1920,1988` (refusals phrased for "Slack, Discord, Telegram or WhatsApp"), `router:1187,1216,1920,1979,2299,2476-2492,2521`.
- Orchestrator agent instruction text (created per connection; the profile `description` is the agent's instruction): `src/backend/messaging/slack/slack-orchestrator.ts:4,30-36`, `discord/discord-orchestrator.ts:4,31-37`, `telegram/telegram-orchestrator.ts:4,31-37`, `whatsapp/whatsapp-orchestrator.ts:4,31-37` (also `*OrchestratorMemories`); used `messaging-service.ts:45,87,91,95,576,867`.
- Catalog names reach a prompt only for antigravity: `src/backend/agent/thread-lifecycle.ts:1194` (`toolCatalogNames`, `tool-catalog.ts:204`) lists every `openbot.*` tool incl. `messaging_*`; other providers see them through `tool_search` results.
- i18n source strings used as agent/system text: `packages/i18n/src/messages/en/status/messaging.ts` (30 lines), `error/messaging.ts` (20), `error/workflow.ts` (6), `workflow.ts` (49), `messaging.ts` (10), `connector.ts` (352), `marketplace.ts` (6), `sitePage.ts` (7), `error/agent.ts` (1), `error/team.ts` (1), `error/import.ts` (1), mobile `mobile/{server,workflow,marketplace,settings}.ts`; same file names exist in every language folder (`ar de es fr he it ja ko nl pl pt ru tr zh`). `sourceText("error.messaging.*")` used at `application-services.ts:883,918,946,954`; `sourceText("status.messaging.*")` at `acp-flavor.ts:264` (unrelated approve label) and `messaging-service.ts:602`.
- Docs (not agent-facing): `docs/messaging.md`, `docs/architecture/channels-and-messaging.md:789-801,953-955`, `docs/architecture/integrations.md:504`.

### 2.4 Background work (starts at launch or from stored config)
- Messaging service start: `src/main/application-services.ts:2532` calls `createMessagingServices` (`:800-984`); `:971` `void runCauseEffect(messaging.start())` at launch; teardown `:974` (order `:598`, `:600`). `MessagingService.start` (`src/backend/messaging/messaging-service.ts:249`) registers listeners, history prune loop (`:255-259`, interval `HISTORY_PRUNE_INTERVAL` = 1 hour at `:175`, runs even with no connections), `setContextSource/OwnerPostSource/HistorySource/Outbound` on `MessagingThreads` (`:274-291`), then `:295-299` starts every STORED connection with `enabled=true` via `#startConnection` (`:1082`). With no stored enabled connection nothing connects; the prune loop and listeners still run.
- WhatsApp (local; no central dependency found in the wiring, end-to-end unverified): `application-services.ts:844-848` `new WhatsAppRuntime({ root: userData/whatsapp, createSocket: makeWASocket })` (always constructed, no socket until a connection is enabled or a link is started); socket opened by `src/backend/messaging/whatsapp/whatsapp-session.ts:348` through `WhatsAppRuntime.open` (`whatsapp-runtime.ts:85`); fetches the WA Web version (`whatsapp-session.ts:193,513`). Imports `application-services.ts:58-59`, `:110-111`. Stopped by `messaging.stop` (`messaging-service.ts` `stop`, `#whatsappRuntime?.closeAll()`).
- Slack / Discord / Telegram transports: `slack/slack-events-transport.ts:43`, `discord/discord-transport.ts:36`, `telegram/telegram-transport.ts:49`, `telegram/telegram-driver.ts:82`, `messaging-service.ts:894,973` (Telegram link lease) each call `SignalIngress.acquire(platform)` (`src/main/signal-ingress.ts:224`). `SignalIngress` constructed `application-services.ts:820-839`; socket only if `CENTRAL_SERVICES_AVAILABLE` (`signal-ingress.ts:217`). Route tickets: `central-auth-manager.ts:777-780` (`issueSlackRoute`), `:812` (Discord), `:847` (Telegram), `:862` (Telegram link), `:792,827,884` (unlink). Dead in this build; the code is still reachable.
- `signalIngress.reconnect()` at launch/identity changes: `application-services.ts:2688` (unconditional call; no-ops when central off), `:3829,3841` (publish/unpublish local server); power resume `src/main/index.ts:1709,1846` (`messaging.resume()`).
- Dev-only Slack callback server: `application-services.ts:843,975-981`, `src/main/slack-dev-callback-server.ts:12`.
- IPC listeners at launch: `src/main/index.ts:1063-1068` (messaging IPC handlers), deep-link handling `:1338-1340`.
- Webhook routes: none for bridges in the desktop app. The generic webhook route/relay (`application-services.ts:2689-2732`, `WebhookRelay`, `HostEventsService`) belongs to routines/workflows and shares the socket (see 6). Server side webhooks for bridges live in `remote/api/src/{discord-events,discord-gateway,discord-api,telegram,signal-service,ingress-queue}.ts` and `apps/auth-api/src/routes/v2/{slack,discord}/*`, `.../remote/hosts/$hostId/{slack,discord,telegram}-*.ts`, `.../remote/{slack,discord,telegram}-route/*`, `apps/auth-api/src/server/{slack-app,discord-app}.ts`, `apps/auth-api/src/routes/{slack,discord}/connect.tsx`, `apps/auth-api/migrations/00{25,26,29}_*.sql`, `apps/slack-app/*/manifest.json` (hosted services, not part of the desktop runtime).
- Agent-side background effects: `src/backend/agent-service.ts:1659` (MessagingThreads built unconditionally), `:1205-1208,1414,1417,5169,7038,7306` (messaging lane, event routing); `drain-scheduler.ts` messaging lane (`:134,151,170,193,228,267,294-358,445,704,780-792,852-862,956,974,1103-1111,1301,1350,1397,1454,1498`); `turn-lifecycle.ts:273,702,1303,2456,2589`; `agent-removal.ts:222-223,256`; `mailbox-store.ts:268,484,992,996,2170,2189`. Inert while there are no links.
- Hosted-server idle accounting: `application-services.ts:4158` (`messaging.hasLiveConnection()`).
- No pollers found (searched `setInterval|Schedule.spaced` in `src/backend/messaging`: only the history prune loop `messaging-service.ts:255-259`; transport reconnect timers inside the transports: unverified in detail).

### 2.5 Stored data the feature owns
- SQLite tables (migrations in `src/backend/migrations/`): `projection_messaging_connections` (`0025-messaging.ts:18`), `projection_messaging_threads` (`:32`), index `messaging_threads_agent` (`:46`); `projection_messaging_memories` (`0036-messaging-memory.ts:12`); `projection_messaging_allowed_roles` (`0044-messaging-allowed-roles.ts:9`); `projection_messaging_allowed_senders` (`0051-messaging-allowed-senders.ts:10`); `projection_messaging_pings` (`0059-messaging-pings.ts:10`); `projection_messaging_history` (`0062-messaging-history.ts:13`, indexes `:27,29,31`); `routine_result_destinations` and `routine_result_deliveries` (`0037-routine-results.ts:24,33`, FK `:26` to connections); `workflow_output_deliveries` (`0046-workflows.ts:187`, comment `:41`, FK `:189` to connections). `workflow_runs.source` CHECK widened for discord/telegram/slack: `0050-discord-workflows.ts:27`, `0052-telegram-workflows.ts:27`, `0053-slack-workflows.ts:27`. Registry `registry.ts:18,29,37,43-46,52,55`. Schema snapshots: `src/backend/openbot-database-schema-history.json`, `src/backend/released-schemas/releases.json`. Store code: `messaging-store.ts`, `messaging-memory-store.ts`, `messaging-history-store.ts`. Migration tests list these tables in many `*-migration.test.ts` files (e.g. `agent-thread-migration.test.ts:116-123`).
- Files under userData: `openbot-messaging-credentials-v1.json` (`application-services.ts:548`, bot tokens/keys, encrypted with `secretCipher`, store `src/main/messaging-credential-store.ts`); `openbot-messaging-status-v1.json` (`:873`); `openbot-ingress-queue-key-v1.json` (`:549`, shared with webhooks/GitHub ingress queue); `whatsapp/` dir (`:845`, per-connection SQLite `WhatsAppAuthStore` via `packages/whatsapp/src/auth-store.ts:4,67`, path `whatsapp-runtime.ts:52`); `messaging-downloads/` (`:872`).
- Vault entries: none found (messaging keys use `MessagingCredentialStore`, not the vault; searched `src/backend/messaging` for vault).
- Browser storage (web client): localStorage keys prefix `openbot:messaging-install:` (`packages/contracts/src/web-messaging-install.ts:11`), BroadcastChannel `openbot:messaging-install` (`:4`), TTL `:6`.
- Settings keys / preferences: none found (searched `src/main` and `src/renderer/src` preference stores for platform names).
- Sidebar layout: section "Integrations" plus agent assignments (see 1a); orchestrator agents created per connection (`messaging-service.ts` via `agents.createAgentProfile`, wiring `application-services.ts:859-860`).
- Analytics enum: `src/renderer/src/analytics.ts:274,584`.

### 2.6 Shared code the feature uses that other features also use (hiding must not break them)
- `SignalIngress` socket is shared with generic webhooks (`acquireWebhooks` `signal-ingress.ts:238`, `webhookRoute` ticket) and the GitHub relay (`acquireGitHub` `:251`; `application-services.ts:2526,2688,2732`, `github-relay.ts`). Do not remove the class; only stop the platform holders (`acquire` `:224`). Socket also needs `INGRESS_QUEUE_KEY_FILE`.
- `CONNECTOR_IDS` / connector registry / `CONNECTORS_CAPABILITY` are shared with github, onepassword, bitwarden, protonpass: `marketplace-suggestion-events.ts:6-15`, `packages/ui/src/features/connectors/connectors.ts:15-24`, `connector-registry.ts:35-52,72-90`, `connectors-context.tsx:76-114`, `connector-catalog.tsx`, `ConnectorDetailPanel.tsx`, `marketplace-model.ts:83-92`, `MarketplaceAppPage.tsx:581-605`, `openbot-tools.ts:275-278`, Team API `route-connectors.ts` (GitHub cases `:29-37`) and `application-services.ts:3177` (`connectors: { github, messaging }`). Hide by filtering the four ids, not by removing the registry.
- `downloadDiscordAttachment` is used by the GitHub REST client: `application-services.ts:2313`, `src/main/github-rest.ts:14,101` (also imports `MessagingAdapterError`).
- Workflow engine, runs, `workflow_runs` table, `connectionOn/post` deps are shared with manual/schedule/webhook/github/notify/file/chat-channel flows.
- Routines: routine settings and run history are shared; only the result-destination part is bridge-only (`AgentRoutinesSettings.tsx:1194-1201`, `RoutineResultDestinationField.tsx`, `routine-results/*`).
- Agent core shared: `MessagingThreads` is built in `agent-service.ts:1659` and is hooked into mailbox lanes, drain scheduler, turn lifecycle, agent removal, attention registry (see 4). `QUIET_ANSWER` from `messaging-prompt.ts` is imported by `delivery-content.ts:21` (shared).
- `IntegrationLayout`, `ChannelParts.tsx` and `slack-integration.css` styles are shared by other integration panels (GitHub/1Password/Bitwarden panels in `packages/ui/src/features/settings/`); do not delete.
- `isMessagingOutboundCall` and `MESSAGING_TOOL_DEFINITIONS` live beside `CHANNEL_TOOL_DEFINITIONS` (OpenBot channels, `src/backend/channel-tools.ts`, out of scope): do not filter by the substring "channel".
- Marketplace suggestion card pipeline (`marketplaceSuggestionItemType`, `MarketplaceSuggestionChatCard`) also serves non-bridge plugins and GitHub.
- Deep-link router `src/main/deep-link-router.ts` also parses invite, plugin, agent-template, marketplace and mcp-auth links (`:6-13,58-61`); `parseSlackUrl` (`:64-82`) is the only bridge part.
- `packages/whatsapp` is used only by the messaging layer (`application-services.ts:58-59`, `electron.vite.config.ts:39`, `package.json:610`, `knip.config.ts:115`); `packages/contracts`, `packages/brand/src/connector-mark-shape.ts`, `packages/logging/src/index.ts`, `packages/team-client` only reference the names.
- Test/tooling that will break if code is deleted (not if only hidden): `package.json:128,244,323-325,340,391,438,467-472` scripts and the `scripts/messaging-*-e2e.ts`, `scripts/workflow-{discord,slack,telegram}-e2e.ts`, `scripts/whatsapp-*.ts`, `scripts/signal-security-e2e.ts`, `scripts/dev-slack-tunnels.ts`; release announcement scripts `scripts/discord-*-announcement.ts` and `.github/workflows/*` only post to a Discord webhook (release tooling, not the product bridge).

## 3. Hosted sites (`openbot.site`)

Repo: `<repo>` (the `eng-342` worktree), branch `eng-347-t14-hide-non-dev-features` at `72a76f7a`. All paths relative to the repo root. Every line number was read in the file at this commit. Read-only work, nothing in the repo was changed.

Flag facts (read in code):
- `src/main/central-services-policy.ts:1` `CENTRAL_SERVICES_AVAILABLE = false`.
- `src/main/account-service-access.ts:59-61` with the flag off, `createCentralAuthManager` returns a `LocalAccountManager`.
- `LocalAccountManager` (`src/main/local-account-manager.ts:72-85`) has a fetch stub that counts the call and rejects with `LocalOnlyError`; `hostSiteCredential()` returns `null` (`:130`). So any site request that reaches `requestAuthorized` fails locally, with no network.
- Renderer mirror: `src/renderer/src/central-services.ts:14-16` `centralServicesOff(appInfo)` (unknown = off), fed by `src/main/ipc/app-handlers.ts:160` (`centralServicesUnavailable: true`).

Legend: HIDDEN-BY-FLAG = not shown or refused today only because `CENTRAL_SERVICES_AVAILABLE` is false (it would return if the flag were true; T14 needs its own rule). FAILS-LOCALLY = reachable, runs code, ends in a local-only error with no network. REACHABLE = active today and not affected by the flag.

---

### 3.1 UI entry points

#### Server Settings modal (the only place Sites appears)
- `src/renderer/src/features/servers/ServerSettingsModal.tsx:269` nav item `{ value: "sites", icon: Globe2, group: "server.settings.group.agents" }` (between `routines` and `members`). Only nav entry for Sites. No other tab of this modal mentions sites (`SECTION_ROWS` at `:223-255` has no `sites` key).
- `ServerSettingsModal.tsx:190` `"sites"` in the `ServerSettingsSection` union; `:211` title/description keys (`server.settings.hostedSitesTitle` = "Sites", `server.settings.hostedSitesDescription` = "The static sites that agents on this server published to openbot.site").
- `ServerSettingsModal.tsx:281` `CENTRAL_ONLY_SECTIONS = {members, roles, audit, desktop, sites}`.
- `ServerSettingsModal.tsx:406-407` `sectionSupported`: returns false for any `CENTRAL_ONLY_SECTIONS` item when `props.centralServicesUnavailable === true`. `:428-429` otherwise `Boolean(props.hostedSites)`.
- `ServerSettingsModal.tsx:454-462` `matchingSections`/`navSections` only list sections for which `sectionSupported` is true, so the tab and its search hit are both removed. Condition today: HIDDEN-BY-FLAG on the desktop.
- `ServerSettingsModal.tsx:504-520` `createSettingsHostedSitesStore(...)` is created for every modal, loads only while `section() === "sites"` (`:519`). No launch-time poll.
- `ServerSettingsModal.tsx:632` `value === "sites"` accepted by the tabs `onChange`.
- `ServerSettingsModal.tsx:846-857` `<Show when={props.hostedSites}>` mounts `<Tabs.Content value="sites">` with `<SettingsHostedSitesTab ... available canDelete={serverRoleCanAdminister(...)}>`. This panel is NOT behind the central flag, only behind the prop. A request for `initialSection="sites"` is not filtered either (`availableInitialSection`, `:361-362`, only special-cases `updates`). Nothing calls it with "sites" today (every `openServerSettings` caller found passes `providers`, `browser-profiles`, `general`, `members`).
- Where the prop comes from (condition for the panel to exist):
  - `src/renderer/src/WorkspaceOverlays.tsx:753-761` `hostedSites={ serverSupportsCapability(server(), "hosted-sites-v1") ? { api: appPort().hostedSites, onOpenSite: openUrl, trackDelete } : undefined }`. `serverSupportsCapability` returns true for a local (non-remote) server (`src/renderer/src/features/servers/server-capabilities.ts:176`), so the prop is set for the local server.
  - `WorkspaceOverlays.tsx:699` passes `centralServicesUnavailable={centralOff()}` into the modal (this is the only caller that sets it).
  - `WorkspaceOverlays.tsx:828-837` `trackHostedSiteDelete` (analytics `hosted_site_action`, entry_point `settings`).
- Tab body: `packages/ui/src/features/settings/SettingsHostedSitesTab.tsx` (whole file; title `:34`, empty-state text "Ask an agent to publish one" at `:53`, rows `:55-112`, delete dialog `:118-121`). Store `packages/ui/src/features/settings/stores/hosted-sites-store.ts` (list at `:48-50`, delete at `:124`). CSS `packages/ui/src/features/settings/settings-hosted-sites.css`, imported at `src/renderer/src/styles.css:69`. Package exports `packages/ui/package.json:304,312,484`.
- Web client: `src/renderer/src/features/web-client/WebWorkspace.tsx:3231` renders the same modal and does NOT pass `centralServicesUnavailable` (grep of `src/renderer/src/features/web-client` finds no central flag). `:3281-3288` passes `hostedSites` when `workspace.state.capabilities.includes(HOSTED_SITES_CAPABILITY)`; `:1457-1462` `hostedSiteCalls` (list/delete over Team API); imports at `:77,111,131,284`. So the Sites tab is REACHABLE in the web client whenever the connected host advertises `hosted-sites-v1` (unverified whether the E6 build serves the web client at all; it needs a remote host connection).

#### Other UI surfaces
- Chat marker for site events (not an entry point, renders stored/imported events): `src/renderer/src/app-message-projection.ts:129-130` (`hostedSiteConversationEvent`), `:538-548` builds `kind: "hosted-site"` marker; `src/renderer/src/features/conversation/hosted-site-timeline.ts:5-22` collapses operations; used at `src/renderer/src/features/conversation/stores/scroll-store.ts:26,155`. `packages/ui/src/features/conversation/ChatActionMarker.tsx:54,136,533-534,753-790` (`HostedSiteTarget`, button "Open site {name}" only when `onOpenHostedSite` is set), `:1086-1090` and `:1173-1174` labels. `packages/ui/src/data.ts:128-130` marker type.
  - The "open site" button is HIDDEN-BY-FLAG: `src/renderer/src/features/conversation/ConversationTimeline.tsx:1061-1064` `onOpenHostedSite={hostedSiteOpener(centralOff(), ...)}`; `src/renderer/src/central-services.ts:22-24` returns `undefined` when off. `packages/ui/src/features/conversation/threads/AgentThreadView.tsx:871,895` render `ChatActionMarker` without `onOpenHostedSite` (no opener at all). The marker text itself (name, "Published site") still shows for a stored event.
  - Read-state treats site events as system items: `src/renderer/src/features/conversation/conversation-read-state.ts:28`.
- Permission copy that mentions publishing sites (text only, no control): `packages/i18n/src/messages/en/agentSettings.ts:156` (`agentSettings.runtime.askNote`), `:201` (`agentSettings.fullAccess.noApproval`); `packages/i18n/src/messages/en/app.ts:93,95` (`app.standingApproval.description`, `...Unnamed`).
- i18n keys owned by the feature (en): `packages/i18n/src/messages/en/settings.ts:558-575` (`settings.hostedSites.*`), `server.ts:198-199`, `chat.ts:147,202-212` (`chat.marker.openSite`, `chat.marker.site.*`), `error/site.ts` (whole file, 40 lines), `error/team.ts:167-169` (`error.team.hostedSites*`, `hostedSiteNotFound`), `dialog.ts:4` (`dialog.chooseSiteDirectory`), `mobile/server.ts:172,1822-1824`. Same keys exist in the 14 other locales under `packages/i18n/src/messages/<locale>/`. (`sitePage.ts` is the auth-api website, unrelated except `sitePage.report.*` for reporting an openbot.site address.)
- Sidebar / page rail / More menu, app Settings tabs and rows (`settings-tabs.ts`), onboarding, notification code, agent settings panel (`AgentSettingsPanel`), Marketplace UI, command palette / global search (`global-search-sources.ts`), setting links (`setting-link-targets.ts`, `src/backend/agent/setting-links.ts`), deep links (`src/main/deep-link-router.ts`): none found (searched: `site`, `Site`, `sites`, `hosted-site`, `openbot.site` in `src/renderer/src` excluding `preview/`, `packages/ui/src`, `src/main/deep-link-router.ts`, `src/backend/agent/setting-links.ts`; the only hits are the files above).
- "Publish" buttons on html previews or files: none found (searched `publish` in `src/renderer/src` and `packages/ui/src`; the only publish UIs are agent-template publishing, `PublishAgentDialog.tsx`, and server publishing, both different features). `html_render` / html preview code has no site reference.
- Dev-only mock data (not shipped UI): `src/renderer/src/preview/mock-openbot.ts:1705-1720`, `src/renderer/src/preview/fixtures.ts:2005-2030`, stories `src/renderer/stories/ChatActionMarker.stories.tsx:490-491`, `Conversation.stories.tsx:2268-2269`, `ServerSettingsModal.stories.tsx`, `ComposerEditor.stories.tsx`.

### 3.2 Agent side

#### Registration and listing (HIDDEN-BY-FLAG)
- `src/backend/openbot-tools.ts:291-325` definitions `list_sites` (`:292`), `publish_site` (`:298`), `replace_site` (`:309`), `delete_site` (`:321`) inside `ALL_OPENBOT_TOOL_DEFINITIONS` (`:280`).
- `src/backend/openbot-tools.ts:876-877` `OPENBOT_TOOL_DEFINITIONS = withoutCentralTools(ALL_OPENBOT_TOOL_DEFINITIONS)`; `:879-890` `OPENBOT_DYNAMIC_TOOLS` is built from the filtered list. So the four tools are not advertised, are not in `tool_search` / `tool_describe` results, and not in the Pi MCP server (`src/backend/pi-mcp.ts:10,51,133` use `OPENBOT_DYNAMIC_TOOLS`).
- `src/backend/central-tools.ts:9-19` `CENTRAL_ONLY_TOOL_NAMES` lists the four site tools (plus `send_feedback`, `withdraw_feedback`, `create_server_install_command`, two webhook routine tools); `:21-26` `withoutCentralTools`; `:28-35` `centralToolRefusal`. All driven by `CENTRAL_SERVICES_AVAILABLE`. There is no site-specific flag.
- `src/backend/agent/tool-catalog.ts:8,14,118` builds the catalog from the filtered `OPENBOT_DYNAMIC_TOOLS` / `OPENBOT_TOOL_DEFINITIONS`; no `site` string in the file. `src/backend/agent/thread-items.ts:391` looks up past calls in the same catalog (old site calls simply find no entry).

#### Call-by-name path (GATED, by the flag only)
All providers funnel dynamic calls into `OpenBotToolRouter.handle`, case `item/tool/call` (`src/backend/agent/openbot-tool-router.ts:685`). Other `item/tool/call` senders: `acp-client.ts:4431`, `claude-client.ts:2810`, `app-server-client.ts:580`, `muse-client.ts:507`, `pi-client.ts:1214`; live voice answers only `ask_agent` (`live-voice.ts:379-384`).
- `openbot-tool-router.ts:730-738` `tool_call` with `openbot.<name>`: `centralToolRefusal` runs before the deferred tool is resolved, replies with a failure and returns.
- `openbot-tool-router.ts:756-766` direct call, namespace `openbot`: `centralToolRefusal(params.tool)` runs before approval, coordinator, argument decoding or any side effect, and returns a failure ("not available in this build ... Do not call it again").
- `openbot-tool-router.ts:1832-1833` second refusal at the top of `#handleOpenBotTool` (defence in depth).
- Handlers that the refusal protects: `openbot-tool-router.ts:962-968` hosted-site mutation approval (`surfaceHostedSiteApproval`), `:2023-2027` `list_sites` and "Hosted site changes require user approval". These sit after the gate, so a called-by-name `publish_site` is refused before any approval card, upload, or network call. `src/backend/agent/openbot-tool-router-central.test.ts` and `src/backend/central-tools.test.ts` cover this (not read in detail).
- If the flag were flipped to true all of this reopens; it is the only gate. If T14 needs the sites hidden independently, the new rule must be added to `CENTRAL_ONLY_TOOL_NAMES`-style filtering and to `centralToolRefusal` (or a parallel check), because these three call sites (`:732`, `:759`, `:1832`) all go through `centralToolRefusal`.

#### IPC (renderer to main), REACHABLE but FAILS-LOCALLY
- Contract: `packages/contracts/src/ipc-endpoints.ts:1355-1360` group `hostedSites`: `hosted-sites:list` (scoped query), `hosted-sites:choose-directory`, `hosted-sites:publish`, `hosted-sites:replace`, `hosted-sites:delete` (scoped); `:2025` group key; `packages/contracts/src/ipc-desktop-apis.ts:54` `HostedSitesDesktopApi`; `packages/contracts/src/ipc-hosted-sites.ts:1-38` types; `packages/contracts/src/hosted-sites.ts` (187 lines: limits, MIME map, path checks, list parsers, host-id headers); `packages/contracts/src/ipc.ts:73` re-export; `packages/contracts/package.json:45`.
- Input parsers: `src/main/ipc/app-inputs.ts:529` `parsePublishHostedSite`, `:540` `parseReplaceHostedSite`, `:552` `parseDeleteHostedSite`.
- Handlers: `src/main/ipc/hosted-site-handlers.ts:42-91`; wired at `src/main/index.ts:926-931` (import `:103`, destructure `:791`). No `CENTRAL_SERVICES_AVAILABLE` check in this file or at the wiring (the flag appears in `ipc/account-handlers.ts`, `app-handlers.ts`, `team-handlers.ts` only).
  - `list` local `:56` and `delete` local `:79` call `HostedSiteDesktopService`, which calls `centralAuth.requestAuthorized` (`src/main/hosted-site-service.ts` `list` `:98`, `delete` `:134`, `listServerSites` `:147`, `deleteServerSite` `:159`); with `LocalAccountManager` that rejects with `LocalOnlyError` and counts the call, no network.
  - `publish` `:76`, `replace` `:77`: `src/main/hosted-site-service.ts` `upload` (`:204`) first reads and validates the chosen local directory (`prepareSite`), then requests a session, which fails locally. So a local directory walk can still happen before the failure.
  - `chooseDirectory` `:67-75` opens a native folder dialog; works with no central service.
  - remote `list`/`delete` (`:57-65`, `:80-88`) go to a remote server's Team API; `requireRemoteSupport` `:48-51`.
- Preload bridge: `src/preload/index.ts:1040-1046` (`hostedSites` group), decoders `src/preload/app-decoding.ts:712` `decodeHostedSite`, `:718` `decodeHostedSiteList`. Renderer app port: `src/renderer/src/app-port.ts:33`. Only `list` and `delete` have renderer callers (via the Sites tab); `publish`, `replace`, `chooseDirectory` have no renderer caller outside the preview mock.

#### Team API (what a remote or local-token client can call), REACHABLE but FAILS-LOCALLY
- Routes and codec: `packages/contracts/src/team-protocol/hosted-sites-v1.ts:14-40` (`HOSTED_SITES_CAPABILITY = "hosted-sites-v1"`, `POST /v1/hosted-sites/list`, `POST /v1/hosted-sites/delete`); registered in the optional-route codecs `packages/contracts/src/team-protocol/optional-routes.ts:87,242`; `packages/contracts/package.json:306`.
- Capability advertised: `packages/contracts/src/team-protocol/current.ts:118` (import), `:384` (list), `:600` `[HOSTED_SITES_CAPABILITY, ALL_BOOTSTRAP]`. Fixtures list it: `packages/contracts/src/team-protocol/fixtures/v10/baseline-capabilities.json:71`, `v9/client-capabilities.json:71`, `v9/host-compatibility.json:77`.
- Server side: `src/main/team-api/route-hosted-sites.ts:9-29` (list for any member, delete needs admin `:19`); mounted at `src/main/team-api-server.ts:1232` (import `:437`, capability const `:118`); `:2736` capability is advertised when `options.hostedSites !== undefined`. The option is always passed: `src/main/application-services.ts:3202` into the host service, `src/main/host-service.ts:152,493` forwards it. Types `src/main/team-api/dependencies.ts:308,637`; `src/main/team-api/client-use.ts:54,220` (list route is in the "client use" allowlist).
- Behaviour today: `HostedSiteDesktopService.listServerSites` (`src/main/hosted-site-service.ts:147-157`) calls `requireServerCredential()` first (`:183-187`); `LocalAccountManager.hostSiteCredential` is `null`, so the route answers HTTP 409 "This server is not registered with OpenBot, so it has no sites" (`route-hosted-sites.ts:26`). The route and the capability string are still active on the loopback Team API and the capability is still sent to clients.
- Client helpers: `packages/team-client/src/team-admin-requests.ts:346` (import), `:1339-1351` `listHostedSites`, `deleteHostedSite`.
- Site event marker capability: `packages/contracts/src/team-protocol/current.ts:536` `hosted-site-event-markers`; `v1.ts:15`; `provider-aware-codec.ts:48`; `src/main/team-api-server.ts:1911,1914,2078`; `src/main/team-api/request-helpers.ts:16,206,220-221`.

### 3.3 Guidance that points agents to the feature

- Bundled skill `openbot-site-hosting`: `resources/managed-skills/openbot-site-hosting/SKILL.md` (frontmatter `:2-3` says "Use when the user asks to host or manage a site on openbot.site"; tool list `:18-21`; rules `:12,23`). STATUS: REACHABLE, not gated. It is copied into every agent workspace (see 3.4) so providers that read `.agents/skills` / `.claude/skills` list it. It is also returned in the agent installed-skills list: `src/main/skill-marketplace-service.ts:267` (`listManagedSkillsForChat`, `src/main/managed-skill-service.ts:239-277`, `origin: "managed"`), consumed by `src/main/ipc/agent-handlers.ts:647`, `src/main/team-api/route-agents.ts:248`, `src/main/application-services.ts:2196,3592`, `src/main/analytics-inventory.ts:47`. It is treated as built-in in `packages/contracts/src/ipc-skills.ts:129-133` (`isBuiltInSkill` hard-codes `"openbot-site-hosting"`), `apps/mobile/src/features/agents/model/agent-skills-query.ts:9`. Composer picker badge "System": `packages/ui/src/features/conversation/composer-picker.ts:129`. Hidden from the Skills library list and from marketplace publish by slug: `src/main/local-skill-library.ts:63,193`, `src/main/skill-marketplace-service.ts:376,526`, `src/main/agent-template-service.ts:222`.
- Marketplace catalog skill `prototype-build` tells agents to call `openbot.publish_site` / `list_sites` / `replace_site`: `marketplace/production-catalog/skills/prototype-build/SKILL.md:63-66`; catalog entry text `marketplace/production-catalog/catalog.json:362` (agent `prototype-builder`, skills `:364`). This catalog is built and published to the central service by `scripts/build-production-catalog.ts` and `scripts/publish-production-catalog.ts`; the app only sees it through the account-linked Marketplace (not verified from the app side). Not in the app bundle (`production-catalog` is not referenced in `src/` or `electron-builder.yml`).
- System prompt: `src/backend/agent/developer-instructions.ts:480` appends " Host with OpenBot site tools, never ChatGPT Sites." only when `central` is true (`:389` `options.centralServicesAvailable ?? CENTRAL_SERVICES_AVAILABLE`; option `:97-98`). HIDDEN-BY-FLAG. `src/backend/agent/prompts.ts` and `setting-links.ts`: none found (searched `site`, `hosting`, `openbot.site`).
- Per-tool guidance: `src/backend/agent/tool-guidance.ts:89-93` ("Use these tools for every OpenBot hosting request ... Never use ChatGPT Sites, the sites:sites-hosting skill, or a *.chatgpt.site address"). Only emitted for catalog entries, which no longer exist, so HIDDEN-BY-FLAG in effect (dead text while the flag is off).
- Tool descriptions: `src/backend/openbot-tools.ts:294,300,311,322` (see 3.2).
- Coordinator approval texts: `src/backend/agent/hosted-site-coordinator.ts:249,264` ("... from openbot.site", "... as a public site on openbot.site") reached only after the gate.
- i18n strings used as agent text: `packages/i18n/src/messages/en/error/site.ts` (errors returned to the agent by `HostedSiteDesktopService`); `error.team.hostedSites*` keys. Reached only after the gate.
- Other skills, `.agents/skills/*` and the rest of `resources/managed-skills` (`openbot-data`, `openbot-skill-creator`): no site reference (searched `openbot.site|publish_site|list_sites|site hosting`). `resources/plugin-catalog/render/1.0.0.json` matches "static site" but is the unrelated Render plugin.

### 3.4 Background work (launch or stored config)

- Managed skill sync at launch: `src/main/application-services.ts:1212-1216` builds `managedSkills = new ManagedSkillService(.../openbot-site-hosting/SKILL.md)`; `:1233-1241` `syncAll(store.list())` for the site, skill-creator and data skills at startup. REACHABLE, not gated. Writes `SKILL.md` plus an ownership marker into `<workspace>/.agents/skills/openbot-site-hosting/` and `.claude/skills/openbot-site-hosting/` for every existing agent (`src/main/managed-skill-service.ts:45-62,91-114`, folders from `packages/contracts/src/agent-providers.ts:51`).
- Same sync on agent create or workspace prepare: `application-services.ts:2127-2132` (`prepareAgentWorkspace` calls `managedSkills.syncAgent`), triggered at `src/backend/agent-service.ts:3384,3525`. REACHABLE, not gated.
- Hosted-site coordinator lifecycle (local DB only, no network): constructed `src/backend/agent-service.ts:878-886`; passed to the attention registry `:1194`, tool router `:1982`, agent removal `:2044`; `restore()` at agent service initialise `:5187` (inside "recover agent state"), which runs `#restorePendingTerminalEvents` (`hosted-site-coordinator.ts:386-391`, flush `:393-433`, retry timer `:435-442` only when pending rows exist) and `#reconcileEventsAfterRestart` (`:492-523`, marks stored "running" site operations as interrupted); `dispose()` `agent-service.ts:5838`; `forgetAgent` `agent/agent-removal.ts:288`. Nothing here contacts a service; with an empty store it only reads two queries.
- Desktop service built at launch: `src/main/application-services.ts:1243-1246` `new HostedSiteDesktopService(centralAuth, () => host credential)`; adapter into the agent service `:2133-2138`; exposed in the services object `:744` (type), `:4349`; consumed by IPC (`index.ts:926`) and Team API (`application-services.ts:3202`). No timers or polling in `src/main/hosted-site-service.ts` apart from request-time upload bookkeeping (`prunePendingUploads`).
- Team API route is mounted on the loopback server at start (`src/main/team-api-server.ts:1232`), always (see 3.2).
- Analytics: `src/main/analytics.ts:506` `handleAgentEvent` calls `#handleHostedSiteConversation` (`:859-905`) on every conversation snapshot, emits `hosted_site_action` (`:204,412,1342-1347,1510`). Gated by `ANALYTICS_AVAILABLE` (`:21,471,485`, T8 territory), not by the site feature. Renderer side definitions `src/renderer/src/analytics.ts:245,380,467,545,562`.
- Deep links / `openbot://`: none found for sites (`src/main/deep-link-router.ts:6-13,21-35` has invite, plugin, agent-template, marketplace, mcp-auth, slack-workspace, discord-guild only).
- `openbot.site` URL handling in the app: only host validation of stored events (`packages/contracts/src/ipc-conversation-events.ts:208-246`, `:218,243`; `src/backend/agent/hosted-site-events.ts:56-64`, `:60`) and MCP OAuth refusal list `src/backend/mcp-oauth-provider.ts:83` (blocks `openbot.site`; keep). The CSP (`src/main/content-security-policy.ts:3-14`) allows `*.openbot.run` frames and connects only when central is on; no `openbot.site` entry found.
- Non-runtime: `scripts/hosted-site-limits-e2e.ts`, `scripts/dev-services.ts`, `.github/workflows/ci.yml:98-103,1209,1686,1765-1777` and `package.json:103,107,206` (`sites:deploy`, `sites:lifecycle`, `typecheck:sites`), `apps/site-router/` (Cloudflare worker serving `*.openbot.site`), `apps/auth-api/src/routes/v1/sites/*` and `apps/auth-api/src/server/hosted-site-*.ts` (the service side) are not part of the desktop bundle. `apps/mobile` has its own Sites screens (`apps/mobile/src/features/servers/screens/server-sites-screen.tsx`, `model/use-server-sites.ts`, `server-settings-sections.tsx`, `workspace/context/*`), out of scope for release 1 per `docs/e6/no-central-api.md`.

### 3.5 Stored data the feature owns (list only)

- No dedicated SQLite table in the desktop DB (no hit in `src/backend/migrations`). It uses:
  - `orchestration_events` rows with `aggregate_type = 'hosted-site-terminal'`, `event_type = 'hosted-site.terminal-pending'` (`src/backend/database/hosted-site-event-log.ts:49-52`) and `aggregate_type = 'hosted-site-operation'`, `event_type = 'hosted-site.active'` (`:117-119`), plus command receipts `hosted-site-terminal-pending:*` / `hosted-site-active:*`. Cleanup on agent delete: `src/backend/database/agent-roster.ts:160-180`. Facade `src/backend/openbot-database.ts:12,24-27,98,116,161-186`.
  - Conversation messages with `item_type` prefix `hosted-site-event:` (`packages/contracts/src/ipc-conversation-events.ts:29,127-136`; message ids `hosted-site-event:<op>:<status>` in `hosted-site-events.ts:29-39`; written by `hosted-site-coordinator.ts:444-490`). Query exclusions `src/backend/database/conversation-queries.ts:16,44,479,796-797`.
  - Per-agent workspace files `.agents/skills/openbot-site-hosting/{SKILL.md,<ownership marker>}` and `.claude/skills/openbot-site-hosting/...` (3.4).
  - Host site credential for the local host (`centralAuth.hostSiteCredential`): in central auth storage, null under `LocalAccountManager` (`local-account-manager.ts:130`). No site settings keys found (searched `sites` in settings contracts/stores).
- Server side (not in the app): D1 `hosted_sites`, `site_hostname_reservations`, R2 bucket `openbot-sites` (`package.json:107`, `apps/auth-api/src/server/hosted-site-*.ts`, `docs/architecture/servers.md:111-161`).

### 3.6 Shared code the feature uses (only where other features share it)

- `centralAuth.requestAuthorized` / `LocalAccountManager` (account layer, T7): `src/main/central-auth-manager.ts:339`, `src/main/local-account-manager.ts`.
- Approval machinery: `src/backend/agent/attention-registry.ts:89-95,192,428-440,464,511,540,902-912,1136-1162,2256-2270` (hosted-site approval is one method, `openbot/hosted-site-mutation`, sharing `#holdApproval`, standing/full-access auto-approve `#answersForAgent`). Do not remove the registry; only the site branches.
- Conversation marker pipeline shared with routines, skills and settings links: `app-message-projection.ts`, `request-helpers.ts` marker capabilities, `conversation-read-state.ts`, `conversation-queries.ts` exclusions, `ChatActionMarker.tsx`.
- `CENTRAL_ONLY_TOOL_NAMES` / `centralToolRefusal` are shared with feedback, server install command and webhook routine tools (`central-tools.ts:9-19`). `CENTRAL_ONLY_SECTIONS` is shared with members, roles, audit, desktop (`ServerSettingsModal.tsx:281`). Any T14 edit to these sets also touches those features.
- Managed skill service (`src/main/managed-skill-service.ts`) is shared with `openbot-skill-creator` and `openbot-data`, which must stay; `MANAGED_SKILL_SLUGS` (`:17-21`) and the hard-coded slug in `ipc-skills.ts:131` are shared checks.
- Team capability tables and compatibility fixtures (`current.ts`, `fixtures/*`) are frozen contracts shared with all capabilities; removing `hosted-sites-v1` changes the fixtures and compatibility tests.
- Tests that pin current behaviour: `src/renderer/src/features/servers/server-settings-sections.test.ts:6`, `src/backend/agent/openbot-tool-router-central.test.ts`, `src/backend/central-tools.test.ts`, `src/main/hosted-site-service.test.ts`, `src/renderer/src/features/conversation/hosted-site-link.test.tsx`, `src/backend/openbot-database.test.ts`, `scripts/e6-no-openbot-links.test.ts:77-86,138-140` (allow-list for `openbot.site` strings in coordinator and events files).

**Not site features (kept out):** `html_render`, html preview, channels, routines, agent messaging, memory, skills (other than the one managed skill), embedded browser. The only mixed item is the managed-skills sync, which shares one service class with `openbot-skill-creator` and `openbot-data` (3.6).

## 4. Image generation (the agent's built-in tool)

All paths relative to the worktree root. Every `path:line` was read in the file or taken from `git grep -n` output on that file.

**Key findings (read first)**

- OpenBot registers NO image-generation tool of its own. There is no `generate_image` / `image_gen` tool in `src/backend/agent/tool-catalog.ts` or `src/backend/openbot-tools.ts` (the only image tool there is `read_image`, `src/backend/openbot-tools.ts:392`, which reads media), no MCP tool, no IPC/Team route that makes an image for an agent.
- The tool is PROVIDER-NATIVE and exists for only two providers:
  - **Codex**: native tool `image_gen` (item types `imageGeneration` / `image_generation_call`), Codex feature flag `features.image_generation`. ON by default (no OpenBot config turns it off for normal threads).
  - **Grok**: native ACP tools `image_gen`, `image_edit` (images) and `image_to_video`, `reference_to_video` (video), Grok feature `features.image_gen`. ON by default.
  - claude, cursor, opencode, pi, muse, antigravity, cline, kimi, copilot, hermes, acp: no image-generation handling anywhere in OpenBot (searched `src/backend/*`, `provider-drivers.ts`). If one of those CLIs ever has its own image tool, OpenBot would show it as a plain tool call (unverified, not controllable by us).
- NO Settings entry exists for image generation (no app Settings row/tab, no agent settings row/model picker, no settings key, no marketplace entry for the built-in tool, no command-palette/search item, no onboarding, no notification, no composer button, no deep link). The only "image generation" UI is the chat bubble that renders the result.
- There is no feature gate to piggyback on. "Hiding" = (a) stop the provider CLI from offering the tool, (b) optionally hide the result renderer, (c) edit two agent-prompt sentences.
- Workflow Image/Video steps SHARE the render path and the "media" side-client (see 4.6): any change to Grok/Codex native-tool config must not touch `createMediaClient`/`mode === "media"`.
- Avatar generation is a DIFFERENT mechanism (ruled out, see 4.6).

### 4.1 UI entry points

None found as entry points to START generation (searched: `packages/i18n/src/messages/en/*` for image/picture/generate, `packages/ui/src/features/{settings,sidebar,onboarding}`, `src/renderer/src/features/settings`, `src/renderer/src/global-search-sources.ts`, `packages/ui/src/components/GlobalSearch*.tsx`, `src/backend/agent/setting-links.ts`, `AgentSettingsPanel.tsx`; terms image gen/imagegen/image_gen/imageGeneration/generate image). Specifically none found for: sidebar/page rail/More menu, app Settings tabs/rows, Server Settings modal, agent settings panel rows/model pickers, Settings search items, command palette/global search, deep links, onboarding, notifications, composer "generate image" buttons, message actions that start generation, library page entry.

UI that only DISPLAYS a generated result (result renderers, the only user-visible surface of the feature):
- `packages/ui/src/features/conversation/ImageGeneration.tsx:35` `ImageGeneration` component (generating/failed/ready bubble). Props type at :22. SHARED with image attachments (`presentation="attachment"`).
- `packages/ui/src/features/conversation/MessageRendering.tsx:59` import; `:100` bubble-variant check on `message.imageGeneration`; `:348-356` `generatedImageShown` memo; `:472` attachment load limit "generated" when `imageGeneration` set; `:803-815` the `<ImageGeneration .../>` render of a generated image; `:902` `imageGenerationStatus()`.
- `packages/ui/src/features/conversation/MessageRendering.tsx:632` and `:841`: `<ImageGeneration presentation="attachment">` for plain image attachments (ADJACENT, must stay).
- `packages/ui/src/features/conversation/ConversationIcons.tsx:14` download icon class `image-generation-download-icon`.
- `packages/ui/src/features/conversation/new-message-tally.ts:59`, `packages/ui/src/features/conversation/threads/AgentThreadView.tsx:134`: message counted/visible when `imageGeneration` set.
- `packages/ui/src/data.ts:23,208`: `imageGeneration?: ImageGenerationInfo` on the UI message type.
- `packages/ui/package.json:168`: export `./features/conversation/ImageGeneration`.
- `packages/ui/src/features/conversation/styles/messages.css:1387-1654` (+ keyframes `:1842`, `:1915`, `:1925`, `:2048-2062`), `styles/composer.css:34-91`: `.image-generation*` styles. `.image-generation-canvas` is also used by workflows: `packages/ui/src/features/workflows/workflow-nodes.css:609` (ADJACENT).
- `src/renderer/src/app-message-projection.ts:173,376`: copies/compares `imageGeneration`.
- `src/renderer/src/features/conversation/turn-stream-hold.ts:11`: stream-hold exemption for `imageGeneration`.
- Mobile app (separate renderer, same data): `apps/mobile/src/features/chat/components/chat-message-list.tsx:130,691,835-846`; `apps/mobile/src/features/chat/components/chat-image-generation.tsx` (whole file); `apps/mobile/src/features/chat/components/image-generation-canvas.tsx` (also imported by `chat-video-generation.tsx:11,78`); `apps/mobile/src/features/chat/model/branch-points.ts:38`; `chat-messages.ts:19,102,516,560,912,951`; `turn-thinking.ts:75`.
- i18n strings for the result bubble: `packages/i18n/src/messages/en/chat.ts:314-333` (`chat.image.generated*`, `.generating`, `.failed`, `.interrupted`, `.didNotComplete`, `.wasInterrupted`, `.generation`, `.previewGenerated`, `.downloadGenerated`; `chat.image.prompt` at :334 is also used by `VideoGeneration.tsx:199`); `packages/i18n/src/messages/en/mobile/chat.ts:272-282`; `packages/i18n/src/messages/en/error/backend.ts:182` (`error.backend.generatedImageTooLarge`, shared with workflow media). Translated copies exist under `packages/i18n/src/messages/{es,pt,...}` (grep hits in es/pt/ar/de/fr/he/it/ja/ko/nl/pl/ru/tr/zh).
- Storybook: `src/renderer/stories/ImageGeneration.stories.tsx`, `Conversation.stories.tsx`, `DropdownMenu.stories.tsx`, `PastedImages.stories.tsx`.

Marketplace entries that are NOT the built-in tool (third-party MCP apps; Sunra/Higgsfield are declared adjacent by the brief):
- `src/renderer/src/features/settings/marketplace-plugin-catalog.ts:690` (Higgsfield), `:730` (Sunra), `:4651` fal ("FLUX image model" prompt, :4663 mcp.fal.ai), `:8406` Runway ("generate images and videos"). `marketplace/plugin-catalog/plugins/{fal,higgsfield,runway,sunra}/plugin.json`; `apps/auth-api/src/content/plugins/{higgsfield,sunra}.ts`; `apps/auth-api/src/lib/plugin-catalog.generated.ts:2197,5697,8068 (Omneky),9004`; `packages/i18n/src/messages/en/marketplace.ts:259,268`. Decision for T14 owner: fal, Runway, Omneky are image-generation MCP apps outside the brief's named adjacents; unverified whether they are in scope.

### 4.2 Agent side

#### How the tool reaches the model, per provider
- **Codex (provider-native, our control = per-thread config only).** OpenBot never registers it. Codex CLI exposes `image_gen` on its own. OpenBot only (a) lists the `image_gen` namespace as direct-only for code mode: `src/backend/agent/thread-lifecycle.ts:133` (`CODEX_DIRECT_ONLY_NAMESPACES = [...visibleDynamicTools("codex"), "image_gen"]`), applied at `thread-lifecycle.ts:851-854` inside the `config` built by `codexConfigEffect` (`:810-861`), which feeds thread start (`:629`) and resume (`:1307`). (b) Turn-off knob that exists in this repo as a verified key: `"features.image_generation": false` (used as a reference variant in `scripts/codex-prompt-settings-bench.ts:46`; NOT applied in production). Where it would go: the object returned at `thread-lifecycle.ts:843-859` (or `CODEX_FEATURES_CONFIG`, `thread-lifecycle.ts:124`, currently `{ "features.goals": false, "features.request_permissions_tool": false }`, also spread by `scripts/codex-agent-harness.ts:85`). The same Codex flag is how OpenBot's own side-threads switch it off: `src/backend/agent/profile-generation.ts:161` (`image_generation: false` in `NO_TOOL_FEATURES`) and ON for media mode at `:229`. Process-wide `-c` overrides: `src/backend/app-server-client.ts:169`.
- **Grok (provider-native, ACP).** OpenBot never registers it. The normal client launches `grok --permission-mode default agent stdio` (`src/backend/grok-client.ts:51-67`, branch at `:63-64`), so Grok's own `image_gen`/`image_edit`/`image_to_video`/`reference_to_video` tools are available; use needs approval per the agent access (permission path `src/backend/acp-client.ts:4231-4245`). OpenBot translates the tool calls into `imageGeneration`/`videoGeneration` thread items: `src/backend/grok-media.ts:4-9` (tool names), `:11-16` (output kinds), `:18-37` (`grokMediaToolKind`/`grokMediaKind`), `:58-80` (`grokMediaItem`); wired in `src/backend/acp-flavor.ts:230` (`GROK_ACP_FLAVOR.mediaTools`, interface `:48-56`) and consumed at `src/backend/acp-client.ts:3432-3435` (every Grok tool call). Turn-off options that exist in this repo (all unverified against the Grok CLI itself): CLI `--deny <tool>` (pattern used at `grok-client.ts:57-59` with tool names, so `--deny image_gen`/`image_edit` fit the same mechanism); `features.image_gen = false` in Grok config (verified key: `scripts/grok-prompt-settings-bench.ts:40`; `image_edit` via env `GROK_IMAGE_EDIT=0`, `:41`; `features.video_gen`, `:39`); Grok config layers are read by OpenBot at `grok-client.ts:133-148` (`grokConfigLayers`: `managed_config.toml`, `config.toml`, `GROK_CONFIG_PATH`, inline JSON env `GROK_CONFIG`); env switches built at `:111-116` + `:118-126` and injected via `extraEnv` at `:69-73` (applies to ALL Grok clients, including the media client, so an env-based switch would also hit workflow media; only argv at `:63-64` is normal-mode-only).
- **claude** (`src/backend/claude-client.ts`): no image-generation tool and no handling. `disallowedTools` at `claude-client.ts:1503` lists only scheduling/duplicate/host tools.
- **cursor, opencode, pi, muse, antigravity, cline, kimi, copilot, hermes, acp**: none found (searched: image gen / generate image / mediaTools / imageGeneration in `src/backend/provider-drivers.ts`, `acp-flavor*.ts`, `pi-client.ts`, `claude-client.ts`; only Grok sets `mediaTools`, `src/backend/acp-flavor.ts:230`). `acp-flavor-antigravity.ts:354` `disabledTools` lists only `schedule`, `run_workflow`.

#### Registration / search / describe / call-by-name
- OpenBot tool registration (`src/backend/agent/tool-catalog.ts`, `src/backend/openbot-tools.ts`, `src/backend/agent/mcp-tools.ts`, `mcp-gateway.ts`, `src/backend/central-tools.ts`): none found (searched: generat|media|video|image). `tool_search`/`tool_describe` therefore never list an image-generation tool.
- Call-by-name path: not applicable for our router. `src/backend/agent/openbot-tool-router.ts` dispatches only registered tool names (it handles `read_image` at `:2019-2020`, `#readImage` `:2771`; avatar-set tool at `:438`/`:1968`); there is no image-generation handler to gate, so an agent calling `openbot.generate_image` by name just gets the router's unknown-tool failure (unverified wording). A native Codex/Grok call goes straight from the provider CLI to its own tool; OpenBot sees only the resulting item (`src/backend/agent/turn-lifecycle.ts:3159` hands every item to `ImageGenRuntime.handleItem`) and cannot refuse it, only fail to render it. So blocking = CLI-side config only.
- IPC / Team API routes: none found that start generation (searched `packages/contracts/src` for generateImage/generate_image/imageGen). The only route is the WORKFLOW one: `packages/contracts/src/ipc-endpoints.ts:1649` (`workflows:media-providers`) and `AgentService.generateWorkflowMedia` (`src/backend/agent-service.ts:3100`, wired at `src/main/application-services.ts:2345-2346`), ADJACENT/must stay.
- Result plumbing (what a hidden/blocked tool would still touch if the CLI emits an item):
  - `src/backend/agent/image-generation.ts:6-8` `isImageGenerationItem` (types `image_generation_call`, `imageGeneration`), `:16-20` `generatedMediaKind`, `:22-34` aspect/failure/usage-limit helpers, `:36-39` `generatedImageName`, `:55-69` `decodeGeneratedImage`, `:71-79` `generatedMediaInfo`, `:81-85` `generationInterruptedText`, `:87-104` `markIncompleteMediaGeneration`.
  - `src/backend/agent/image-gen-runtime.ts:44` `ImageGenRuntime` (`handleItem :58`, `interrupt :81`, `waitForOperations :107`, `pendingOperations :124`, `dispose :131`, `#applyItem :138-304`, `GeneratedImageFailed :307`). Serves image AND video items.
  - `src/backend/agent/turn-lifecycle.ts:80-81` imports, `:342,360,448` `images` field, `:2082` `waitForOperations` at turn end, `:2255` and `:2713` `markIncompleteMediaGeneration`, `:3159` item dispatch.
  - `src/backend/conversation-snapshots.ts:90-113` (history import of `imageGeneration` items), `:296`, `:464-469`.
  - `src/backend/agent/thread-items.ts:301,323-324` (tool-usage kind `image_generation` for Codex item types), `:607` activity "editing".
  - `src/backend/agent-service.ts:226,233-235` imports, `:574` field, `:1279-1287` construct, `:1894` pass to TurnLifecycle, `:5855,7114,7163` `interrupt`, `:5872-5873` shutdown, `:3249-3250` workflow media failure checks.
  - `src/backend/agent/boot-recovery.ts:24,336,391` marks stale media messages incomplete.
  - `src/backend/provider-history-import.ts:4,343,371,381-383` imported history: image turns count as answered.
  - `src/backend/agent/routine-quiet-runs.ts:167,185`; `src/backend/agent/turn-lifecycle.ts:3478,3491,3643`: quiet-run/empty-message checks.
  - `src/backend/database/conversation-writer.ts:4-5,819-870`, `src/backend/database/thread-message-fold.ts:2,154-168`: merge/keep `imageGeneration` on message rows.
  - `src/main/analytics.ts:137`: `image_generation` allowed tool-kind label.
  - Contracts: `packages/contracts/src/ipc-conversation-messages.ts:22-33,52,59-96,279,344` (aspect ratios, `ImageGenerationInfo`, guards, `imageGeneration` field; also used by `VideoGeneration.tsx:1,20` and workflows); Team protocol message projection `packages/contracts/src/team-protocol/channels-v1.ts:132`, `v1.ts:508,563,1580,1597`, `provider-aware-codec.ts:571,626,1695,1713`. Removing the field would break remote clients/history; keep.

### 4.3 Guidance pointing agents to the feature

- `src/backend/agent/developer-instructions.ts:398`: Codex-only sentence: "In exec, ALL_TOOLS omits openbot, openbot_browser and image_gen tools; call them directly. Open a local image, or one for image_gen to copy, with openbot.read_image..." (names `image_gen`; the `read_image` part must stay).
- `src/backend/agent/developer-instructions.ts:479`: all providers: "Attach files ... except an image from your image generation tool: the chat already shows it".
- `src/backend/agent/prompts.ts`, `tool-guidance.ts`, `setting-links.ts`: none found pointing at image generation (searched image|picture|illustrat|artwork|logo; hits are `tool-guidance.ts:48` page screenshots, `:109` avatarPath, `:146` workflow `image` node, `:159` html_render: all ADJACENT; `setting-links.ts:94-95` chat wallpaper).
- Codex's own skill: a Codex-bundled `imagegen` skill (`$imagegen`) is referenced only by `scripts/filesystem-smoke.ts:441,464`; it ships inside the Codex CLI, not in this repo, so it is not controllable here (unverified how Codex lists it; `docs/architecture/providers.md:110` says Codex image generation costs ~600 request tokens and "stays, as agent capabilities").
- Bundled skills in repo (119 `SKILL.md`; searched all for image/picture + generate/make/draw): no skill that drives image generation. Passing mentions only: `marketplace/production-catalog/bundles/pstack/skills/ketchup/SKILL.md:37` ("or a generated image"), `:39` ("draw it"); `marketplace/production-catalog/bundles/pstack/skills/teach/SKILL.md:17`; `marketplace/production-catalog/skills/working-with-teammate-agents/SKILL.md:64` ("Don't generate images of real people or things.").
- Tool descriptions: none (no registered tool). Agent-facing i18n: `packages/i18n/src/messages/en/error/backend.ts:182` and the hard-coded English `"Image generation was interrupted."`/`"Image generation did not return an image."`/`"Image generation failed."` at `src/backend/agent/image-generation.ts:84,100` and `image-gen-runtime.ts:201,228` are user-facing result text, not guidance.
- Docs mentioning it (not agent text): `docs/architecture/providers.md:110`, `docs/architecture/servers.md:487-489` (workflow transparent images), `README.md:495`, `CHANGELOG.md:1807,9425`.

### 4.4 Background work

None found that starts at launch or polls for this feature (searched `src/main/application-services.ts`, `src/main/index.ts`, `src/backend/*` for image-gen/imageGen/ImageGenRuntime/pollers). Only event-driven pieces:
- `ImageGenRuntime` is constructed idle in the `AgentService` constructor (`src/backend/agent-service.ts:1279`), triggered per thread item by `turn-lifecycle.ts:3159`, waited at turn end `:2082`, interrupted on stop (`agent-service.ts:7114,7163`) and on shutdown (`:5855`, disposed `:5873`).
- `src/backend/agent/boot-recovery.ts:336,391` runs at launch for any stale streaming message, flagging unfinished media (generic recovery that touches image messages).
- No cache, no poller, no IPC listener specific to image generation.

### 4.5 Stored data the feature owns (do not touch)

- Generated files: `<sharedRoot>/Transfers/generated/<uuid>/<name>` (`src/backend/attachment-files.ts:101` transfers root, `:501-528` `storeGenerated`, manifest `:599`; entry point `src/backend/mailbox-store.ts:3572` `storeGeneratedAttachment`). Shared with workflow media and Library "generated" storage category.
- DB: attachment rows `projection_attachments` with `owner_kind='generated'` (`src/backend/database/mailbox-projection.ts:124,266,343`).
- Conversation message rows with `item_type = 'image_generation'` and `imageGeneration` in `message_json` (`src/backend/conversation-snapshots.ts:101-113`, `database/conversation-writer.ts:819-870`). No dedicated table or migration found for it.
- Storage UI category: `packages/ui/src/features/files/AgentFilesView.tsx:50`, `files-view.ts:22,46`; `packages/contracts/src/ipc-storage.ts:11,24`; `src/backend/storage-usage.ts:252,275,282`.
- Settings keys / localStorage keys: none found (searched `imageGen|image_gen|image-generation` in settings, contracts, renderer).
- Dev seeds / smokes (data, not runtime): `scripts/seed-dev-state.ts:893-906`, `scripts/codex-image-smoke.ts`, `scripts/grok-media-smoke.ts:77,102`, `scripts/filesystem-smoke.ts:417-485` (`package.json:428` `test:imagegen`), `scripts/grok-tool-trim-e2e.ts:15`.

### 4.6 Shared code and adjacent items that MUST STAY

- Workflow Image/Video steps use the SAME item types and result path: `AgentService.generateWorkflowMedia` (`src/backend/agent-service.ts:3100-3300`) builds a Codex/Grok "media" side client (`createMediaClient`: `src/backend/agent/provider-runtime.ts:957-959,974-975`; Grok driver `src/backend/provider-drivers.ts:809-820`; `grok-client.ts:45,53-60`), runs `generateTextWithoutTools(..., "media", paths)` (`agent-service.ts:3231`) with `toollessConfig` media mode (`profile-generation.ts:225-231` enabling `image_generation: true`; instructions `:203-207`; `ToollessMode` `:147`; timeout `:308`), and auto-approves only media tools (`src/backend/acp-client.ts:4237` + `grok-media.ts:18`). It reads `generatedMediaKind`, `imageGenerationFailure`, `imageGenerationUsageLimited`, `decodeGeneratedImage` from `image-generation.ts` (`agent-service.ts:226-235,3221,3249-3250`). So `image-generation.ts` helpers, `grok-media.ts`, `acp-flavor.ts:230`, `profile-generation.ts` media mode, and `GROK_ACP_FLAVOR.mediaTools` MUST NOT be removed or gated. Also `src/backend/workflows/workflow-walk.ts:476-486` (names `image_edit`, `reference_to_video`), `workflows/higgsfield-media.ts:317,412` (`generate_image`/`generate_video` of the Higgsfield MCP), `workflows/sunra-catalog.ts`, `packages/contracts/src/ipc-workflows.ts:96,194,407`, `packages/contracts/src/credits.ts:378`, `packages/contracts/src/credit-media.ts`, `packages/ui/src/features/workflows/WorkflowImageNode.tsx`, `WorkflowMediaComposer.tsx`, `WorkflowMediaModelPicker.tsx`.
- Safe isolation points for turning the native tool off WITHOUT affecting workflow media: Codex = add the flag in `thread-lifecycle.ts:843-859` (normal agent threads only; media side-thread sets its own `features` at `profile-generation.ts:229`). Grok = normal-mode argv branch `grok-client.ts:63-64` only (NOT `extraEnv :69-73`, NOT config file, which are shared with the media client).
- `ImageGeneration.tsx` is also the renderer for plain image ATTACHMENTS (`MessageRendering.tsx:632,841`) and its CSS is used by workflow nodes (`workflow-nodes.css:609`; `WorkflowImageNode.tsx:8` imports `MediaGenerationCanvas` from `conversation/media-generation-frame.tsx`). `VideoGeneration.tsx:1,20` and `apps/mobile/src/features/chat/components/chat-video-generation.tsx:10-11` reuse image types/canvas. Hiding the renderer must not hide attachments or workflow nodes.
- `generatedMediaKind`/`ImageGenRuntime`/`conversation-snapshots.ts:90-135` also handle `videoGeneration` (Grok video tools). Whether video generation is in scope of T14 is a separate decision; the same native-tool switches apply (`features.video_gen`).
- Not this feature (confirmed different): `read_image`/`read_video` (`openbot-tools.ts:386-392`, `openbot-tool-router.ts:2019`, `agent/image-reader.ts`), image attachments/viewing (`ImageLightbox.tsx`, `AttachmentCards.tsx`), Computer Use, `html_render`/`html_preview` and chat Backdrop ("Ask an agent to make a scene" in `settings.ts:53` means an HTML scene via `packages/contracts/src/chat-visual.ts:58`, not an image).
- Avatar generation: DIFFERENT mechanism, ruled out. Avatars are deterministic seed+hue (`avatarSeed`/`avatarHue`: `src/backend/agent/profile-generation.ts:417`, `tool-guidance.ts:109`, `packages/ui/src/features/agents/AgentAvatar.tsx:127,164`, `AgentSettingsPanel.tsx:713,745,1127`) or user-uploaded images (`agentSettings.avatar.uploadImage`, `packages/i18n/src/messages/en/agentSettings.ts:122-125`, `openbot-tool-router.ts:438,1968`). Profile generation runs in `text` mode (no image tool; `profile-generation.ts:161,192-202`). No image model is involved.
- Release/analytics: `src/main/analytics.ts:137` `image_generation` tool-kind label is shared telemetry vocabulary.

## 5. Payment cards in the Vault

Repo: worktree eng-342, branch eng-347-t14-hide-non-dev-features, HEAD 72a76f7a (clean except untracked `.serena/`).
Paths are relative to the repo root. Every `path:line` was read or grep-verified at this HEAD. "unverified" marks anything not run.

KEY FACTS FOR THE PLAN
- One encrypted store file holds four arrays: `logins`, `cards`, `contacts`, `apiKeys` (`src/main/vault-store.ts:67-72`). Cards are the `cards` array, so a card is distinguished by the array and by `kind: "card"` in summaries. There is no `kind` column.
- The Vault has FOUR kinds: login, card, contact, apiKey (`packages/contracts/src/ipc-vault.ts:11`). apiKey is a separate feature; do not touch it.
- "Link" (Stripe wallet, `request_link_payment`) is a second source of payment cards. It reuses `fill_card` and the card UI tab. Decide in/out of T14 scope (see 5.6, "Link").
- A tool gate precedent exists for the `openbot` namespace only: `src/backend/central-tools.ts:12-35` (`CENTRAL_ONLY_TOOL_NAMES`, `withoutCentralTools`, `centralToolRefusal`), wired at `src/backend/openbot-tools.ts:877` and `src/backend/agent/openbot-tool-router.ts:732,759,1832`. NOTHING equivalent exists for the `openbot_browser` namespace (see 5.2).

### 5.1 UI entry points

#### Server Settings > Vault (shared by logins, contacts, apiKeys; the tab itself must stay)
- `src/renderer/src/features/servers/ServerSettingsModal.tsx:266` nav entry `{ value: "vault", ... }`
- `src/renderer/src/features/servers/ServerSettingsModal.tsx:205` title/description keys for the Vault section
- `src/renderer/src/features/servers/ServerSettingsModal.tsx:418-419` section availability = `Boolean(props.vault)`
- `src/renderer/src/features/servers/ServerSettingsModal.tsx:802-806` renders `<ServerVaultPanel {...vault()} />` (props `vault`, `ServerVaultOptions`)
- `src/renderer/src/features/vault/ServerVaultPanel.tsx:59-78` mounts `VaultPanel`, passes `link={linkAccount()}` (line 78); lines 37-52 subscribe/refresh the Link store
- `src/renderer/src/WorkspaceOverlays.tsx:480-490` builds the `vault` options; line 488 `link: local ? createLinkAccountStore() : undefined`
- `src/renderer/src/WorkspaceOverlays.tsx:473-479` capability gates `VAULT_CAPABILITY`, v2 (apiKeys), v3 (twoStep), import

#### Vault panel, card parts (packages/ui/src/features/vault/VaultPanel.tsx)
- `:2-3,17,39` imports `VaultCardBrand`, `VaultCardSummary`, `cardBrand`, `CreditCard`
- `:78,101` imports `VaultLinkAccount`; `link` prop
- `:112` FILTERS row `{ value: "card", label: "vault.filter.card", empty: "vault.emptyCard" }`. `filters()` at `:411` is the one list that drives the tab strip (`:535-543`, tab contents `:576`) AND the New-item menu kinds (`:518`).
- `:121` KIND_LABEL.card, `:128` NEW_TITLE.card
- `:133-138` BRAND_NAME, `:140` BRAND_MARK, `:144-145` SECRET_TEXT.number / .securityCode
- `:151-158` `parseExpiry`
- `:169-179` `CardDraft` type; `:181` `Draft` union
- `:209-232` `draftOf` card branch (billingContactId at `:218,229`)
- `:248-254` draft value update for card (nameOnCard)
- `:277-281` `draftReady` card branch
- `:313-328` `saveInput` card branch (billingContactId `:324`)
- `:348-349` `itemMatches` card branch
- `:382-394` `maskedCard`, itemTitle/itemDetail card branches
- `:577-587` Link account block shown only when `tab.value === "card" && props.link`
- `:742-751` `KindIcon` card (CreditCard); `:789-840` `CardLogo` (Visa/Mastercard/Amex marks)
- `:854-855,875-876` `ItemLogo` / `DraftLogo` card branches
- `:903` ItemMenu copy secrets for card: `["number","securityCode"]`
- `:1099-1101` expiry-left state; `:1122-1125` `cardDraft`; `:1136-1139` `saved()` returns true for any non-login/apiKey = card
- `:1236-1330` the card form: label, nameOnCard, number, expiry, securityCode, billing address select (`:1284-1298`, `vault.field.billing`), "Sites approved for card fill" list (`:1301-1320`, `fillSites`)
- `:1577` export `CardLogo as VaultCardLogo`; `:1576` `BRAND_NAME as VAULT_BRAND_NAME`
- Whole-file shared logic: "all" tab (`:111`) counts/lists every kind from `props.state.items` (`:413-416` count/visible), so removing only the FILTERS row still shows cards under "All". Hiding needs the items filtered at the data source or in `count()/visible()`.
- `packages/ui/src/features/vault/vault.css:31-43` `.vault-card-logo`; `:92-99` `.vault-fill-sites`; `:188-203` `.vault-link-*`
- `packages/ui/src/features/vault/VaultLinkAccount.tsx:21-193` whole Link connect/disconnect row (Cards tab only); `packages/ui/package.json:514-516` exports

#### Vault request card in chat (agent asks user to add a card)
- `packages/ui/src/features/vault/VaultRequestCard.tsx:42-46` `ADD_LABEL.card = "vault.request.addCard"`
- `packages/ui/src/features/vault/VaultRequestCard.tsx:50-67` `KindTile` card icon; `:71-80` `SavedLogo` card; `:171-181` `savedDetail` card branch (masked last4 + expiry)
- `packages/ui/src/features/vault/VaultPanel.tsx:1550-1570` `VaultRequestDialog` (`fromChat`) opens the same card form
- `src/renderer/src/features/conversation/UiBlockPrompt.tsx:37-47` `vaultFormValues` card branch; `:164-172` `itemAnswer` uses `UI_VAULT_SECRET_FIELDS`; `:198-220` renders `VaultRequestCard` for `block.vault.kind`
- `packages/contracts/src/ui-blocks.ts:176-177` `UiVaultRequestKind` / `UI_VAULT_REQUEST_KINDS` include "card"; `:181` card field list; `:188` secret fields incl. number, securityCode; `:190-195` `UiVaultSavedItem` brand/last4; `:640-657` `readVaultRequest` (brand `:647`, last4 `:648-651`)
- `packages/contracts/src/team-protocol/ui-block-vault-v1.ts:5-51` carries `vault` {kind, saved} to remote/mobile clients (kind-agnostic)
- `src/main/team-api-server.ts:1624-1627,2457-2462`, `src/main/team-webrtc-host-peer.ts:941,1306`, `packages/team-client/src/remote-peer.ts:1684,2392` apply it
- Stories (fixtures, will break typed on contract change): `src/renderer/stories/VaultPanel.stories.tsx:41-60`, `src/renderer/stories/VaultRequestCard.stories.tsx:26,50-56,114,129,137`

#### Preload / renderer IPC wiring (kind-agnostic; cards ride through)
- `packages/contracts/src/ipc-endpoints.ts:1320-1337` `vault` group (list/save/delete/reveal/copy/importCsv/reset/codes/changed + host* scoped variants)
- `packages/contracts/src/ipc-endpoints.ts:1313-1318` `linkAccount` group; `:2023-2024` group names
- `src/preload/index.ts:1093-1110` bridges vault; `:379` imports decoders
- `src/preload/vault-decoding.ts:22` BRANDS; `:23` SECRET_KEYS; `:24` decodeFillSites; `:72-90` `case "card"` decoder (billingContactId `:87`)
- `src/main/ipc/vault-handlers.ts:55-203` handlers; `:85` reveal exception for `securityCode`; `:162` `registerSecretValue(input.number)` for card save
- `src/main/index.ts:933,937` registers linkAccount + vault handlers; `:1658,1662` forwards status/state to the renderer
- `src/main/ipc/link-account-handlers.ts:9-17` Link IPC
- `src/renderer/src/features/vault/vault-port.ts:21-95` desktop/host calls (kind-agnostic); `src/renderer/src/features/vault/stores/vault-store.ts:5-45`
- `src/renderer/src/features/vault/stores/link-account-store.ts` (Link store; file exists, not line-read)
- `src/renderer/src/preview/mock-vault.ts:26` mock `vault` API (card content unverified)

#### Web client (src/renderer/src/features/web-client)
- `src/renderer/src/features/web-client/web-vault.ts:20-83` `webVaultCalls`; `:70-72` `cardBody` (fillSites); `:79-83` `saveBody` has a card branch
- `src/renderer/src/features/web-client/WebWorkspace.tsx:2014-2031` builds `vaultSettings` (v1-v4 capability pick `:2018-2022`); `:3316` passes `vault={vaultSettings()}` to the same Server Settings modal. No `link` option on web (Link is desktop-only).

#### Mobile app (apps/mobile; separate client of the same wire; list only, scope decision needed)
- `apps/mobile/src/features/servers/screens/server-vault-screen.tsx:108` cards filter; `:190-199` Cards section + "add card" row
- `apps/mobile/src/features/servers/screens/server-vault-item-screen.tsx:49` KINDS includes "card"; `:326-360` card form; `:454-474` billing contact picker; `:476-490` fillSites
- `apps/mobile/src/features/servers/model/vault-items.ts:24-25,177-183,210-233,287-301` card draft/title/save
- `apps/mobile/src/features/chat/model/vault-request.ts:40,72-78`; `apps/mobile/src/features/chat/components/chat-vault-request.tsx:73-74`
- i18n: `packages/i18n/src/messages/en/mobile/server.ts:721-774`, `en/mobile/chat.ts:620`

#### i18n strings shown in UI (en; the same keys exist in ar/he/nl/pl/zh vault.ts and `packages/i18n/untranslated.json`)
- `packages/i18n/src/messages/en/vault.ts:6,8` panel descriptions say "card numbers and security codes"; `:16` kind.card; `:22` filter.card; `:26` empty text mentions card; `:29` emptyCard; `:36-37` cardSummary/maskedCard; `:39` newCard; `:46-47` copy number/code; `:63-68` card field labels incl. `vault.field.billing` (`:67`) and `vault.field.fillSites` (`:68`); `:85` cardLabel placeholder; `:88-91` expiry/billingNone; `:95-98` show/hide number/code; `:113-123` `vault.link.*` ("Payment accounts"); `:130` `vault.request.addCard`
- `packages/i18n/src/messages/en/error/vault.ts:13-15,17` cardNumberInvalid, securityCodeInvalid, expiryInvalid, contactMissing ("billing contact")
- `packages/i18n/src/messages/en/server.ts:191` Vault section description says "logins, cards, contact info and API keys"
- `packages/i18n/src/messages/en/error/connector.ts:20-21` Link expired / not connected ("Server settings > Vault > Cards")
- `packages/i18n/src/messages/en/status/agent.ts:44-45` vaultCardFill (approval text), `:74` vaultCardFillFrames, `:75-76` linkCardFill, `:143` vaultExpiryHint, `:148-151` vaultField.nameOnCard/number/expiry/securityCode

#### Not found in these places
- App Settings rows, Agent settings, Marketplace, Settings search items, command palette, deep links, onboarding, notifications, empty-state links, checkout banners, "save card" prompts: none found (searched: `vault`, `card`, `checkout`, `payment`, `pay with` under `src/renderer/src`, `packages/ui/src`, `packages/contracts/src`, `src/backend/agent/setting-links.ts`; the Vault appears only in the Server Settings nav and chat request card). Marketplace hits are 1Password/Bitwarden/Proton Pass connectors (logins only): `packages/ui/src/features/marketplace/marketplace-model.ts:81-90`.
- Past release notes mention cards (history text, not live UI): `src/renderer/src/features/updates/whats-new-releases.json:246,682,1110` (+ translated `whats-new/*.json`, unverified line numbers).
- Chat "vault-change" marker (shown after an agent adds/updates/deletes any vault item, including a card): `packages/ui/src/data.ts:162`, `packages/ui/src/features/conversation/ChatActionMarker.tsx:1059,1151`, `src/renderer/src/app-message-projection.ts:470`, text from `status.agent.vaultAdded/Updated/Deleted`.

### 5.2 Agent side

#### Tool definitions (single source: `BROWSER_TOOL_DEFINITIONS`)
- `src/backend/browser-tools.ts:206` array start; `:569-581` `BROWSER_DYNAMIC_TOOLS` derives the whole `openbot_browser` namespace (schemas + descriptions) from it
- `src/backend/browser-tools.ts:289-294` `list_vault_items` (returns logins, cards, contacts; description mentions card fields at `:292`)
- `src/backend/browser-tools.ts:295-322` `save_vault_item` (`kind: z.enum(["contact","login","card"])` `:300`; card fields `:302,314-320` incl. `billingContactId`)
- `src/backend/browser-tools.ts:323-340` `request_vault_item` (`kind: z.enum(UI_VAULT_REQUEST_KINDS)` `:328`; card fields `:332,336-338`)
- `src/backend/browser-tools.ts:341-346` `delete_vault_item` (description mentions card + billing contact `:344`)
- `src/backend/browser-tools.ts:347-368` `fill_card` (card-only tool)
- `src/backend/browser-tools.ts:369-396` `request_link_payment` (Link; returns a cardId for `fill_card`)
- `src/backend/browser-tools.ts:397-400` `request_takeover` description mentions payment step / card fill
- `src/backend/browser-tools.ts:428` `fill_fields` description says it "refuses ... card fields" (just a note)
- `src/backend/browser-tool-input.ts:19-28` `SECRET_TOOLS` names `fill_card`, vault tools, `request_link_payment` (input repair skip)
- `src/backend/browser-tool-actions.ts:14-20` `BrowserCardVault` interface (`cardVault` hook)

#### Catalog, tool search and describe
- `src/backend/agent/tool-catalog.ts:14-22` `BUILTIN_TOOL_CATALOG` = every tool of both namespaces (no filter); `:45-55` direct browser tools only `open`, `list_tabs`, `run_script`, so vault/card tools are reached through `openbot.tool_call` / `tool_describe`
- `src/backend/agent/tool-catalog.ts:76-83,121,204` `catalogNames()` puts every tool name (incl. `fill_card`, `list_vault_items`, `request_link_payment`) in the `tool_search` description and `toolCatalogNames`
- `src/backend/agent/tool-catalog.ts:509-565` search over the catalog (matches "card", "checkout", "payment" in descriptions)
- `src/backend/agent/tool-catalog.ts:214-230` MCP catalog tools built from the same catalog
- `src/backend/agent/thread-items.ts:391` looks up catalog entries by name
- MCP: no separate card tool; browser namespace flows through the catalog above. `src/backend/openbot-tools.ts` has no card/payment tool (only API-key vault tools; grep: `card|vault|payment` hits only `:16,247,250,493-505,712-715`, all unrelated). `src/backend/claude-client.ts:2998` exposes only DIRECT_BROWSER_TOOL_DEFINITIONS.

#### Dispatch (call-by-name path) and gates
- `src/backend/agent/openbot-tool-router.ts:730-760` `openbot.tool_call`: `resolveDeferredTool` (`tool-catalog.ts:468-478`) resolves by name against the catalog; unknown name returns "unknown tool" (`:737-751`). If a tool is removed from `BROWSER_TOOL_DEFINITIONS`/catalog, the `tool_call` route refuses it.
- `src/backend/agent/openbot-tool-router.ts:856` a DIRECT dynamic call with `namespace === "openbot_browser"` is NOT checked against the catalog or the advertised list. It goes straight to `:872` (`request_vault_item`) or the switch at `:900-925`: `list_vault_items :905`, `save_vault_item :907`, `delete_vault_item :911`, `request_link_payment :913`, default `:915-925` (`fill_card` via `linkCardVault` / `cardVault` -> `BrowserHost.handleDynamicTool`).
- No hide gate for the browser namespace anywhere. The only per-agent/role gates: messaging chats refuse `request_vault_item` (`src/backend/agent/attention-registry.ts:1631-1635`); `save_vault_item` refuses a card ADD (`:230-231,288-299`: only `id` edits allowed); passwords need a person (`:1584-1589`).
- After removal from definitions, `parseBrowserToolCall` (`src/backend/browser-tools.ts:589-594`) throws "Unknown browser tool", and `BrowserHost` handler map (`src/backend/browser-host.ts:2461-2477` fill_card, `:2668-2672` rejectTakeoverTool entries) would need matching removal to compile (type is keyed by tool name; unverified).
- `kind=card` by argument: `save_vault_item` and `request_vault_item` schemas accept "card" (`browser-tools.ts:300,328`); handlers `attention-registry.ts:259-300` (`vaultChange`, `VAULT_FIELDS :232-236`), `:1621-1639` (`requestVaultItem` -> `vaultRequestFormSpec` -> UI block).

#### Handlers in the attention registry (src/backend/agent/attention-registry.ts)
- `:23,57,61,84,476-477,523-524,552-553` imports/options for `cardBrand`, `BrowserCardVault`, `LinkWallet`, `VaultItems`
- `:230-239` constants `VAULT_CARD_ADD_REFUSED`, `VAULT_FIELDS`, `LINK_UNAVAILABLE`
- `:259-300` `vaultChange` card branch (billingContactId `:297`)
- `:335-366` `enteredVaultItem` card branch (builds `VaultEnteredItem`, `billingContactId: null` `:362`)
- `:847-886` `#saveVaultAnswer`: card digits -> `cardBrand`/`last4` for the saved summary (`:873-880`)
- `:1403-1435` `listVaultItems` (returns `logins`, `cards`, `contacts` from `VaultItems.listForAgent`; empty answer at `:1423-1428`)
- `:1437-1481` `cardVault()` (secret/approved/approve; owner-only approval prompt `:1459-1475`)
- `:1483-1503` `requestLinkPayment`; `:1497` text "call fill_card with this cardId" (checkout)
- `:1505-1566` `linkCardVault` (Link one-time card -> `fill_card`)
- `:1568-1619` `saveVaultItem`; `:1621-1639` `requestVaultItem`; `:1641-1660` `deleteVaultItem`
- (false positives, NOT payment cards): `:204-205,1247,1299,1777,1850` `MESSAGING_REQUEST_CARD_REFUSED` = UI prompt card; `:2323-2413` `{ card: BrowserVaultSkipReason }` = sign-in skip reason.

#### Vault service / store (the real gate point)
- No kind-level gate: `VaultService` stores, lists, reveals and fills cards for any caller.
- `src/backend/vault-items.ts:18-27` `VaultCardForAgent`; `:33-39` `VaultCardSecret`; `:50-58` `VaultAgentChange` card variant; `:95` `hasCards`; `:97-101` `listForAgent` returns `cards`; `:102-104` `cardSecret`, `cardFillApproved`, `approveCardFill`
- `src/main/vault-service.ts:196-209` `agentSaveInput` card; `:213-243` `summary()` card rows; `:352-374` `reveal()` (`number`/`securityCode` `:361-365`); `:522-536` `#approveCardFill`; `:673-674` `hasCards`; `:677-701` `listForAgent` cards (`:688-698`); `:702-714` `cardSecret`; `:715-723` `cardFillApproved`/`approveCardFill`; `:765-768` `#put` card; `:790-792` `#without` unlinks `billingContactId`; `:819-844` `#card`; `:827-828` billing contact must exist
- `src/main/vault-inputs.ts:63-76` `cardNumber` (Luhn); `:78-82` `expiry`; `:103-106` `siteList`; `:151-170` `case "card"` decode; `:22` SECRET_FIELDS includes number/securityCode; `:185-191` `decodeVaultSecretRequest`
- A hide-by-filter must be applied in at least: `summary()` (`vault-service.ts:213`), `listForAgent` (`:677`), `hasCards` (`:673`), `cardSecret` (`:702`), `reveal` (`:361`), `#put` card case (`:765`), `decodeItem` card case (`vault-inputs.ts:151`), `agentSaveInput` (`:196`).

#### Remote clients: IPC / Team API routes that can read or write cards
- `src/main/team-api/route-vault.ts:34-37,42-61` v1..v4 route tables; `:63-68` `wireVersion`; `:72-89` `wireItem`/`wireState` (only apiKey is filtered by version, `:85`, so cards are always sent); `:91-139` `routeVault`: save `:107-108`, delete `:109-113`, reveal `:115-116` (reveal returns the raw card number or security code), reset `:117-120`, list default `:124-125`; `requireAdmin` at `:101`
- Routes: `/v1/admin/vault/{,v2/,v3/,v4/}{list,save,delete,reveal,reset}` + `codes` for v3/v4 (`packages/contracts/src/team-protocol/vault-v1.ts` ... `vault-v4.ts` route consts at top; v4 at `:15-23`)
- Wire schemas with card fields: `vault-v1.ts:59-80` (item) and `:87-110` (saveInput: nameOnCard, expMonth, expYear, billingContactId, number, securityCode, fillSites), `:113` secretRequest fields `password|number|securityCode`; `vault-v2.ts:53-70,79-102,106`; `vault-v3.ts:54-74,83-109,113`; `vault-v4.ts:58-78,87-113,120`. billingContactId at v1 `:74,104`, v2 `:65,96`, v3 `:69,103`, v4 `:73,107`
- Capabilities: `packages/contracts/src/team-protocol/current.ts:481-486` list; `:651-654,709,745,798`; codecs `optional-routes.ts:362-367`; host advertise `src/main/team-api-server.ts:2706-2712`; route dispatch `:1205-1206`
- IPC types: `packages/contracts/src/ipc-vault.ts:32-33,35-45` card brand/expiry/`cardBrand()`; `:59-70` `VaultCardSummary`; `:98` union; `:118-129` save input; `:422,442-505` host decoder (`:457-476` card)
- Remote reads: `src/main/ipc/vault-handlers.ts:67-78` picks v4/v3/v2/v1 routes; `:83-88` `remoteReveal`; `packages/team-client/src/team-admin-requests.ts:2036-2096` list/save/delete (kind-agnostic)
- Browser secret route is logins only: `src/main/team-api/route-agents.ts:342-349` (`saveToVault` for typed password); no card route.
- `src/main/team-api/client-use.ts:209-214` marks the vault list/codes routes passive (still admin-only via `routeVault`)
- Vault import (CSV) is login-only: `src/main/vault-csv.ts` (no card branch; `parseLoginCsv`), `src/main/team-api/route-vault-import.ts`

### 5.3 Guidance that points agents to cards

- `src/backend/agent/tool-guidance.ts:35-42` `BROWSER_VAULT_TOOLS` set (list_vault_items, fill_card, save_vault_item, request_vault_item, delete_vault_item, request_link_payment) selects the guidance block
- `src/backend/agent/tool-guidance.ts:51` core browser guidance: "before a checkout or address form, describe list_vault_items and fill_card. Never ask for ... card number in chat." (core, given for EVERY browser tool, so it must be edited, not just filtered)
- `src/backend/agent/tool-guidance.ts:52` 3-D Secure / "At a checkout that the user approved" paragraph (core)
- `src/backend/agent/tool-guidance.ts:68` the `vault` block: checkout/address form, cards listed, `fill_card` targets (number, securityCode, expiry, nameOnCard), owner approval for first fill, `request_vault_item`, card label/billing contact changes
- `src/backend/agent/tool-guidance.ts:71` `fill_fields` text: "refuses ... card fields: use fill_card for cards"
- `src/backend/agent/tool-guidance.ts:76` where the vault block is attached
- `src/backend/agent/developer-instructions.ts:89-94` `VaultContents` {available, cards, contacts, link}
- `src/backend/agent/developer-instructions.ts:171-189` `vaultInstruction()`: "keeps the logins, cards, and contact info" `:178`; "cards" in the saved list `:172`; "No card is saved ... call request_vault_item kind=card" `:174-176`; "At a checkout or address form, call list_vault_items" `:180`; `request_vault_item` login/card/contact `:181`; Link "to pay, you can call request_link_payment" `:182-184`
- `src/backend/agent/developer-instructions.ts:436` injects it when `options.vaultItems?.available`
- `src/backend/agent/developer-instructions.ts:35` routine sign-in rule mentions "payment confirmation" (generic; keep)
- `src/backend/agent/developer-instructions.ts:423-424` generic "Before a payment, read back the item, price, and total ... Use the user's accounts, cards, and sign-ins only for the task" (generic safety text; decide whether to keep)
- Source of the flags: `src/backend/agent-service.ts:1346-1352` (`vaultItems: { available, cards: hasCards(agentId), contacts, link }`); consumed at `src/backend/agent/thread-lifecycle.ts:157-158,192,235,1159`
- `src/backend/agent/prompts.ts:550-558` `VAULT_REQUEST_PREFILL.card`; `:560-578` labels (nameOnCard, number, expiry, securityCode); `:580-587` expiry/secret handling; `:590-611` `vaultRequestFormSpec`; `:615-622` `vaultPromptResult`; `:424-427` `vaultLateAnswerText` (kind-agnostic)
- `src/backend/agent/attention-registry.ts:230-231,239,1497,1522,1633` agent-facing refusal texts naming `request_vault_item kind=card`, "Server settings > Vault > Cards", "call fill_card"
- `src/backend/browser-host.ts:411-412` `AGENT_CODE_CARD_FILL`; `:2467,2472,2476` error strings to the agent ("No saved card has this id. Call list_vault_items." etc.); `:1730` "page shows a filled card"; `:2839` "Card fill needs an HTTPS page"
- i18n strings that become agent/approval text: `packages/i18n/src/messages/en/status/agent.ts:44-45,74-76,143,148-151` (see 5.1)
- Bundled skills: none found (searched: `resources/managed-skills/*`, `resources/agent-import`, `.agents/skills`, `marketplace/production-catalog/**/SKILL.md` for `vault|card|checkout|payment|fill_card`). Only skills with the word are developer skills about Stripe Checkout for the app's own billing (`.agents/skills/custom-server-plan/SKILL.md`), unrelated.
- Docs describing the feature (not agent text): `docs/architecture/browser.md:382-385,743-750`; `docs/architecture/servers.md:753,772-776,988,1149-1156`; `PRIVACY.md:996,1069-1080,1104,1423`; `docs/e6/no-paid-features.md:35`; `docs/e6/upstream-services.md:229`; `docs/e6/upstream-hosts.md:823,903,908`
- `setting-links.ts` (`src/backend/agent/setting-links.ts`): none found (searched: `vault|card|checkout`; only "plan-card" at `:334`, unrelated).

### 5.4 Background work (starts at launch or on stored config)

- `src/main/application-services.ts:1776-1780` creates `VaultService` + `VaultStore(userData/openbot-vault-v1.json)` and awaits `vault.load()` on every launch (`VAULT_FILE` `:557`); `load()` (`src/main/vault-service.ts:317-325`) decrypts the whole file (cards included) and calls `registerSecrets` (`:57-81`), which registers card numbers in 3 formats (`:70-76`) with the redaction layer. Same after every change (`:889`).
- `src/main/application-services.ts:1750-1755` creates `LinkAccountService` + `LinkAccountStore(userData/openbot-link-account-v1.json)`, `load()` at start (`src/main/link-account-service.ts:107-114` registers tokens); teardown `:1755`, order `:613`. No timers: token refresh happens lazily inside `#api` (`link-account-service.ts:301-306,347`), forks only during connect/approval (`:148-149,174,220`). Network host: `src/main/link-auth.ts:7-8,154` (login.link.com / api.link.com), a third-party call only when the user connects Link or an agent calls `request_link_payment`.
- `src/main/application-services.ts:2180-2181` wires `vaultItems: vault.items` and `linkWallet: linkAccount` into `AgentService` (the entry to every card tool); `src/backend/agent-service.ts:1212-1214,2091,1349-1351`
- `src/main/application-services.ts:2408` `vault.onChanged -> service.notifyVaultChanged()` (`src/backend/agent-service.ts:2771-2773` emits `vault-changed`, forwarded to team clients `src/main/team-api-server.ts:3093`); `:2409` `agentApiKeys.syncVault()` (API keys only; `src/backend/agent-api-keys.ts`, no card code)
- `src/main/index.ts:1658,1662` forwards Link status and vault state to renderers (`src/main/renderer-forwarders.ts:594-596,611-613,700,704`); every vault change pushes the full summary incl. card rows to all windows
- Browser: no autofill hook at launch. Card fill runs only on a `fill_card` call: `src/backend/browser-host.ts:2461-2477`, `#fillCard :2821-2873`, `src/backend/browser-cdp.ts:790-940` `fillCard`, helper scripts `src/backend/browser-card-fill.ts:5-133`. Per-tab state `filledCard` (`src/backend/browser-host-tab.ts:25`; `browser-host.ts:801,1722,1729,2070,2098,2133,2196,2208,2275,2290,2403,2866,3799,3835-3836`) disables screenshots/evaluate/recording after a fill.
- `src/backend/browser-cdp.ts:422,943-945,969` `CardValueScrub` per-document scrub is created for EVERY tab (not only card fills); `src/backend/browser-cdp-snapshot.ts:996+` class. It is ALSO used for password secrets via `hide()` (`browser-cdp.ts:778`), so it is shared with logins.
- `fill_card` approval persists per site in the card record (`vault-service.ts:522-536`, `fillSites`).
- Key rotation / sync: none found (searched: `rotate`, `sync` in vault files; only `agentApiKeys.syncVault` for API keys).
- Other password managers (1Password, Bitwarden, Proton Pass): login-only (`src/backend/password-vault.ts`, `src/main/password-managers/*`); no card code (grep `card` returns nothing relevant).

### 5.5 Stored data the feature owns

- File: `<userData>/openbot-vault-v1.json` (`src/main/application-services.ts:557,1777`). Envelope `{ version: 1, record: <base64 safeStorage ciphertext> }` (`src/main/vault-store.ts:82,120,123`); max 4 MiB (`:84`).
- Record JSON (encrypted): `{ logins, cards, contacts, apiKeys }` (`src/main/vault-store.ts:67-72`). `apiKeys` has a decoding default (`:71`); `cards`, `logins`, `contacts` do NOT, so a record without `cards` fails to decode and the file reads "unreadable" (`:157-162`, `vault-service.ts:322-323`).
- Card record fields (`src/main/vault-store.ts:26-40`): id, label, nameOnCard, number, expMonth, expYear, securityCode, billingContactId (nullable contact id), fillSites[{page, frames[]}] (optional), addedBy (optional), agents (optional per-agent allow list). Plain card number and security code are stored in that decrypted record.
- Distinguishing cards from logins/contacts: separate `cards` array in storage; `kind: "card"` only in derived summaries (`vault-service.ts:233`, `ipc-vault.ts:61`). No shared table or `kind` column.
- Link account file: `<userData>/openbot-link-account-v1.json` (`src/main/application-services.ts:553,1751`; store `src/main/link-account-store.ts`): tokens only; Link card data is never stored (fetched per `request_link_payment`: `src/main/link-account-service.ts:266-286`).
- Settings keys: none found (searched: `vault|card` in `src/main/*settings*`, `src/main/*preferences*`, `packages/contracts/src/*settings*`, `*preferences*`). Vault/Link availability is decided by capability and `canPersist` (`vault-service.ts:318`).
- Redaction registry holds card numbers in memory only (`vault-service.ts:70-76`).
- Tests/fixtures that build card records: `src/main/vault-service.test.ts:42-50,63,91,108,115`; `src/preload/vault-decoding.test.ts:15-25`; `scripts/agent-api-keys-e2e.ts:593-601,640-645`; `scripts/team-api-routes-e2e.ts:11002-11008`; `scripts/ui-blocks-e2e.ts:622`; `scripts/browser-card-electron.ts` (18 refs, e.g. `:229,248,255,340-402`); `scripts/browser-takeover-deadline-e2e.ts:374`; `src/backend/browser-card-scrub.test.ts`; `scripts/team-api-legacy-clients-e2e.ts:50,1222-1224` (vault-skip only, no card)
- E6 paid-term guard (will notice edits): `scripts/e6-paid-term-inventory.ts:55-56` term `vault-billing-contact`; `scripts/e6-paid-term-manifest.json:17,31-34,65-66,89,98,102-103,136,167,190-193,200-201` (19 files: pairs `[path, "vault-billing-contact"]`); `docs/e6/no-paid-features.md:35` says "19 files, 54 hits". Removing `billingContactId` must also update this manifest/doc counts (unverified how the check compares).

### 5.6 Shared code that logins/contacts also use (must keep working)

- Store and service skeleton: `src/main/vault-store.ts` (whole), `src/main/vault-service.ts` load/save/delete/reset/importCsv/state/onChanged (`:317-350,376-455`), `#put` login/contact/apiKey branches (`:761-783`), `#change` (`:880-891`), `#forAgent` (`:736-745`, builds `cards` too), `summary()` (`:213-260`) returns all kinds in ONE list, `itemName()` (`:162-173`), `registerSecrets` (`:57-81`), `#without()` (`:787-796`; the contact delete path also clears card `billingContactId`, `:790-792`: contact deletion must still work with no cards)
- One list tool returns every kind: `list_vault_items` (`browser-tools.ts:289-294`) -> `VaultItems.listForAgent` -> `{ logins, cards, contacts }` (`vault-service.ts:677-701`). A hide should return `cards: []` or drop the key (consumers: `attention-registry.ts:1403-1435`; field tolerated empty at `:1423-1428`).
- One save tool, one kind enum: `save_vault_item` (`kind: contact|login|card`), `request_vault_item` (`login|card|contact`; shared `UI_VAULT_REQUEST_KINDS`, also used by `prompts.ts:552` and `ui-blocks.ts:176-183`); shared `delete_vault_item` for all kinds.
- Login use of the same tools: `list_logins` (`browser-tools.ts:283-288`) and `submit_secret` (`:230+`) go through `PasswordVault` (`vault-service.ts:457-490`), independent of cards.
- Billing-address link lives on a CONTACT-adjacent field: contacts stay; only `billingContactId` on cards goes. Contact delete cleans card links (`vault-service.ts:790-792`).
- Shared contracts: `VaultItemKind`/`VaultItemSummary`/`VaultSaveInput` unions (`ipc-vault.ts:11,98,108-133`), `hostVaultItemFields` switch (`:442-505`), `VAULT_SECRET_KEYS` (`:422`), `VaultSecretField` (`:47`) and the reveal field enums in `vault-v1..v4.ts` (`:113,106,113,120`) are shared with `password` and `key`.
- Shared UI: `VaultPanel` list/search/dialog (`:413-416` count/visible; `ItemDialog` `:1059`; `ItemMenu` `:888`), `VaultAgents.tsx` (agent scope), `SlidingTabs`, `ConfirmDialog`, two-step codes (`vault-two-step.tsx`), `NewItemMenu` (`:964`); `VaultRequestCard` shared by login/contact/apiKey; `UiBlockPrompt.tsx` shared with API key requests.
- Server Settings > Vault tab, `vault-v1..v4` capabilities and routes are shared with logins/contacts/apiKeys (cards must be filtered in place, not by dropping capabilities).
- Shared browser plumbing: `CardValueScrub` (also scrubs submitted passwords), `redactText`/`registerSecretValues` (also used for passwords/keys), `browser-host.ts` tab secret state (`secret`, `secretShown`, `secretDocument`) alongside `filledCard`.
- Shared agent plumbing: `VaultItems` interface also serves `saveLogin`, `saveApiKey`, `addEntered` (`src/backend/vault-items.ts:91-121`); `AttentionRegistry.#noteVaultChange`; `agent-api-keys.ts` (API keys only).
- Link (decide in/out): the Link account row lives in the Cards tab and Cards-only copy (`VaultPanel.tsx:577-587`, `VaultLinkAccount.tsx`, `ServerVaultPanel.tsx:37-52,78`), tool `request_link_payment`, services `src/main/link-account-service.ts`, `src/main/link-account-store.ts`, `src/main/link-auth.ts`, `src/main/ipc/link-account-handlers.ts`, `src/backend/link-wallet.ts`, `application-services.ts:1750-1755,2181`. It depends on third-party hosts documented in `docs/e6/upstream-hosts.md:823,903,908`.

**Surprises and flags for the plan**
1. There is NO hide gate for `openbot_browser` tools. A direct dynamic call (`namespace: "openbot_browser"`, `tool: "fill_card"`) is not catalog-checked (`openbot-tool-router.ts:856`); it is blocked only if the tool is removed from `BROWSER_TOOL_DEFINITIONS` (parse throws) or a new refusal is added next to `centralToolRefusal`.
2. Hiding in the UI alone leaves the "All" tab showing cards, since all kinds arrive in one `items` list (`VaultPanel.tsx:111,413-416`).
3. Admin Team API `reveal` returns raw card numbers/security codes (`route-vault.ts:115-116`); a hide must filter on the host, not just in the client.
4. `cards` is required in the stored schema (`vault-store.ts:69`); removing it from the schema could make existing files "unreadable" or drop stored cards at next write (Effect Schema ignores excess keys by default; runtime behavior unverified). Hide, do not remove, the storage field.
5. `tool-guidance.ts:51-52` carry checkout/card text in the core guidance of every browser tool, not only the vault block (`:68`).

## Parked documents

T12 (ENG-346) removed these pages because their subject is not in this build. Git keeps them:
`git show bfe96ba0:<path>` shows a page as E6 imported it from OpenBot. After the import E6 changed
only `docs/RELEASING.md` and `docs/hosted-servers.md`: `git log -p bfe96ba0.. -- <path>` shows those
changes. When a page returns, check it against the E6 build before you restore it: it names
OpenBot's services, images and repository.

| Page | What it described | Returns in |
| --- | --- | --- |
| `docs/docker.md` | OpenBot's server images and containers | Servers phase |
| `docs/self-hosting.md` | Remote access with your own account service and relay | Servers phase |
| `docs/self-hosted-server.md` | The Linux server install | Servers phase |
| `docs/umbrel.md` | The Umbrel app | Servers phase |
| `docs/aws-ecs.md` | A server on AWS ECS | Servers phase |
| `docs/status-webhooks.md` | Webhooks of OpenBot's status page | Servers phase |
| `docs/hosted-servers.md` | OpenBot's hosted servers: how they run, their billing and their pool | Servers phase |
| `docs/remote-session-deployment.md` | Deployment of OpenBot's relay services for concurrent remote sessions | Servers phase |
| `docs/RELEASING.md` | OpenBot's release pipeline | Release phase: E10 writes E6's |

`docs/RELEASING.md` also held steps that E6 still needs when it writes its own: how to pin each
provider tool, Bun and the Computer Use driver, the post-update notes and their translations, and the
preflight checklist. The rules for release notes moved to
[changelog.d/README.md](../../changelog.d/README.md).

Some scripts, workflows, install and container files and the parked website still name these pages or
link to OpenBot's copies of them.

Left for E10: `src/renderer/src/features/updates/whats-new-releases.json` and its translations still
hold OpenBot's release notes. No screen mounts that dialog, so T12 did not change them.
