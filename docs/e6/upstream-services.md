# Upstream services of E6 Code 2

Ticket: ENG-343 (T5). This task only reports. It changes no service behavior; T6 to T9 do that.

E6 Code 2 is a fork of OpenBot. The code still calls OpenBot's services and several third-party services. This page lists each host the app or its scripts call, the decision for it, and where the call is.

## How to read this page

- **Decision.** "repoint to E6" means E6 runs its own service or domain in its place. "cut" means the call goes away. "keep as third-party vendor" means the host belongs to a vendor the user chooses or the app needs (a model provider, GitHub, a CDN), so the call stays. "repoint in the mobile phase" means the call is in the mobile app and moves when that phase starts.
- **Counts.** One count is one source line that names the host. The table comes from `bun scripts/e6-upstream-scan.ts`, so you can run it again. It reads files tracked by git and leaves out tests, stories, preview data, translations, plans, changelogs, licenses, the plugin catalog data (counted in its own section) and this page.
- **Columns.** App is `src`, `packages`, `resources`, `build`, `electron-builder.yml` and the lock files. Tooling and CI is `scripts`, `tools`, `docker`, `nix` and `.github`. Services is `apps` (except mobile) and `remote`. Mobile is `apps/mobile`. Docs is the Markdown files.
- **Evidence from a run.** The section "What the app contacted in a run" comes from one development run of `scripts/e6-no-upstream-e2e.ts` on commit `58ac13b7`, run directory `.openbot-build/e6-no-upstream/255e1550-2244-4469-bf51-f5f91e6f400e/`. A development build differs from a packaged one: an unpackaged app talks to the local Auth API (`src/main/account-service-access.ts:48`), so `api.openbot.run` does not show up in the run, but a packaged app calls it.

The complete list, one row per host with its class, decision and call sites, is the generated appendix [`upstream-hosts.md`](upstream-hosts.md) (`bun scripts/e6-upstream-hosts.ts`). This page explains the groups; the appendix has every host.

## Summary table

| Host | Decision | App | Tooling and CI | Services | Mobile | Docs | First call sites in the app |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| api.openbot.run | repoint to E6 | 3 | 6 | 11 | 0 | 9 | `packages/contracts/src/invite-links.ts:5`<br>`packages/team-client/src/remote-directory.ts:493`<br>`src/main/account-service-access.ts:48` |
| analytics.openbot.run | cut | 4 | 2 | 5 | 2 | 3 | `packages/telemetry/src/transport.ts:13`<br>`src/main/analytics.ts:52`<br>`src/main/content-security-policy.ts:21` |
| signal.openbot.run and the regional homes (signal1, signal2, signal-us, signal-au, signal-sg) | repoint to E6 | 0 | 2 | 33 | 0 | 55 | none in the app |
| turn.openbot.run, turn2.openbot.run | repoint to E6 | 0 | 0 | 4 | 0 | 11 | none in the app |
| hooks.openbot.run | repoint to E6 | 0 | 0 | 0 | 0 | 0 | none in the app |
| discord.openbot.run | cut | 2 | 0 | 1 | 1 | 0 | `src/main/ipc/app-handlers.ts:81`<br>`src/renderer/src/features/web-client/web-provider-admin.ts:153` |
| staging.openbot.run | cut | 0 | 0 | 0 | 0 | 0 | none in the app |
| status.openbot.run | cut | 0 | 5 | 3 | 0 | 6 | none in the app |
| updates.openbot.run | repoint in the mobile phase | 0 | 1 | 3 | 2 | 1 | none in the app |
| routines.openbot.run | cut | 1 | 0 | 0 | 0 | 0 | `src/main/routine-feed-ics.ts:32` |
| openbot-auth-api-test.internal9671.workers.dev (OpenBot test deployment) | cut | 0 | 4 | 1 | 0 | 0 | none in the app |
| *.hosted.openbot.run | repoint to E6 | 0 | 0 | 0 | 0 | 0 | none in the app |
| *.openbot.run (CSP and allow lists) | repoint to E6 | 2 | 0 | 0 | 0 | 1 | `src/main/content-security-policy.ts:21`<br>`src/main/content-security-policy.ts:23` |
| openbot.run (website, downloads, OAuth client metadata and relay, plugin pages) | repoint to E6 | 301 | 43 | 36 | 20 | 72 | `build/entitlements.mac.plist:7`<br>`packages/contracts/src/agent-template-links.ts:1`<br>`packages/contracts/src/invite-links.ts:3` |
| @openbot.run (mail address and social handles) | repoint to E6 | 6 | 2 | 33 | 0 | 11 | `packages/contracts/src/hosted-servers.ts:110`<br>`packages/ui/src/features/social-follow/social-networks.ts:15`<br>`packages/ui/src/features/social-follow/social-networks.ts:18` |
| openbot.site and *.openbot.site (hosted sites) | repoint to E6 | 5 | 1 | 13 | 0 | 1 | `packages/contracts/src/ipc-conversation-events.ts:218`<br>`packages/contracts/src/ipc-conversation-events.ts:243`<br>`src/backend/agent/hosted-site-coordinator.ts:249` |
| github.com/nightly-labs (releases, update feed, HostManager, blocklist, issues, ghcr.io) | repoint to E6 | 19 | 55 | 22 | 2 | 48 | `electron-builder.yml:24`<br>`native-runtime.lock.json:388`<br>`package.json:13` |
| provider runtime downloads (native-runtime.lock.json hosts) | keep as third-party vendor | 50 | 23 | 3 | 0 | 25 | `native-runtime.lock.json:4`<br>`native-runtime.lock.json:48`<br>`native-runtime.lock.json:107` |
| huggingface.co (voice model downloads) | keep as third-party vendor | 13 | 0 | 0 | 4 | 5 | `packages/contracts/src/speech-models.ts:9`<br>`packages/contracts/src/speech-models.ts:41`<br>`packages/contracts/src/speech-models.ts:73` |
| api.github.com, raw.githubusercontent.com, github.com sign-in and apps | keep as third-party vendor | 20 | 15 | 3 | 0 | 19 | `native-runtime.lock.json:508`<br>`packages/contracts/src/hosted-servers.ts:491`<br>`packages/whatsapp/vendor/baileys/src/Utils/generics.ts:240` |
| model providers and their sign-in (Anthropic, OpenAI, Google, xAI, Mistral, Kimi, Cursor, Copilot, Cline, Groq, OpenRouter) | keep as third-party vendor | 29 | 25 | 7 | 0 | 42 | `packages/contracts/src/ipc-mcp-servers.ts:13`<br>`src/backend/acp-sign-in.ts:270`<br>`src/backend/agent/codex-model-source.ts:53` |
| messaging services (Telegram, Discord, Slack, WhatsApp) | keep as third-party vendor | 13 | 11 | 9 | 1 | 3 | `packages/contracts/src/ipc-messaging.ts:147`<br>`packages/ui/src/features/marketplace/MarketplaceAppPage.tsx:588`<br>`packages/whatsapp/vendor/baileys/src/Defaults/index.ts:10` |
| Stripe | keep as third-party vendor | 3 | 10 | 6 | 0 | 4 | `packages/contracts/src/billing.ts:347`<br>`packages/ui/src/features/crm/crm-model.ts:182`<br>`src/backend/crm/crm-stripe.ts:114` |
| Apple and Google push and Firebase | repoint in the mobile phase | 0 | 0 | 5 | 4 | 0 | none in the app |

