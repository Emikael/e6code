# ADR (draft): running E6 Code 2 without a central API

Status: Accepted provisionally by the Manager on 2026-11-24, under the maintainer's Phase 1 authorization; the maintainer can override. Task: ENG-351 (T7).
Decisions behind it: REL-1 (release 1 has no accounts, server joining, invitations or remote access), SVC-1 (no request to OpenBot services, loopback listeners only).

How to read the evidence: every `file:line` is relative to the repository root, at `e6-next` = `c468c58f`. Lines marked ✔ I read myself. The rest come from a static read by a helper and were not re-checked one by one; the Stage 1 spike (below) re-checks them before code. Nothing was run.

## Decisions

- Option A (section 3): one compile-time capability `CENTRAL_SERVICES_AVAILABLE = false` and an in-process `LocalAccountManager`.
- All 8 product questions (section 6) take the recommended default.
- Ownership: analytics UI, consent, links and the MCP OAuth relay (including its saved and bundled app registrations and metadata fallbacks, `src/backend/mcp-oauth-provider.ts:64-70,1183`) go to T8, loopback OAuth stays. Chat-bridge connectors (Slack, Discord, Telegram, WhatsApp) and the hosted-sites UI go to T14. Billing, credits and referral removal go to T9; stage 2 only hides their tabs. T7 stage 1 still guarantees that the Signal ingress and the analytics transport never send a request, because SVC-1 is T7's done-when.
- The local profile is a presentation and local-settings identity only. Central credentials, URL resolution, authorized and unauthorized requests and downloads all fail closed, and central-only services reject on their own, whatever the UI shows.
- The local host is provisioned separately and starts with `startLoopbackOnly`; `passwordOwner` is not a startup policy. No real account is activated, so the local data stays claimable by a later release.
- With the policy off, the hosted and server modes are refused at startup and the dev-remote role is ignored.

## 1. Context

### 1.1 What reaches the central API

The default API URL is `https://api.openbot.run` when packaged and `http://127.0.0.1:3100` in a dev build; `OPENBOT_AUTH_API_URL` overrides it (`src/main/account-service-access.ts:46-50` ✔). The account client `CentralAuthManager` is always built (`src/main/application-services.ts:1155-1161` ✔).

| When | Request | Evidence |
| --- | --- | --- |
| Start, no stored session | `GET /health/live`, then state `signed_out` | `src/main/central-auth-manager.ts:1612` ✔ |
| Start, stored session | `GET /v1/me` (confirmed in the background; a 401 ends the session) | `central-auth-manager.ts:1620-1625` ✔ |
| Start, API down | 3 s timeout, 30 s of retries, state `error` / `auth_api_unavailable`, then a retry loop at 5 to 60 s that never ends | `central-auth-manager.ts:152-155,1532-1581,2541-2565` |
| Every focused-window interval | `GET /v1/me` (profile refresh) | `application-services.ts:1171-1205` |
| 15 s after start, then every 6 h (packaged, not a child server) | `GET /v1/app/minimum-version` (`RequiredUpdate`, not behind `UPDATES_AVAILABLE`) | `src/main/required-update.ts:9-10,49`, built at `application-services.ts:4145-4155` ✔, started at `src/main/index.ts:1669` |
| Signed in | `GET /v2/remote/hosts/` (remote directory sync), `connectActiveServer()` | `src/main/remote-server-manager.ts:2630-2665`, `index.ts:1652-1656` |
| Shell mount, before the auth check | hosted-server list (runs on mount; a signed-out call fails locally with no request), then credits summary and owner-transfer list when signed in | `src/renderer/src/features/servers/servers-context.tsx:248,276`, `window-page-context.tsx:49`, `WorkspaceOverlays.tsx:131-162` |
| Only when a holder exists | Signal route tickets (Slack, Discord, Telegram, webhook, GitHub) and the Signal socket | `src/main/signal-ingress.ts:82-106,437-453`, `central-auth-manager.ts:739-935` |
| Only when the host is enabled | host register, ticket, WebRTC gateway (auto-start on launch, or by mobile connect) | `index.ts:1692-1712`, `src/main/host-service.ts:1026-1130`, `mobile-connect-host.ts:63-70` |
| Never as a literal | `signal*`, `turn*`: the URLs arrive inside `/v2/remote/hosts/:id/ticket` and Signal messages. `hooks.openbot.run` appears only in preview mock data (`src/renderer/src/preview/mock-workflows.ts:41`) | — |