The `openbot.run` row counts 301 app lines because `src/renderer/src/features/settings/marketplace-plugin-catalog.ts` holds 256 links of the form `openbot.run/plugins/<name>`. Without that file the app has about 45 lines. Rows for hosts that only appear in tooling, services or docs have no call site in the app.

## OpenBot-owned hosts

### api.openbot.run (central API) — repoint to E6

The control plane for sign-in, accounts, hosted servers, the agent marketplace, feedback, billing and invites.

- Default API in a packaged app: `src/main/account-service-access.ts:48`. An unpackaged app uses `http://127.0.0.1:3100`. `OPENBOT_AUTH_API_URL` overrides both.
- Origin that invite links must come from: `packages/contracts/src/invite-links.ts:5` and `:156`; `packages/team-client/src/remote-directory.ts:475` and `:493`.
- Agent marketplace through the API (`/v1/marketplace/agents`): `src/main/agent-marketplace-service.ts:112`, `:122`, `:135`, `:147`, `:194`, `:334`.
- Feedback (`/v1/feedback`): `src/main/feedback.ts:65`, `:82`.
- Tooling: `scripts/publish-production-catalog.ts:16`, `scripts/hosting/setup-account-server.ts:19`, `scripts/hosting/leaseweb-pool.ts:73`. Service source: `apps/auth-api`.

### analytics.openbot.run (OpenPanel) — cut

Product analytics. The main process, the windows and the telemetry package send events here.

- `src/main/analytics.ts:52` (client at `:490`), `src/renderer/src/analytics.ts:37` (clients at `:852`, `:887`), `packages/telemetry/src/transport.ts:13`.
- Allowed by the window policy: `src/main/content-security-policy.ts:21`.
- Development builds send to a local sink when `OPENBOT_ANALYTICS_CAPTURE_URL` is set (`src/main/index.ts:298`). The run below did that: 45 requests went to the local sink and none to `analytics.openbot.run`.
- Mobile: `apps/mobile/src/features/analytics/mobile-analytics.ts:59` (mobile phase). Services: `apps/auth-api/src/lib/analytics.ts:35`, `apps/auth-api/src/server/account-analytics.ts:32`, `apps/auth-api/src/server/sales-analytics-delivery.ts:13`.
- Why "cut": E6 has no collector yet, so the safe state is no telemetry. If E6 wants analytics later, that is a new decision, not a repoint.

### signal.openbot.run and regional homes, turn.openbot.run, turn2.openbot.run (Remote and team connections) — repoint to E6

WebRTC signaling and TURN relays for remote desktop, remote sessions and team peers.

- The app does not hard-code the signal host. It reads `signalUrl` from the API bootstrap (`src/main/signal-ingress.ts:509`) and the window policy allows `wss://*.openbot.run` (`src/main/content-security-policy.ts:21`, `:23`). In development it comes from `REMOTE_SIGNAL_URL` (`scripts/dev-services.ts:591`).
- Regional Signal homes `signal1`, `signal2`, `signal-us`, `signal-au`, `signal-sg` are set in `apps/auth-api/wrangler.jsonc:55` (service, not the app).
- Source and deploy files: `remote/README.md:176`, `remote/.env.example:3`, `scripts/team-webrtc-live-smoke.mjs:7`, `scripts/github-app/manifest.json:6`, `apps/slack-app/*/manifest.json`.
- Why "repoint": remote and team features depend on a relay. The alternative is to cut those features, which is a product decision for the Manager.

### hooks.openbot.run (routine webhooks) — repoint to E6

Only preview data names it in the app (`src/renderer/src/preview/mock-workflows.ts:41`, a mock). Real webhook URLs come from the API. Repoint with the API.

### discord.openbot.run, status.openbot.run, staging.openbot.run and the OpenBot test worker — cut

- `discord.openbot.run` is a link that opens in the browser: `src/main/ipc/app-handlers.ts:81`, `src/renderer/src/features/web-client/web-provider-admin.ts:153`; mobile `apps/mobile/src/features/settings/screens/support-settings-screen.tsx:18`. It is OpenBot's community.
- `status.openbot.run` is OpenBot's status page (CI and docs only: `.github/workflows/status-page.yml`, `apps/auth-api/src/lib/landing-links.ts:48`).
- `staging.openbot.run` appears only in story text; no code calls it: `src/renderer/stories/ConversationHeader.stories.tsx:22`, `:47`.
- `openbot-auth-api-test.internal9671.workers.dev` is OpenBot's test deployment of the API, named in the Slack app's development manifest (`apps/slack-app/development/manifest.json:18`). Not in the app.

### updates.openbot.run (mobile app updates) — repoint in the mobile phase

`apps/mobile/app.json:260` (Expo update manifest) and `.github/workflows/mobile-updates-deploy.yml:74`. The signing certificate for those updates is `apps/mobile/certs/certificate.pem`; it moves together with this host.

### routines.openbot.run — cut (not a request)

It is the domain part of an iCalendar UID, not a call: `src/main/routine-feed-ics.ts:32`. "Cut" means the name goes away from the code; use an E6 domain in the UID so calendars do not mix the two products.

### openbot.run website pages, mail address and social handles — repoint to E6

The website supplies the download page, privacy and terms, the changelog, guides, plugin pages, join links, the web app and the OAuth client metadata.

- Download and release links: `src/main/download-url.ts:1`.
- Opened in the browser: `src/main/ipc/app-handlers.ts:64`, `:79`, `:80`; `src/renderer/src/features/onboarding/FirstRunFlow.tsx:33`, `:34`; `src/renderer/src/features/servers/AddServerOverlay.tsx:52`, `:53`; `src/renderer/src/features/server-setup/ServerSetupScreen.tsx:18`; `src/renderer/src/features/updates/WhatsNewOverlay.tsx:29`.
- Link origins used to parse deep links: `packages/contracts/src/marketplace-links.ts:1`, `agent-template-links.ts:1`, `plugin-links.ts:1`, `invite-links.ts:3`; `build/entitlements.mac.plist:7` (`applinks:openbot.run`).
- Plugin detail links, 256 of them: `src/renderer/src/features/settings/marketplace-plugin-catalog.ts`.
- Contact mail address `hello@openbot.run`: `packages/contracts/src/hosted-servers.ts:110`. The Threads and Instagram handles `@openbot.run` (profile links in the follow prompt): `packages/ui/src/features/social-follow/social-networks.ts:15`, `:18`; `src/main/ipc/app-handlers.ts:85`.

### MCP sign-in client metadata and relay (openbot.run/oauth) — repoint to E6

This one is functional, not a link. When a user signs in to an MCP server, the app presents `https://openbot.run/oauth/mcp-client.json` as its client ID and sends the provider's redirect through `https://openbot.run/oauth/mcp-callback`.

- `src/backend/mcp-oauth-provider.ts:51` (client metadata), `:55` (relay), `:69` (the built-in client's redirect URL), `:810` and `:811` (`client_uri`, `logo_uri`).
- If this is not repointed, MCP sign-ins by E6 users depend on OpenBot's website.

### openbot.site and *.openbot.site (hosted sites) — repoint to E6

Agents publish small public sites here through the API.

- Host check and parsing: `packages/contracts/src/ipc-conversation-events.ts:218`, `:243`; `src/backend/agent/hosted-site-events.ts:60`; approval texts at `src/backend/agent/hosted-site-coordinator.ts:249`, `:264`. Service source: `apps/site-router`.

### *.hosted.openbot.run (hosted servers) — repoint to E6

Hosted OpenBot servers use `<id>.hosted.openbot.run`. No app line hard-codes it (story and preview data only); the names come from the API. Repoint with `api.openbot.run`.

## GitHub: nightly-labs and the update feed — repoint to E6

The 19 lines in the app. The table lists each purpose; five more lines are guidance text for the feedback tool (`src/backend/agent/openbot-tool-router.ts:1375`, `:1538`, `:1542`, `:1546`; `src/backend/agent/tool-guidance.ts:176`). Each is an owner and repository name that must change when E6 has its own GitHub organization.

| Purpose | Call site |
| --- | --- |
| Update feed of the packaged app. Removed in T6: `publish: null` in `electron-builder.yml:22`, so the package has no `app-update.yml` | `electron-builder.yml:22` |
| Host manager release check, `releases/latest/download/latest*.yml`. Switched off in T6; the URL stays in the code and is unreachable | `src/main/host-release-service.ts:129` |
| Download page | `src/main/download-url.ts:2` |
| Blocklist of provider runtime versions. Since T6 read from the bundled `provider-runtime-blocklist.json`, no fetch | `src/main/provider-runtime-releases.ts:10` |
| Remote desktop runtime assets, a release of the repository | `native-runtime.lock.json:388` |
| Help and project links | `src/main/ipc/app-handlers.ts:71`, `:82`; `src/main/newer-database-recovery.ts:26` |
| Feedback issues (the repository and the issue form) | `packages/contracts/src/feedback.ts:5`, `:7` |
| Server install script | `packages/contracts/src/hosted-servers.ts:491` |
| Hermes import skill id | `packages/contracts/src/ipc-agent-import.ts:11` |
| Package metadata | `package.json:13`, `:16` |

Tooling and CI hold 55 more lines (HostManager downloads in `scripts/host-manager-macos.ts:157`, `:170`, the hosting pool `scripts/hosting/leaseweb-pool.ts:1131` to `:1152`, the Docker image `ghcr.io/nightly-labs/openbot`, the Umbrel files under `docker/umbrel`, and the CI guards `github.repository == 'nightly-labs/openbot'`). `nightly-labs/openbot-laser-flow` is a second repository that CI and `apps/auth-api` check out (`.github/workflows/ci.yml:1435`, `:1531`); decide in the services phase whether E6 needs it.

Before T6, a development run read `raw.githubusercontent.com/nightly-labs/openbot/main/provider-runtime-blocklist.json` once. It was the only nightly-labs contact in the run.

**Updates are off since T6 (ENG-349).** One constant, `UPDATES_AVAILABLE = false` in `src/main/update-policy.ts`, stops every update check, download and install in packaged and development builds (the app updater, the Linux server release check and the recovery updater). It also keeps the Host Manager daemon from fetching or staging releases (`scripts/host-manager-loop.ts`), keeps the app out of the Host Manager stop-for-update handoff (`src/main/host-update-coordinator.ts`) and keeps host events from changing the update status in Settings. The startup check and the relaunch helper do not read the host state files while updates are off, so a stale `stopping`, `installing`, `failed` or `released` state cannot quit or reopen the app. Those files live under `/Library/Application Support/E6 Code 2/HostManager` (`src/main/host-update-files.ts`). When a database comes from a newer version, the app shows a Quit-only dialog that says updates are not available yet, with no OpenBot link (`src/main/newer-database-recovery.ts`). Settings shows that updates are not available yet in this build. Installer files are named `E6-Code-2-<version>-<arch>.<ext>` (and `E6-Code-2-<version>-x86_64.AppImage`, `E6-Code-2-<version>-x64.exe`). The blocklist file is bundled by the build; if it is missing the list is empty, and a file of the wrong shape is refused. Still open: the crash-recovery window and the changed-app-file dialogs still open `openbot.run/download` (`start-recovery-window.ts`, `app-archive-watch.ts`, `start.ts`; not update paths); the server install script, the Nix sources, the hosted update service and the release workflow keep `OpenBot-` names and the nightly-labs release URL (T7 and the release phase); the minimum-version check (`RequiredUpdate`) still asks the central API.

## Telemetry and error reports

**Cut since T8 stage 8a (ENG-352).** One constant, `ANALYTICS_AVAILABLE = false` in `packages/telemetry/src/policy.ts`, makes product analytics and error reports unavailable by construction: no OpenPanel client, report queue, report file or transport is created, whatever the user's choice, the build variant or `OPENBOT_ANALYTICS_CAPTURE_URL`. There is no default collector address left in the code (`HostAnalytics`, the window's analytics, `openPanelTransport`), and the window's content security policy no longer allows `analytics.openbot.run`.

- The first-run "Help make OpenBot better" opt-in, the Settings analytics switch (and its "Permissions" section) and their i18n keys are removed. The Terms and Privacy notice on the first-run screen stays until stage 8b.
- The Electron crash reporter was never an upload: `crashReporter.start({ uploadToServer: false })` (`src/main/index.ts`), so crash dumps stay on this computer.
- The hosted web client (`src/renderer/src/features/web-client`) is unreachable from the desktop app; its analytics consent row and Settings switch are removed, and nothing from it is queued or sent. A returning user's old, unsent consent choice is ignored: no `PUT …/me/analytics` on session restore or sign-in, no write of the stored choice, and `reportNotification` returns at once, so no error report waits in memory (`web-analytics.dom.test.ts`).
- Left in place, inert: the saved analytics preference (`src/main/analytics-preference-*.ts`, a local file) and its IPC. Nothing in the window reads or writes them any more. Delete them together with the mobile analytics in the mobile phase.
- Per-agent and per-host usage analytics (`getAnalytics`, `getHostAnalytics`) are local features of the app, not telemetry, and stay.
- No other telemetry SDK is a dependency of the desktop app or its packages (no Sentry, PostHog or Datadog client). Those names in the catalog data are vendor links.

## Website links and community (T8 stage 8b, ENG-352; decision D1)

One link module, `packages/contracts/src/e6-links.ts`, names the only website E6's own screens link to: `E6_HOME_URL = https://e6code.com` (the `homepage` of `package.json`). Help and guides go there, and so do the setup help, the newer-database recovery guide and the download page. What was removed, because E6 has no account, documentation, changelog, legal pages or community of its own before T12:

- The external destinations the window can ask for are now nine (`EXTERNAL_DESTINATIONS`, `src/main/external-destinations.ts`): the install and sign-in guides of third-party agents (opencode, Claude, Hermes), the Grok export, help, setup help, download and the macOS permission pane. Gone: feedback, report a problem, message, changelog, Discord, GitHub, X, Threads, Instagram, TikTok, Facebook, LinkedIn, Reddit, every "post about OpenBot" destination, and the hosted-server contact address (`hello@openbot.run`).
- The Help menu has one entry, Guides. What's new, the full changelog, Discord, Report a problem and Send feedback are gone, and so is the What's new dialog (`WhatsNewOverlay` is no longer mounted; its notes stay bundled, unshown, until T12).
- The first-run Terms of Service and Privacy Policy notice, the sidebar community card (Discord and X), the social-follow toast, the GitHub star toast, the marketplace app page's Copy link button, and the server-setup page's "open the app" button are removed, with their styles and translations.
- The plugin catalog no longer carries a `shareUrl` per plugin (nothing read it).
- Review fixes (8b): the startup-loop recovery window offers one download link to E6's home page and no "Previous version" (`recoveryRelease`), and `RELEASES_URL` is gone; the content security policy lists OpenBot hosts only when central services are on; the hosted pricing page shows its policy and terms as plain words (no page to open); the Hermes import guide has no install command naming the upstream repository; a stored hosted-site publish event in chat history is plain text while central services are off.
- Kept, with a reason, each keyed to its exact text in `scripts/e6-no-openbot-links.test.ts`: the central-only tools' text, the account service address behind `CENTRAL_SERVICES_AVAILABLE`, the origins that central-only link and invite code compares with, host-name tests in logging and diagnostics, the Linux host release check (off since T6), a route label of the dev request log, the install-server script of the central claim flow, translated messages of screens that are hidden while central services are off, the bundled release notes, and the preview and Storybook fixtures. The hosted purchase page is no longer exempt (its Terms and Privacy pages are gone), and neither is the content security policy (its OpenBot hosts are built from the policy only when central services are on). The test scans `src/` and every workspace package the desktop app bundles (ui, contracts, team-client, logging, telemetry, brand, user-errors, whatsapp, and every language of the messages) with `scripts/e6-openbot-links.ts`: each line as written and with each valid percent escape decoded on its own, cut into link tokens (runs of address characters, so text in any script next to a link is not part of it) (a bad escape elsewhere on the line hides nothing); OpenBot sites, the upstream repository on any GitHub host, and the community and social addresses. Each exemption lists the complete link tokens (a whole host with its sub-domains, or a whole address) that its line may carry, so a new sub-domain, a longer host, a path or a second link on an exempt line is a different token and fails; the messages are counted language by language. It fails on any other link, on an exempt line that carries a second link, on an exemption that no longer matches the exact number of lines it names, and on an exemption inside a window, menu, help, onboarding or settings file.

## MCP sign-in (T8 stage 8c, ENG-352; decision D3)