Not in the T7 host list, but also an OpenBot-owned contact: `analytics.openbot.run` (`packages/telemetry/src/transport.ts:13`, `src/main/analytics.ts:52`) and `https://openbot.run/oauth/mcp-callback` plus `/oauth/mcp-client.json` (`src/backend/mcp-oauth-provider.ts:51,55`). See the product questions.

### 1.2 Does the app reach a usable state without the API today? No.

- The whole workspace sits behind a signed-in account. With no account the app shows `AccountLogin` (`src/renderer/src/AppView.tsx:96-124` ✔); `workspaceShown` also needs a signed-in account (`AppView.tsx:63-64` ✔).
- A fresh install with the API unreachable ends on "Service unavailable" with a Retry button (`packages/ui/src/features/account/AccountLogin.tsx:131,429-458,484`) and can never pass the gate. A returning user with a stored session starts `signed_in` from the cached user and works offline (`central-auth-manager.ts:1620-1624` ✔).
- A `signed_out` state exists, but it only drives the login screen and the language step (`AppView.tsx:69-70` ✔). There is no signed-out workspace and no local-only mode.
- `getSignedInUser()` throws a 401 when not signed in (`central-auth-manager.ts:323-328` ✔). `HostService.configure` and `start` call it (`src/main/host-service.ts:812`, `:1040` ✔), so the local host cannot start signed out.

### 1.3 Does anything local depend on an account identity?

| Item | Finding | Evidence |
| --- | --- | --- |
| Renderer | `WorkspaceShell`, overlays and conversations take the `account` as a non-null prop and read `.email` and `.chatColor` for the user's chat identity. About 25 files use `useAuth()` / `centralAuth()` / `signedInAccount()` | `AppView.tsx:96-124`, `WorkspaceConversation.tsx:558-559`, `WorkspaceChannelConversation.tsx:160-161`, `team-context.tsx`, `server-scope.tsx:48,162-435` |
| TeamStore | The host record is keyed by owner account id. A host without an owner account is supported (hosts that predate accounts, and child servers); a later sign-in claims it | `src/main/team-store.ts:229-230,289-291,305-321,396` ✔ |
| HostService | A `passwordOwner` mode already skips the account checks and the central registration. It is on only for child servers (`localServerChild !== null`) | `application-services.ts:3422` ✔, `host-service.ts:870-883,1663,2017` |
| Team API auth for local clients | A local token checked by the store (`store.authenticate(token)`), not a central ticket. Central tickets matter only for remote hosts | `src/main/team-api-server.ts:666,719,845` ✔ |
| Database | `member_id` and `sender_member_id` columns hold local team member ids, not account ids; `owner_id` at `0008-baseline.ts:216` is a polymorphic attachment owner, not a team-member foreign key. No migration reads an account | `src/backend/migrations/0008-baseline.ts:216,249` |
| Agent ownership, migrations | No account id found in agent or thread tables (the `account_id` hits are provider accounts for model providers) | `src/backend/agent/provider-accounts.ts` and others |
| Analytics | The analytics answer follows the account (`accountAnswer`, `followAccount`, and it is sent to the account) | `src/main/analytics-preference-service.ts:45-47,80-95`; the transport gate is `application-services.ts:3505-3511` |

So the local data does not depend on central accounts. The dependence is in the renderer's `account` prop and in `HostService` / `TeamStore`.

### 1.4 What the app listens on

The app's own servers (Team API, automation, remote viewer proxy, loopback callback, routine feed, MCP bridges) all bind `127.0.0.1` through `listenLoopback`. The Team API is loopback-only in effect only once the remote entry points of its store are off: it also accepts in-memory remote sessions, and HTTP redeems tickets, invitations and passwords (`src/main/team-api-server.ts:1051-1120`, `src/main/team-store.ts:971,1283`). Stage 1b removes them from the local-only wiring (`src/main/listen-loopback.ts:19` ✔, `team-api-server.ts:642`, `automation-server.ts:148`, `remote-viewer-proxy.ts:140`). Server mode uses a unix socket (`src/main/server-mode.ts:125`). One exception: the server setup page binds `0.0.0.0`, only in the OpenBot container install mode with `OPENBOT_SETUP_PAGE_PORT` (`application-services.ts:4256` ✔). The dev services bind `0.0.0.0`: `scripts/dev-services.ts:587,598` (✔ read) and `remote/api/src/config.ts:139` (✔ default).

## 2. Feature map

"Flag" below means one compile-time capability (see option A). Sizes are rough line counts from the helper.

| Feature | User-visible entry points (renderer) | Main and backend | What breaks without the API | Proposed handling |
| --- | --- | --- | --- | --- |
| Sign-in and accounts | `AppView.tsx:96-124` login gate; `AccountLogin.tsx:54`; Settings tabs `profile`, `billing`, `referral`, `mobile-connect` (`settings-tabs.ts:146-173`); `PersonalSettingsLink` (`SettingsPageFrame.tsx:128-147`); chat colour (`SettingsModal.tsx:308-338`); onboarding sign-out (`InitialSetup.tsx:192-199`); command palette (`global-search-sources.ts:152-161`) | `central-auth-manager.ts` (2,833 lines: `/v1/auth/*`, `/v1/me*`), `ipc/account-handlers.ts:31-95`, IPC group `auth:*` (`ipc-endpoints.ts:1441-1473`); about 3.6k lines main, 4.3k renderer | New install cannot pass the gate (1.2) | Replace with a local account (option A). Hide login, sign-out, billing, referral, mobile tabs. Keep a local profile (name, colour) |
| Hosted servers | Server rail "+" (`ServerRail.tsx:359-476`), `ServerMenu`, `AddServer`, `HostedUpsell`, `PlanReminder`, `InstallServer`, `RestartServer` (`WorkspaceOverlays.tsx:110-123,226,293,340-457`), paywall (`WorkspaceShell.tsx:148-215`), upgrade card (`WorkspaceSidebar.tsx:363`), Sites tab (`ServerSettingsModal.tsx:272`) | `hosted-server-service.ts:61` (`/v2/hosting/*`), `hosted-server-bootstrap.ts`, `hosted-site-service.ts:90` (`/v1/sites/*`), agent tools `list_sites` etc. (`openbot-tools.ts:291-320`); about 1.6k lines main, 0.8k backend, 3.4k ui | Errors are swallowed; `available` stays false and the add action falls back to the invite dialog (`servers-context.tsx:276-282`) | Hide behind the flag. Remove the 4 agent site tools from the tool list. Keep code |
| Server joining and invitations | `JoinServerDialog.tsx`, `AddServerOverlay`, first-run "existing servers" (`FirstRunFlow.tsx:146-152,397`), invite path in setup (`AppView.tsx:140-170`), members and invites (`ServerMembersSection.tsx:285-700`), command palette (`global-search-sources.ts:178-186`), deep-link join (`app-bootstrap.tsx:16-26,74-85`) | `remote-server-manager.ts` (2,799 lines: `join` `:975`, `previewInvite` `:1212`), `deep-link-router.ts:9-33`, `/v1/team-auth/redeem`, `/v1/team-invitations/email`, `/v2/remote/invites/*` (`central-auth-manager.ts:1136-1498`); IPC `servers:*` (`ipc-endpoints.ts:1803-1840`) | Join and preview show inline errors | Hide entry points. Make the `e6code2://join` handler ignore invites. Keep the local-server code path (`attachLocalServer` `:1142`) |
| Team and remote peers | Members tab, owner-transfer prompt (`WorkspaceOverlays.tsx:131-162`), "make this computer reachable" switch (`ServerMembersSection.tsx:449-457`), host-key rotation, Transfer tab (`ServerSettingsModal.tsx:280,930`) | `team-webrtc-bridge.ts` (hidden window), `host-service.ts:1026-1130` (register, ticket, WebRTC gateway), `signal-ingress.ts`, `team-api-server.ts` (3,093 lines, serves local too), `instance-transfer-service.ts`; IPC `host:*`, `host-admin:*`, `instance-transfer:*` | Peers offline; `HostService.start` ends in phase `error` | Never start the central registration, ticket or gateway (stage 1). Keep the local Team API. Hide the publish switch and member UI. Instance transfer is kept (decision 8, resolved in stage 3): it is local-file work and copying between this computer's servers |
| Remote desktop | Header button (`ConversationHeader.tsx:165-176`, remote servers only), overlay (`WorkspaceOverlays.tsx:1151-1190`), server settings "desktop" (`ServerSettingsModal.tsx:278,824-833`), setup offer (`ServerMembersSection.tsx:459-478`), tray label (`background-tray.ts:30-35`) | `remote-desktop-manager.ts`, `remote-screen-gateway.ts` (1,443), `sunshine-moonlight-runtime.ts` (1,453), `remote-viewer-proxy.ts`; ICE servers from Signal (`application-services.ts:3479-3492`); packaged assets `native-runtime.lock.json:388`, `electron-builder.yml:103-104,133-134,158-159`, `vendor/remote-desktop`; about 5.4k lines | Connect fails; `error.app.iceServersMissing` | Hide, and **remove the runtime from packaging** (stage 4); this is the nightly-labs download that blocked T6's packaged check |
| Remote sessions and mobile connect | Settings "mobile-connect" tab, sidebar mobile card (`WorkspaceSidebar.tsx:321-332`), `keepRemoteSessions` row (`settings-tabs.ts:200`) | `central-auth-manager.ts:392-575,944-1122` (`/v1/mobile-auth/*`, `/v2/remote/sessions/*`, JWKS `/.well-known/jwks.json:1110`, push and live-activity), `mobile-connect-host.ts`, `push-notifications.ts`, `live-activity-push.ts`; IPC `auth:*mobile*` | QR needs a published host; push runs only when a phone is registered | Hide; never publish the host. `apps/mobile` is not part of release 1 |
| Agent and skill marketplace | Sidebar topbar button (`SidebarTopbar.tsx:125`), command palette (`global-search-sources.ts:136-141`), page rail (`WorkspacePageRail.tsx:117`), overlay `MarketplaceOverlay` with tabs `apps`, `agents`, `skills` (`marketplace-view.ts:31-33`) | `agent-marketplace-service.ts` (`/v1/marketplace/agents/*`), `skill-marketplace-service.ts` (`/v1/skills/*`), `agent-template-service.ts` (`/v1/agent-templates/*`); the `apps` tab uses the bundled catalog `resources/plugin-catalog` (`application-services.ts:1970-1971`) | `agents` and `skills` tabs fail; `apps` works locally | Keep `apps`. Hide `agents` and `skills` tabs and agent publish and share (`AgentSettingsPanel.tsx:578-611`). Product question 1 |
| Feedback | No renderer entry; an agent tool only | `feedback.ts:57-116` (`/v1/feedback`, `/v1/feedback/similar`), `signedIn()` gate | Returns nothing when signed out | Tool reports "not available"; hide it from the tool list |
| Routine webhooks and messaging relays | Workflow webhook trigger node (`WorkflowTriggerNode.tsx`), connectors for Slack, Discord, Telegram, webhook, GitHub (`src/renderer/src/features/connectors/*`) | `signal-ingress.ts`, route tickets `/v2/remote/hosts/:id/{slack,discord,telegram,webhook,github}-route` (`central-auth-manager.ts:739-935`); webhook URLs come from the API (`workflow-store.ts:332`) | A holder makes the socket open and fail | Hide those triggers and connectors; schedule and file triggers stay. Product question 3 |
| MCP OAuth relay | MCP server sign-in in Settings | `src/backend/mcp-oauth-provider.ts:51,55` (`https://openbot.run/oauth/mcp-callback`, `/oauth/mcp-client.json`); loopback proxy `src/backend/mcp-oauth-proxy.ts:159-165`; app redirect `e6code2://mcp-auth` (`deep-link-router.ts:15`) | Servers that need the relay fail to sign in | Product question 2 |
| Billing, credits, license, referral | Settings `billing`, `referral`; credits page; server menu credit cards | `Billing/Credits/License/ReferralDesktopService` (`application-services.ts:1251-1258`), `/v1/me/billing*`, `/v1/me/credits*`, `/v1/me/license*`, `/v1/me/referrals`, `/v1/media/*` | Local failure when signed out | **T9's.** Marked only; hidden with the account tabs |
| Deep links | Scheme `e6code2` only (`electron-builder.yml:5-8`, `index.ts:1221`). `openbot://` survives only inside the mobile-connect QR contract, company sign-in and live-activity URLs (`packages/contracts/src/mobile-connect.ts:1,70`, `company-sign-in.ts:3`, `packages/team-client/src/live-activity-props.ts:82`) | `index.ts:1407-1440` (`open-url`, `second-instance`), `deep-link-router.ts:9-33` | Invites and MCP callbacks only | Keep the scheme (MCP callback is local); route `join` to nothing |
| Updates | Settings → Updates | T6: off (`update-policy.ts`) | — | Done in T6. `RequiredUpdate` is still built (see 4) |