MCP OAuth is loopback only. The app registers itself with the MCP server with a redirect on this computer (`http://127.0.0.1:28417/mcp-auth`). Removed from `src/backend/mcp-oauth-provider.ts`: the hosted client metadata document (`openbot.run/oauth/mcp-client.json`) and its fallback when registration is refused, the relay page (`MCP_OAUTH_RELAY_URL`), the built-in Meta Ads client that used it, and `logo_uri` in the registration. A client saved by an earlier build with a web address as its client id is dropped. A server that can only use the relay (Meta Ads) shows "not available in this build" (refused before the probe is given a sign-in provider, so no request is made), and so does one whose authorization server reads only a hosted client metadata document (ElevenLabs), unless the user saved a sign-in app for it; one that cannot register the app needs a sign-in app of the user's own. Any request or redirect to an OpenBot site, and any discovered endpoint on one, is refused before it is sent. The stored record of an earlier build is migrated once, when the store loads (a read never writes, so a migration cannot overwrite a newer save): a client whose id is a web address is dropped with its tokens and is never sent to an issuer, revocation included. One local exception stays: the `e6code2://mcp-auth` link, used when the loopback listener cannot start or a saved registration already names it; it is the operating system's link to this app, not an OpenBot service. The catalog smoke skips listings that cannot be signed in to, marked. The two e2e scripts for the relay and the metadata document are deleted; `src/backend/mcp-oauth-loopback.test.ts` covers the loopback path. The silent Test connection (the probe's first request and its transport fallback) goes through `openBotRefusingFetch`: redirects are followed by hand, and a request or a redirect to `openbot.run`, `openbot.site` or a subdomain is refused before it is sent; any other supported MCP address (including http on a private network) works as before.

## Marketplace icons and the free-model source (T8 stage 8d, ENG-352; decision D4)

**Icons.** Opening the Marketplace used to load icons and favicons from about 35 plugin-vendor hosts, which told each of them the user's address (T5: 41 requests). Now an icon is loaded only when it is on this computer (`localIconUrl` in `packages/ui/src/features/marketplace/local-icon.ts`). A relative address is first resolved against the page's own address and accepted only on the same protocol and host (the desktop is served from `openbot-app`, or from the dev server; a page opened from `file:` gets no relative address at all) (so `/\host/x`, `//host/x`, and their tab, newline and encoded variants are refused like any web address); data images are inline; a blob address must belong to the page (its inner address has the page's scheme and host; `origin` is not compared, because every custom scheme has the opaque origin `null`); and of the app's own schemes only `openbot-attachment`, `openbot-avatar` and `openbot-server-logo` count, because main serves those from files. The `openbot-remote-*` schemes are refused: main answers them by downloading the image from a server. The plugin catalog ships no image files, so nothing from it is bundled: its 256 `iconUrl` addresses stay as data and are never loaded. Every app's mark is generated here from its initials on one of five token colours (`IconPlaceholder`: `LI` for Linear, `AA` for Apple apps; the same name always has the same tone). The rule is applied in every place that drew an icon: the app list and page (`PluginIcon`, `AppMark`), the connect and sign-in dialogs (`McpConnectMark`), the skill marks (`SkillMark`, `SkillIcon`, `SkillGlyph`) and the skill preview of an installed skill (`SkillPreview`). The end-to-end run checks three Marketplace surfaces (the Apps list, the page of an app, the list again) by reading their images and resource timing; it waits for the page of the app it opened (the detail view that names that app) and for the list to come back, and fails if either does not appear, and then scopes the request log of the whole run to the Marketplace window (`marketplace-icons` and `marketplace-requests`, both required in the first launch): the renderer made no request off this computer, and the main process contacted none of the hosts that vendors serve icons from (read from the whole catalog, including hosts that are also MCP servers, because Connect is never pressed). Requests are windowed by when they started, not when they finished (the request log stamps `startedAt` from the start of each request), and hosts are compared without port and case (`localhost:5173` is loopback). The run does not press Connect, because that would reach the vendor's MCP server; the connect dialog's mark is covered by unit tests. Not changed: favicons in chat citations are requested from the cited site when a message that cites one is shown.

**"Use free models".** This is the OpenCode provider (`FREE_PROVIDER = "opencode"`). Its command-line tool is downloaded from `registry.npmjs.org` (package `@opencode/cli-*`, source repository github.com/anomalyco/opencode, `native-runtime.lock.json`), and the models are served by OpenCode's own service when the user chooses them. Both are third party and are kept: nothing in this path is an OpenBot-owned host.

## Marketplace and plugin catalogs

- **Agents and skills marketplace.** Listings, installs and submissions go through `api.openbot.run` (`src/main/agent-marketplace-service.ts`, see above). Decision: repoint to E6. Skills can also come from public GitHub repositories (`src/main/github-skill-source.ts:31`, `:32`): keep as third-party vendor.
- **Plugin (MCP app) catalog.** Bundled in the app as `resources/plugin-catalog` (256 plugins; `electron-builder.yml:45`, `:46` copy it to `plugin-catalog`) with its source in `marketplace/plugin-catalog`. It holds 248 MCP endpoint URLs on 248 hosts, 512 icon URLs on 178 hosts (most from `cdn.prod.website-files.com` 54, `is1-ssl.mzstatic.com` 48, `avatars.githubusercontent.com` 46, `framerusercontent.com` 14) and 782 vendor links (website, privacy, terms, docs). Decision: keep as third-party vendor. The user chooses to add an MCP app, and the icon and website hosts belong to each vendor. The 256 `openbot.run/plugins/<name>` pages are OpenBot's pages about them: repoint to E6.
- **Opening the marketplace loads vendor icons.** In the run, clicking the Marketplace button made the window request 35 icon and favicon hosts (41 requests). That is a privacy point for the Manager: each of those vendors sees an IP address when the marketplace opens. Options for a later task: cache the icons in the catalog, or load them on demand.
- **ACP registry.** The list of agent connectors: `src/main/acp-registry-catalog.ts:5` (`cdn.agentclientprotocol.com`), and `raw.githubusercontent.com/agentclientprotocol/registry` in `native-runtime.lock.json:508`. Keep as third-party vendor.

## Provider runtime downloads (`native-runtime.lock.json`)

The app downloads each provider's command-line tool on demand. Hosts and lines in `native-runtime.lock.json`:

| Provider | Source | Line |
| --- | --- | --- |
| Codex | github.com/openai/codex releases | 3 |
| Claude | registry.npmjs.org | 47 |
| OpenCode | registry.npmjs.org, github.com/anomalyco/opencode | 106 |
| Grok | github.com/xai-org/grok-build, x.ai/cli | 169 |
| cloudflared | github.com/cloudflare/cloudflared | 220 |
| cua driver | github.com/trycua/cua | 242 |
| Remote desktop | GitHub release assets (6 URLs); the release is nightly-labs/openbot | 299 (the nightly-labs release is line 388) |
| Bun | registry.npmjs.org, github.com/oven-sh/bun | 395 |
| Antigravity | GitHub release assets (5 URLs); the license page is on antigravity.google | 450 |
| Cursor | downloads.cursor.com, raw.githubusercontent.com/agentclientprotocol | 507 |
| Cline | registry.npmjs.org, github.com/cline/cline | 587 |
| Pi | GitHub release assets (6 URLs, earendil-works/pi) | 646 |
| Muse (Meta) | lookaside.facebook.com/lookaside/muse/download | 1768 (downloads at 1774, 1784, 1794) |
| Kimi | github.com/MoonshotAI/kimi-cli | 1825 |
| Devin | static.devin.ai | 1894 |
| Copilot | GitHub release assets (6 URLs, github/copilot-cli) | 1951 |
| Mistral | GitHub release assets (6 URLs, mistralai/mistral-vibe) | 2008 |

Code: `src/main/provider-runtime-manager.ts`, `src/main/provider-runtime-releases.ts:60`, `:83`, `:203`, `:348`. Decision: keep as third-party vendor, with one exception that repoints to E6: the remote desktop assets (`:388`). The blocklist is bundled since T6 and is no longer fetched. Other tool installers: Bitwarden CLI `src/main/bitwarden-cli-installer.ts:45`, 1Password CLI `src/main/onepassword-cli-installer.ts:48`, yt-dlp `src/main/video-reader.ts:552`, Hermes `src/main/hermes-installer.ts:21`, voice models from huggingface.co (`src/main/voice-model-service.ts:50`, `:82`, `:108`; `packages/contracts/src/speech-models.ts:9`). All keep as third-party vendor.

## Third-party vendors the app calls on purpose — keep

- **Model providers and their sign-in.** Anthropic, OpenAI and ChatGPT, Google, xAI, Mistral, Kimi, Cursor, Copilot, Cline, Groq, OpenRouter. For example `src/backend/acp-sign-in.ts:270`, `src/backend/agent/codex-model-source.ts:53`, `src/backend/cursor-usage.ts`, `src/backend/kimi-usage.ts`, `src/backend/opencode-usage.ts`.
- **GitHub.** Connector and device sign-in (`src/main/github-connector-service.ts:534` to `:584`, `src/main/github-device-flow.ts:6`, `:7`), REST (`src/main/github-rest.ts:29`), skill sources. Since ENG-392 the connector is [hidden](hidden-features.md#the-github-connector-eng-392-entry-github-connector), so it makes no sign-in or connector request in this build.
- **Messaging.** Telegram (`src/main/telegram-files.ts`), Discord (`src/backend/messaging/discord/discord-driver.ts:60` keeps the two download hosts `cdn.discordapp.com` and `media.discordapp.net` in a set, and the file fetches them at `:626` to `:632`), Slack (`src/backend/messaging/slack/slack-web-api.ts`), WhatsApp (`packages/whatsapp/vendor/baileys`: `s.whatsapp.net`, `mmg.whatsapp.net`, `mmg-fallback.whatsapp.net` in its sockets and media code, for example `Socket/socket.ts:776`, `Utils/messages-media.ts:503`).
- **Stripe** for the CRM (`src/backend/crm/crm-stripe.ts:114`) and billing links (`packages/contracts/src/billing.ts:347`). Development builds can point it at another base with `OPENBOT_DEV_STRIPE_API_BASE` (`src/main/application-services.ts:2493`); the run below used a closed local port.
- **MCP servers the user adds, and sites the embedded browser visits.** User choices, not upstream services. The request log never records the embedded browser's pages.

## Other hosts found in the app

A scan for hosts that match none of the groups above (and are not test hosts or plugin-catalog data) found these in the shipped app. The appendix [`upstream-hosts.md`](upstream-hosts.md) has the full list with the class and call sites of each host, including tooling, services and mobile.

- **E6's own domain, already correct.** `e6code.com`: `package.json:18` (homepage) and `src/backend/mcp-oauth-proxy.ts:332` (the website URL in the client information sent to MCP servers). Keep.
- **Plugin icons and links in the window's copy of the catalog.** `src/renderer/src/features/settings/marketplace-plugin-catalog.ts` repeats the plugin catalog as code, with icon hosts such as `cdn.prod.website-files.com` (54), `is1-ssl.mzstatic.com` (48), `avatars.githubusercontent.com` (46), `framerusercontent.com` (14) and about 30 more. Two icons sit on a storage bucket (`storage.googleapis.com`, line 5708) and a public R2 bucket (`pub-f7ae218077e542729e28e6f8f45a9a40.r2.dev`, line 9268). Both look like a vendor's own icon files; who owns the R2 bucket is not verified. Keep as third-party vendor.
- **Vendor help and sign-up links.** `packages/ui/src/features/marketplace/MarketplaceAppPage.tsx:588` to `:598` (WhatsApp, Telegram, 1Password, Bitwarden, Proton: the page links), `src/main/ipc/app-handlers.ts:75` (Hermes docs), `src/backend/agent/usage-pricing.ts:4`, `:7` (OpenAI and Google pricing pages), `packages/ui/src/features/mobile-app/android-play-store.ts:1`. Opened in the browser on click. Keep as third-party vendor.
- **Proton Pass command-line tool: a download, not a click.** `proton.me/download/pass-cli/<version>/<file>` is built at `src/main/password-managers/proton-pass-cli-installer.ts:64` and fetched at `:87` to `:92`. Keep as third-party vendor, like the Bitwarden and 1Password installers.
- **Google quota host for Antigravity.** `cloudcode-pa.googleapis.com` (`src/backend/antigravity-usage.ts:10`) and `daily-cloudcode-pa.googleapis.com` (`:12`, called at `:119` for the quota summary). Requests made by the app. Keep as third-party vendor.
- **Link (Stripe's wallet) sign-in.** `src/main/link-auth.ts:7`, `:8` (`login.link.com`, `api.link.com`). Keep as third-party vendor.
- **Built-in MCP server.** `https://mcp.figma.com/mcp` in `src/backend/mcp-server-store.ts:26`. A user-chosen connector. Keep as third-party vendor.
- **WhatsApp library.** `packages/whatsapp/vendor/baileys` names `web.whatsapp.com`, `google.com` and `stackoverflow.com` in its defaults. Keep.
- **Not hosts.** `github.com.helper` and `github.com.useHttpPath` (`src/main/github-connector-service.ts:42`, `:43`) are git configuration keys.
- **Hosting and signing vendors in tooling.** `api.leaseweb.com` (`scripts/hosting/leaseweb-pool.ts:40`), `boat.dev`, `codesigning.azure.net` (`.github/workflows/release.yml:228`, Windows signing), `api.cloudflare.com` (`apps/auth-api/src/server/signal-entry-failover.ts:6`). Vendors of OpenBot's own operations; E6 chooses its own.

## Mobile app (`apps/mobile`) — repoint in the mobile phase

- `apps/mobile/google-services.json`: removed from the tree before the first push and listed in `.gitignore`, so OpenBot's file cannot be committed again. It held OpenBot's Firebase Android configuration (project `openbot-a3328`, Android package `run.openbot.mobile`), used by push messages and Firebase calls. The mobile build and CI do not require it: `apps/mobile/app.config.js` uses a local file only when it exists, and a build without one ships with no Android notifications. A later Firebase file for E6 stays on the build machine.
- `apps/mobile/certs/certificate.pem`: the certificate for signed mobile updates from `updates.openbot.run` (`apps/mobile/app.json:259`, `:260`, `:261`). Repoint in the mobile phase.
- Other mobile hosts: `api.openbot.run`, `analytics.openbot.run`, `discord.openbot.run`, Apple push (`api.push.apple.com`, `api.sandbox.push.apple.com`), `fcm.googleapis.com`.

## Tooling, CI and services that are not in the app

These run on maintainers' machines or on OpenBot's servers. They matter when E6 copies the whole repository:

- `.github/workflows`: CI health checks against `api.openbot.run` (`ci.yml:1778`), status page, release health, provider canaries, mobile update deploy.
- `scripts/hosting/*`: hosting pool on Leaseweb (`api.leaseweb.com`), Boat templates, `api.openbot.run`.
- `apps/auth-api` (Cloudflare Workers, D1, R2), `apps/site-router`, `apps/status`, `apps/slack-app`, `apps/discord-app`, `apps/telegram-app`, `apps/mobile-updates`: OpenBot's own cloud services and their manifests, with the hosts above and Stripe, Resend, Slack, Discord, Telegram, GitHub App and Cloudflare.
- `remote/`: the Signal and TURN service (`remote/api`, `remote/coturn`, `remote/nginx`).
- Docs only: `README.md`, `PRIVACY.md`, `SECURITY.md` and `docs/` name `openbot.run` and `nightly-labs`; edit them with the rename.

## What the app contacted in a run

Run: `scripts/e6-no-upstream-e2e.ts`, a development build at `58ac13b7`, exit code 0, every step passed. The agent got two Claude messages (the agent's first message and one short turn), the Settings and Marketplace buttons were clicked, nothing was signed in. Report: `.openbot-build/e6-no-upstream/255e1550-2244-4469-bf51-f5f91e6f400e/report.json`. The code after this commit (the reduction of URLs, the override list and the check of log entries, all in `scripts/e6-no-upstream-report.ts`) changes how a report is written, not how the app runs, and is proved by unit tests, not by another app run.

- The request log holds 2,347 requests to 47 hosts (43 outside this machine): 80 from the main process and 2,267 from the windows. 2,225 of the window requests go to `localhost:5173`, the development web server. The rest:
  - Local services: `127.0.0.1:3100` (the local Auth API, 15 requests), the local analytics sink (42 `POST /track`), and `192.168.0.147:3101` (the local Signal service on this Mac's LAN address, 1 request, which failed with `net::ERR_FAILED`).
  - Main process: `registry.npmjs.org` (8, release checks of several provider tools, which run at start and every hour), `api.github.com` (6, runtime release checks), `raw.githubusercontent.com` (2: ACP registry and the nightly-labs blocklist), `static.devin.ai` (2), `x.ai` (2), `api.meta.ai` (1) and `lookaside.facebook.com` (1, Muse).
  - Windows, after the marketplace opened: 35 icon and favicon hosts of plugin vendors (41 requests).
- The written log holds a path for 10 distinct fixed routes only, all on the allowlist: `/track` (42), `/v2/hosting/servers/` (4), `/v1/marketplace/agents/`, `/v1/signal`, `/cli/stable`, `/cli/current/manifest.json`, `/muse-code/channels/muse-stable`, `/lookaside/muse/download/`, the ACP registry file and the nightly-labs blocklist file (1 each). Every other request has the host only.
- No request went to any `openbot.run` host (that includes `api.openbot.run`, `analytics.openbot.run` and `signal.openbot.run`) or to `openbot.site`: 0 of 2,347. The only OpenBot-owned contact is the nightly-labs blocklist on `raw.githubusercontent.com`. This holds for a development build, which defaults to the local Auth API; a packaged build calls `api.openbot.run` and, with analytics on, `analytics.openbot.run`.
- `lsof` saw 69 fork processes in 57 samples (5,555 open paths checked, 0 under OpenBot's folders, no empty or failed sample) and 41 remote peers. 10 are confirmed by the remote address in the request log, 15 are consistent with a logged host by a host-name lookup, and 13 come from child processes and are not in the log by design. **Three Electron peers are unattributed**: `66.33.60.129:443`, `76.76.21.164:443` and `216.150.16.1:443`, all from the one Electron Helper network process. They are in the same address blocks as plugin icon hosts that the log does list on Vercel-range addresses (`www.brex.com`, `www.firecrawl.dev`, `sunra.ai`, `www.revenuecat.com`, `www.agentmail.to`), so they are probably more plugin icon hosts, but this is not verified; a lookup made later maps `76.76.21.164` to `www.brex.com` and `www.firecrawl.dev`, the other two match nothing. After the stop, none of the 69 sampled processes was still running.
- The first run of the same app (Phase 0, `report-1795477480097.json`) saw the peers below. This table explains them by the request logs of the development runs (the Muse and GitHub rows were logged again in the run above), by host-name lookups of the logged hosts (made on 2026-11-24; a CDN that rotates addresses, or that serves unrelated sites from shared addresses, can differ, so a lookup match says "consistent with", not "proved"), and by the command lines in the reports.

| Peer in the Phase 0 report | What it is | How we know |
| --- | --- | --- |
| `edge-star-shv-01-gru1.facebook.com`, `xx-fbcdn-shv-01-mia3.fbcdn.net` | The Muse runtime: `api.meta.ai/muse-code/channels/muse-stable` and `lookaside.facebook.com/lookaside/muse/download/` | Logged in the main process in this run; `native-runtime.lock.json:1774` to `:1794`. Kept as third-party vendor |
| `cdn-185-199-108-133.github.com` | GitHub's CDN: `raw.githubusercontent.com` (ACP registry, blocklist) and `avatars.githubusercontent.com` (plugin icons) | Logged; the address resolves to both hosts |
| Cloudflare (`104.16.x`, `104.18.x`, `172.64.x`) | `registry.npmjs.org`, `x.ai`, `downloads.cursor.com`, `opencode.ai`, `chatgpt.com` and many plugin vendors' icon hosts | Logged, or resolved from logged hosts |
| Azure address range (`4.228.31.x`) | GitHub: `api.github.com` (main process) and `github.com` (`git-remote-https`) | Both names resolve to these addresses |
| `ec2-*.compute-1.amazonaws.com` | `api2.cursor.sh` (the `cursor-agent` process) and `app.posthog.com` (a plugin icon) | Command line and resolved |
| `192.168.0.147:3101` | The development Signal service on this Mac's own LAN address (`ifconfig` shows the address on this machine) | Request log and listeners, see below |
| `160.79.104.10`, `34.149.66.165` | Anthropic's API, from the `claude` process | `api.anthropic.com` resolves to the first; the second is a Google-hosted address, not attributed |
| `104.192.142.24:22` | An `ssh` process started with `GIT_PROTOCOL` (a git clone over ssh); `bitbucket.org` resolves to this address. At the same time the `claude` process cloned plugin repositories over https (`claude-plugins-official.git`), so this is probably another of the user's plugin repositories | By address and command line; the parent process and the repository are not known, so this is unverified |
| `151.101.x.223` (`uv`), `178.254.37.131` (`python`, `1blu.de`) | `uvx` fetching packages from PyPI, and a `python` process running an MCP server named `serena` | Command lines `uv tool uvx` and `python serena start-mcp-server`; the `1blu.de` address is not attributed |

  These peers come from the `claude` provider process and its children (`git-remote-https claude-plugins-official.git`, `caveman.git`, `crit.git`, `taste-skill.git`, `uv`, `python serena start-mcp-server`). They look like plugin repositories and an MCP server from the user's own Claude configuration (probably `~/.claude`; not checked), not like E6 Code 2's own upstream. Which user setting started each one is not verified.

- **Does the development Signal service listen on all interfaces? Yes.** In the run, `lsof` shows `bun *:3101` (Signal) and `node *:3100` (the local Auth API) on all interfaces. Everything else listens on loopback: the Signal health port `127.0.0.1:3102`, Vite `127.0.0.1:5173`, the debugging port `127.0.0.1:9333` and the workers. The code agrees: `scripts/dev-services.ts:587` sets `REMOTE_SIGNAL_HOST ??= "0.0.0.0"`, `remote/api/src/config.ts:139` defaults to `0.0.0.0`, and `scripts/dev-services.ts:598` sets `OPENBOT_API_HOST ??= "0.0.0.0"` when a mobile client is part of the stack. The address the app announces is this Mac's private LAN address (`scripts/dev-services.ts:591`, chosen by `selectMobileConnectLanAddress` at `:602`), so a phone on the same network can connect. The health port is loopback only (`remote/api/src/config.ts:141`). Anyone on the same network can reach these two ports while the development stack runs, unless the Mac's firewall blocks them. Decision for later: bind to `127.0.0.1` unless a mobile client is being tested.

## The development request log

`src/main/request-log.ts` and the files around it write one JSON line per request to the file named in `E6_REQUEST_LOG` (an absolute path). A line has the time, method, host, the path only for a fixed route (see Redaction), the initiator (`main` or `renderer`), the channel (`chromium`, `undici` for `fetch`, or `node-http` for `node:http`; in the run one WebSocket upgrade to the Signal service appeared on this channel), and where known the remote address, the status and the network error code.

- **What it sees.** Chromium requests of the default session (the app windows and `net.fetch`), through three observer events: `onSendHeaders`, which writes an attempt record (`phase: "sent"`, with the session and Chromium's request id) when the headers are sent, and `onCompleted` and `onErrorOccurred`, which write the completion under the same session and id. The report joins an attempt to its completion into one request (the start time is kept as `startedAt`); a request that never completes, such as a stalled background image, stays as an attempt with no status, so the host verdicts see it; a renderer attempt stays a renderer request even if its completion has no window metadata. A name with one terminal DNS dot (`api.openbot.run.`) is logged without it, and the central-contact check fails on any `[invalid-host]` destination; and Node requests of the main process, through the `undici:request:create` and `http.client.request.start` diagnostics channels. Both are read-only. The app already uses `webRequest.onHeadersReceived` on the default session (`src/main/session-configuration.ts:30`) and Electron keeps one listener per event, so the log uses other events and does not replace it.
- **What it does not see.** The embedded browser, which uses its own sessions (`persist:openbot-browser` and private partitions, `src/backend/browser-host.ts:620`, `:977`) and is never hooked. Four other window sessions, which the log leaves alone: sign-in (`src/main/local-sign-in-window.ts:185`), chat preview (`src/main/chat-visual-preview.ts:66`), the video reader (`src/main/video-reader.ts:580`) and the recovery window (`src/main/start-recovery-window.ts:40`). The utility processes (database and voice hosts). Requests of child processes (the provider tools, `git`, `ssh`, `uv`, `python`), which show up only as `lsof` peers in the e2e report. Chromium redirect hops and requests still in flight when the app stops are seen: each hop that sends headers leaves an attempt record (`phase: "sent"`), which stays in the log with no status when the request never completes. What is not seen: a hop that fails before its headers are sent leaves only the failure of the request, and a request that is cut off before the log line is written. Node requests carry no remote address of their own; it comes from the peer record written when the socket connects.
- **Initiator.** `main` and `renderer` only. Electron's request details have no worker resource type, so a request from a service worker or shared worker with no window attached is logged as `main`.
- **Redaction: the host only.** A line holds the method, the host (with the port when it is not 80 or 443), the initiator, the channel and the status, and no path. The path is written only when it is exactly one of the fixed routes in `ALLOWED_ROUTES` (`src/main/request-log.ts`: `/health/live`, `/v1/models`, `/v1/signal`, `/track` and a dozen more). Any other path, and every query string, fragment and user name, is left out, so a token in a path, a file name or a short id never reaches the file. The reader of a log (`parseRequestLog`) applies the same rule again, so a log from an older version loses its paths when it is analysed. The host itself must pass one strict rule (`src/main/request-host.ts`, shared by the logger and the report code): a lower-case DNS name, an IPv4 address or a bracketed IPv6 address, with an optional port from 0 to 65535, written in plain ASCII with no percent-escape. The check runs on the text as it was given, before any URL parser normalizes it, and an empty authority (`https:///x`), a scheme not followed by exactly `//` (`http:\\x`, `http:/x`, `https:x`), a backslash, whitespace or more than one `@` in the authority are refused and never recovered into a host. For a Node request the origin or host header is checked first, and it must be an origin and nothing else: `scheme://authority` with no path, `/`, `?`, `#`, user info, backslash or whitespace, and an authority that passes the strict host rule (an upper-case ASCII name is lower-cased first; a Unicode look-alike is not), otherwise the entry is `[invalid-host]` with no path, for every form except `CONNECT`; the target decides which host is recorded: a path that starts with `/` (origin-form) and `OPTIONS *` use the checked origin and record at most an allowlisted route (none for `*`); a `CONNECT` target is recorded as its own `host:port` when it passes the strict host rule; a `scheme://` target is checked on its own authority; anything else (a backslash form, `http:/x`, `http:x`, a bare word, a relative path, `*` with another method, an empty target) is `[invalid-host]` with no path and never falls back to the origin. A request whose scheme is http, https, ws or wss is never dropped: a URL that the parser cannot read (for example a numeric last label such as `foo.123`, or `1.2.3.999`) is logged as `[invalid-host]`; only a scheme that is not a network scheme is left out. Masked text is stable: sanitizing it again changes nothing and counts nothing. The port is dropped only when it is the default of the request's own scheme (80 for http and ws, 443 for https and wss). Anything else (punctuation such as `;`, `,` or `)`, an encoded or Unicode look-alike, an underscore, an empty label) is written as the fixed placeholder `[invalid-host]`, never as the original text, and the entry carries no path; the report counts these (`requestLog.invalidHosts` for log entries, `redactions.invalidHostsInText` for text). Only `http`, `https`, `ws` and `wss` URLs are logged. Tests: `src/main/request-log.test.ts` (a token-like segment, a Slack and a Discord webhook, a file name, a short id, a UUID, a digest and an unknown path leave no trace in the written line).
- **Dev-only switch, checked three times.**
  1. Build time: `electron.vite.config.ts` defines `__E6_REQUEST_LOG__` as true only for `electron-vite dev` (command `serve`). In `electron-vite build`, which makes packaged apps, it is false, so the bundler drops the whole branch in `src/main/request-log-gate.ts`, and the log modules are not in the output. `src/main/request-log-gate.test.ts` builds the gate with Vite both ways and checks the output. A real production build of this branch (`electron-vite build`) held none of the strings `e6-request-log-module`, `E6_REQUEST_LOG`, `undici:request:create` or `http.client.request.start`; the development output holds them.
  2. Run time: the gate also needs `!app.isPackaged`.
  3. Setting: `resolveRequestLogFile` (`src/main/request-log-config.ts`) returns nothing unless the build flag is on, the app is unpackaged, `E6_REQUEST_LOG` is an absolute path, and the path is not inside the installed OpenBot's folders. Tests: `src/main/request-log-config.test.ts`.
- **Start-up.** The log subscribes to the Node channels at once and attaches the Chromium hooks when the app is ready, without waiting (`src/main/request-log-install.ts`). `src/main/request-log-install.test.ts` holds that guarantee: waiting would delay the app's own start-up code, which sets the debugging port before the app is ready.

## The e2e script

`bun scripts/e6-no-upstream-e2e.ts` starts the dev stack with the same overrides as the Phase 0 run (Stripe on a closed port, analytics to a local sink, nothing signed in) plus `E6_REQUEST_LOG`. It reuses the isolation ownership gate and lifecycle (`scripts/e6-isolation-control.ts`), so it drives and stops only the app it started. It reads the seeded setup, creates one agent (its first message is a Claude turn), sends one more short message and waits for the reply, clicks the Settings and Marketplace rail buttons, records the listening sockets, stops the app, and checks that no process it sampled still runs.

**Output files.** The run resolves the real path of the worktree first, then checks `.openbot-build`, `e6-no-upstream` and the run folder one by one from there (`lstat`); a link or a non-folder at any level is refused before anything is written (`runRoot`, `scripts/e6-run-files.ts`). Each run creates its own directory `.openbot-build/e6-no-upstream/<run id>/` (it refuses a name that already exists) and creates every file in it exclusively (`O_EXCL`, no links followed): `requests.jsonl` (the request log), `dev.log` and `report.json`. The report holds the hosts from the request log, the `lsof` peers with a class for each, the listening sockets, the survivors list (always present, empty when every sampled process is gone) and a list of limits.

**`dev.log` is raw and private.** It holds the runner's raw standard output and standard error: `scripts/e6-no-upstream-e2e.ts:179` creates the file and `:184` points both streams of `bun run dev` at it. Nothing filters it, so it sits outside the redaction guarantee that the JSON files have (it can hold paths, URLs with tokens and other text that the app or its tools print). It is private: the run folder is mode 700 and the file mode 600. It must never be committed or shared; `.openbot-build` is ignored by git, and the file stays on this machine.

**Reanalysis.** `--reanalyze <report.json>` accepts only a regular file named like a report that sits directly inside a run directory under `.openbot-build/e6-no-upstream` (checked on the real path, so a link out of it is refused) and reads the request log next to it, never a path stored in the report. The same folder-by-folder check runs before it reads anything. It builds the new report only from a fixed list of fields with known types (`sanitizeSavedReport`, `scripts/e6-no-upstream-report.ts`): every URL in a text value is parsed whole (a `;` suffix, an encoded `%2F`, a query, a fragment and a JSON-escaped form included) and rebuilt to scheme, host and a path only when the whole path is exactly an allowlisted route (an encoded URL in plain text becomes `[url]`), paths under the home folder are collapsed, a host that fails the strict host rule becomes `[invalid-host]` (and is counted), a route that fails the allowlist check is dropped, the environment overrides are cut down to two known keys (`OPENBOT_DEV_STRIPE_API_BASE`, `OPENBOT_ANALYTICS_CAPTURE_URL`) with a local URL, a port or a boolean as the only accepted value, and every unknown field is dropped. Each entry of `requests.jsonl` is checked before it is summarized or its host is looked up: its time, method, host, address, status and error must have the exact shape the logger writes, or the entry is dropped and counted in `requestLog.droppedEntries`. A live run's report goes through the same text rule when it is written (`serializeReport`). It writes a new file `report-reanalyzed.json` (or `-1`, `-2`, and so on) in the same directory and never replaces its input. It does not start the app.

**The last steps always run.** The collection of results, the survivor check, the closing of the analytics sink, the summary and the writing of the report are separate steps (`finishRun`, `scripts/e6-run-finish.ts`); an error in one is recorded in the report (`collectError`, or a failed step) and the next steps still run, so a failed collection cannot skip the survivor check or the report.

The Settings click has no check that a page opened; the Marketplace click checks that the text "Marketplace" is visible (which the rail button's label also matches), so the icon requests are the evidence that the catalog loaded. The script does not judge hosts. It fails only when the app, the turn, the two screens, the stop or the evidence itself fails. Its stop follows `scripts/e6-owned-stop.ts`: it checks ownership before it signals, and a runner that exits by itself after `dev:stop` counts as stopped. The `stop` step also fails when any process the sampler saw under the runner still runs after 20 seconds (`findSurvivors`). The run on `58ac13b7` had the check: 0 survivors of 69 sampled processes. This overlaps ENG-365, which repairs the same race in the isolation script.

## Open points for the Manager

1. **Telemetry.** "Cut" removes OpenPanel from the app. If E6 wants usage numbers, it needs a collector first.
2. **Remote and team features.** They need Signal and TURN. Repoint means E6 runs them; the other option is to hide those features.
3. **MCP sign-in relay.** Without an E6 page at `/oauth/mcp-callback` and `/oauth/mcp-client.json`, MCP sign-ins keep using OpenBot's website.
4. **Marketplace icons.** Opening the marketplace sends the user's address to about 36 vendor hosts.
5. **Development stack on the LAN.** The Auth API and Signal service listen on all interfaces in development.
6. **GitHub organization.** Every `nightly-labs/openbot` reference needs the new owner and repository before the first E6 release; when updates are switched on again, the feed (`publish` in `electron-builder.yml`) decides where installed apps look for updates.