## 3. Options

| | A. One compile-time capability plus an in-process local account | B. Local stub of the API (a loopback server) | C. Delete the features |
| --- | --- | --- | --- |
| Idea | `CENTRAL_SERVICES_AVAILABLE = false` in one policy file, like `UPDATES_AVAILABLE`. When off, `createCentralAuthManager` returns a `LocalAccountManager`: same interface, state always `signed_in` as one fixed local user, every network method fails locally without a request. Hide entry points with one renderer flag (from `appInfo`). Gate host publishing, ticketing and Signal | The app keeps its client; a small server on `127.0.0.1` answers `/v1/me`, `/health/live`, and so on | Remove the account, hosted, remote, marketplace and relay code |
| Diff size | Medium: 3 to 4 reviewable stages | Medium, but a new always-on listener and a lying API | Very large (the helper counted about 15k lines of main client code, 28k of protocol contracts, 14k in `team-client`, plus `remote/`) and shared with local operation (`team-store`, `host-service`, Team API) |
| Meets SVC-1 | Yes: no request is possible because the client never builds one | Requests exist, only to loopback; a new listener to defend and test | Yes |
| Renderer `account` prop (25 files) | Unchanged: local user satisfies it | Unchanged | Large rewrite |
| Later release with accounts (REL-2) | Flip the capability; `TeamStore` can claim a host that has no account (`team-store.ts:305-321`) | Replace the stub | Re-implement or revert |
| Main risks | The local user must be a stable, clearly non-real id; any missed gate becomes a request (caught by the request-log e2e) | Drift between stub and real API; trust boundary confusion | Regressions in shared code; hard to rebase on upstream |

Recommendation: **A**, with `passwordOwner`-style behaviour for the host so nothing registers centrally. Defer deletion (C) to after release 1, per feature.

Trust-boundary notes for A:
- Local Team API auth is the local token (`team-api-server.ts:666`), so removing central sign-in does not weaken it. All clients on this computer are the owner. That is the same model as child servers (`passwordOwner`).
- Nothing remote can authenticate: no registration, no ticket, no Signal socket, no WebRTC gateway, and the Team API stays on `127.0.0.1`. The tests must prove it (stage 1).
- IPC handlers that assume a signed-in user get the local user. `auth:*` handlers for sign-in, company sign-in, mobile and sessions must reject with a clear local error (`ipc/account-handlers.ts:31-95`). `assertOwnerAccount` passes for the local user; the Stage 1 spike confirms that `HostService.start` (`host-service.ts:1040`) works for it without the central steps.
- The local user must not look like a real account to other code: use a fixed non-UUID id (for example `local-owner`) and no email; analytics preference off.

## 4. Slicing

Each stage is a reviewable diff of about 600 lines or less, with tests first. Stage 1 starts with a short spike (no merge) that re-checks the unverified evidence above: `HostService.start` for the local user, the first-request paths, and the instance-transfer split.

| Stage | Scope | Acceptance criteria | Proof |
| --- | --- | --- | --- |
| **1. Backend gating** | `CENTRAL_SERVICES_AVAILABLE` policy file; `LocalAccountManager` and the one switch in `createCentralAuthManager`; no `/health/live`, `/v1/me`, profile refresh, directory sync, `connectActiveServer`, Signal ingress, host register or ticket, WebRTC gateway, mobile or push; `RequiredUpdate` not built (`application-services.ts:4145`, `index.ts:1669`); `auth:*` account handlers reject locally; analytics off; `HostService` runs local only | Fresh profile starts as the local user with the API URL pointing at a closed port; 0 requests to `api`, `signal*`, `turn*`, `hooks`; Team API on loopback only; one constant, no env var | Unit tests per gated call (spy on `net.fetch`), a static test that nothing in src passes the test seam (like `update-policy.test.ts`), `scripts/e6-no-upstream-e2e.ts` run, both type checks, Biome |
| **2. UI entry points** | Renderer flag from `appInfo`; remove the login gate (`AppView.tsx:96-124`) and the language-step dependency on `signed_out`; a fresh profile sees the language step, then the name step, then the first-run setup (the provider choice, which stays because agents need a provider), then the workspace; hide the entries in section 2 (account tabs, server rail and menus, add, join, hosted upsell, credits, mobile card, header remote button, server settings sections `members`, `roles`, `audit`, `desktop`, `sites` (not `transfer`: it is kept, decision 8), command palette entries, invite path, sign-out in onboarding); local profile (name, colour) | Cold start on a new profile reaches the workspace with no sign-in; none of the hidden entries renders; i18n keys via locale files | Renderer tests per hidden entry (jsdom), `i18n-check`, a dev-app run with screenshots of onboarding, Settings and the sidebar (the Settings → Updates snapshot from T6 goes here) |
| **3. Marketplace, relays and links** | Marketplace `agents` and `skills` tabs and agent publish hidden (keep `apps`); feedback and site tools out of the agent tool list; webhook and messaging-relay triggers hidden; MCP OAuth relay per product question 2; `e6code2://join` handled as "not available"; instance transfer kept (decision 8) | No request from these features; hidden entries absent; agent tool list has no central tool | Tests per item, tool-list snapshot test, request-log e2e |
| **4. Packaging, scripts, CI and cleanup** | Remote desktop runtime out of packaging (`native-runtime.lock.json:388`, `electron-builder.yml`, prepare and verify scripts); then the packaged `--dir` check (bundle id, only the `e6code2` scheme, no `Resources/app-update.yml`, artifact name `E6-Code-2-<version>-<arch>.<ext>`; unsigned arm64, not launched, output deleted); HostManager downloads (`scripts/host-manager-macos.ts:157,170`: remove the release fetch, it is dead since T6); `OpenBot-` names in `scripts/install-server.sh:114`, `scripts/release-upgrade-e2e.ts:188-190`, `scripts/nix-sources.ts:19-22`, `nix/sources.json`, `scripts/hosting/openbot-hosted-update:334`, `scripts/hosting/leaseweb-pool.ts:1147`, `scripts/hosting/pool-archive-e2e.ts:273`, `scripts/hosting/release-boat-template.sh:17`, `.github/workflows/{release,windows-installer-e2e,release-upgrade-history}.yml`; **`scripts/verify-linux-package.ts:178-186` and `.github/workflows/release.yml:461,851` still require updater metadata** (`app-update.yml`, `latest-*.yml`, `--require-update-metadata`), which T6 removed: they must stop requiring it; `docs/architecture/providers.md:411` (the blocklist is bundled, not read from `main`); dev services to `127.0.0.1` (`scripts/dev-services.ts:587,598`, `remote/api/src/config.ts:139`); delete `RequiredUpdate`; Settings → Updates snapshot if not done in stage 2 | Packaged bundle matches the static check; CI no longer expects update files or `OpenBot-` names; nothing binds `0.0.0.0` in dev; no nightly-labs fetch in `bun run package` | The `--dir` check output; `rg` guards in a test (no `OpenBot-` artifact names, no `0.0.0.0` in dev services); `git diff --check`; `verify-linux-package` run on a built tree. If the diff is over 600 lines, split into 4a (assets and package check) and 4b (scripts, CI, docs) |

Items already queued on ENG-351, and where they go:

| Item | Stage |
| --- | --- |
| Packaged `--dir` bundle check (needs the remote desktop assets gone first) | 4 |
| `RequiredUpdate` | 1 (not built), 4 (deleted) |
| HostManager downloads (`scripts/host-manager-macos.ts:157,170`) | 4 |
| Release, install and Nix scripts with `OpenBot-` names | 4 |
| `scripts/verify-linux-package.ts:178` and `.github/workflows/release.yml:461,851` | 4 |
| `docs/architecture/providers.md:411` note | 4 |
| Dev services on `0.0.0.0` (`scripts/dev-services.ts:587,598`, `remote/api/src/config.ts:139`) | 4 |
| Settings → Updates snapshot | 2 (needs an app run) |

## 5. Consequences

- Release 1 has one user, one computer, no network contact with OpenBot services. Nothing from E6 Code 1 or OpenBot data is read.
- The code for accounts, remote and hosting stays in the tree, off by one constant, which keeps upstream merges possible. It is dead code at runtime in release 1; a later cleanup can delete it per feature.
- A new user sees a local profile, not a login. A returning OpenBot account session is never read (the new app has its own folder).
- A missed gate would be a request to an OpenBot host. The request-log e2e (T5) is the guard; it must be part of every stage's proof.

## 6. Product questions for the maintainer

| # | Question | Recommended default |
| --- | --- | --- |
| 1 | Marketplace in release 1: hide it, keep the local `apps` tab, or ship a bundled catalog of agents and skills? | Keep `apps` (bundled plugin catalog, local). Hide `agents` and `skills`. Starter skills already ship in `resources/managed-skills` |
| 2 | MCP servers that need the OAuth relay on `openbot.run`: drop them in release 1, or host an E6 relay? | Drop relay-dependent sign-ins; keep loopback sign-ins (`mcp-oauth-proxy.ts`). No E6 website in release 1 |
| 3 | Routine webhooks and Slack, Discord, Telegram connectors (they need the Signal relay): hide in release 1? | Hide. Schedule and file triggers stay |
| 4 | Analytics (`analytics.openbot.run`): off? | Off, nothing sent (T5 recommended "cut") |
| 5 | Local identity: ask for a display name at first run, or use a fixed "You"? | Ask once in onboarding, editable in Settings; default colour |
| 6 | Will a later release bring accounts back (so the code is kept behind the flag), or is this the product's direction (so delete later)? | Keep behind the flag for now; decide before release 2 |
| 7 | The agent feedback tool needs the API: hide, or point to an E6 issue tracker URL? | Hide in release 1 |
| 8 | Instance transfer between computers (Transfer tab): keep if it is local-file only, else hide? | **Resolved in stage 3: keep.** It needs no OpenBot service. Evidence: `src/main/instance-transfer-service.ts` imports no network, Electron or central-auth code (it has no `fetch`, `http`, `undici`, `centralAuth` or `resolveApiUrl`). In `src/main/ipc/instance-transfer-handlers.ts` the local export, choose and apply use a save or open dialog for a `.zip` (`exportLocal` `:103`, `chooseFile` `:87`, the local branch of `choose` `:300`), and `copy` (`:238`) goes through `routeToServer` (`:230`, `:255`), that is, between this computer's servers. The remote branches (`requireRemote` `:98`, `exportRemote` `:114`, `applyRemote` `:183`) apply only to a server that is not on this computer, which this build does not list. Loopback child servers of this computer are the one exception: they are reached through the remote-coded transfer branch (`routeToServer` through `RemoteServerManager`) when agents are copied between this computer's servers, over `127.0.0.1` only. The `transfer` server settings section is therefore not in `CENTRAL_ONLY_SECTIONS` (`ServerSettingsModal.tsx:285`, test `server-settings-sections.test.ts`) |
| 9 | What do the recovery paths do with a stored webhook trigger? | **Decided in stage 3 fix round 3.** Recovery paths (archive import, version restore and instance transfer) preserve stored webhook triggers as inert and unavailable; only new or reconfigured hooks are refused. The canvas shows such a node as unavailable in this build, with no URL and no create or rotate action, and the backend refuses secret creation and rotation. For instance transfer this covers webhook routines too (ENG-377, provisional): the import keeps each one with its instruction and settings, with no signing secret and no address (`HostEventsService.restoreWebhookRoutine`). Its route is never registered and accepts no delivery or test event. It can be paused or deleted; resuming a paused one and giving it a secret are refused. |
