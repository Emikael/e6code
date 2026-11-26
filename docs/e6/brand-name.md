# T10 · Show the E6 Code name in every locale (ENG-344, BRAND-1): stage 10a, inventory and proposal

Branch `eng-344-t10-e6-code-name`, from `e6-next` `4e0c3dfe`. This stage changes no product code: it measures what has to change and proposes how. Every number below was read from the tree at `4e0c3dfe`; the per-key snapshot is `docs/e6/brand-name-inventory.json`.

## 1. Summary

- The name is in **1,342 catalog keys** (1,469 occurrences) in English: 988 keys in the app catalog, 705 in the mobile catalog, 351 of them in both with the same value. The other 14 locales hold 1,237 to 1,330 of those keys each (section 3).
- **86 % of the occurrences are the plain product name** (1,268 of 1,469) and can be replaced. **144 are not**: 140 refer to OpenBot's online services, account, website or team, and 4 are `openbot.run` or `openbot.site` addresses. They need neutral wording written by a person, in 15 languages (about 2,000 values). 20 are `@OpenBot` bot mentions (hidden chat apps), 14 are the name of a vault or folder that the app creates in 1Password, Bitwarden and Proton Pass, and 23 are identifiers inside a sentence (tool names, environment variables, paths).
- **License and attribution: 0 catalog values.** No catalog value or main-process string shows the license or the notices. `LICENSE` and `NOTICE` ship in the package, but the app has no license screen at `4e0c3dfe`. See question Q1: it decides how criterion 2 is met.
- Outside the catalogs there are about **155 product-form string literals in `src/main`**, 30 in `src/renderer` (plus 32 in demo fixtures), 14 in `packages/ui`, 46 in `packages/contracts`, 28 in `apps/mobile/src`, 70 in the non-agent part of `src/backend`, and 341 in the agent-facing part of `src/backend` (T16). Most of the rest are identifiers. About 25 are visible window titles, notifications, dialogs, page titles, file names or names that appear in other apps (section 5).
- The brand check is designed around an exact manifest, with a temporary, exact, shrinking per-locale ledger so that the 15 locales can move in groups without ever loosening the check (section 7).

## 2. Decisions

Provisional decisions from the Manager (kept as given):

- **D1.** In sentences the product name is "E6 Code". "E6 Code 2" only where the installed app's own name is shown (section 6 lists the places).
- **D2.** Text about OpenBot's online services, servers, accounts or website is reworded neutrally ("online services", "isn't available in this build"), never "E6 Code's online services": those services do not exist (REL-1).
- **D3.** Keys and identifiers stay: `openbot.*` key prefixes, `@openbot/*`, IPC channel names, file names, the `openbot` and `openbot_browser` tool namespaces. Provider-facing and agent-facing names belong to T16 (ENG-361).
- **D4.** Values only. No key renames, no key removals, no pruning.

Open questions for the Manager (my recommendation first; none blocks 10b except Q1 and Q5):

- **Q1. Where is the license and notices screen (LIC-1)?** There is none in the app today (`git grep` for `Required Notice`, `NOTICE`, `LICENSE` in `src`, `packages/ui` and the catalogs finds only `electron-builder.yml` packaging `LICENSE` and `NOTICE`). `LICENSE:75,77` hold the two `Required Notice:` lines (Synthetify Labs copyright, and the commercial-license contact `licenses@openbot.run`); `NOTICE:175` holds "E6 Code 2 is derived from OpenBot commit a31e9a368." Recommendation: the check protects the shipped files (the two lines, the license terms and the derivation line, verbatim, and their presence in `electron-builder.yml`), and a later task adds the screen; if T10 must also build the screen, it needs its own stage and design. Please decide.
- **Q2. Names the app creates in third-party accounts.** `Shared with OpenBot` is the vault or folder name that the code creates and looks up in 1Password, Bitwarden and Proton Pass (`src/main/onepassword-connector-service.ts:31`, `src/main/bitwarden-connector-service.ts:512`, `src/main/password-managers/proton-pass-driver.ts:32`). A blind rename would hide the vault an existing user already has. Recommendation: new setups create "Shared with E6 Code"; lookups accept both names; the old name stays as an exact, listed legacy constant. Catalog text names the vault with the same words (14 occurrences).
- **Q3. `@OpenBot` mentions (20 occurrences, Slack and Discord text).** The bot apps are registered under the name OpenBot in those services (`apps/slack-app`), and the bridges are hidden by T14. Writing "@E6 Code" would promise a name those apps do not have. Recommendation: neutral wording ("mention the bot"); registering new bot apps is outside T10.
- **Q4. Scan roots (section 7.1).** Recommendation: the check covers the catalogs, `src/main`, `src/preload`, `src/renderer` (not `preview`), `packages/ui`, `packages/brand`, `packages/contracts`, `resources/cli`, the renderer HTML files and the shipped `LICENSE` and `NOTICE`; `apps/auth-api`, `apps/status`, `apps/site-router`, `apps/slack-app` and `apps/mobile-updates` are the online-service websites and bots (1,190 product-form literals in `auth-api` alone), and `src/backend` agent-facing text is T16. Each exclusion is an explicit entry with a reason, not a pattern.
- **Q5. Log and diagnostic lines in `src/main`** (49 logger calls and about 70 diagnostic or error texts such as `OpenBot: the Computer Use driver stopped…`). The check cannot tell a log from a dialog without pattern rules. Recommendation: reword all of them (mechanical), except the ones that another file or a test compares exactly (`resource-monitor.ts` and `perf-probes-install.ts` match `"OpenBot databases"`), which change in pairs.
- **Q6. Mobile app.** `apps/mobile/app.json` (`name`, nine permission prompts such as "Allow OpenBot to use your camera…") and `PRODUCT_NAME` in the mobile About screen are shown by the OS and the app. Recommendation: in scope (the mobile catalog is among the 15). Confirm whether the app is called "E6 Code" or "E6 Code Mobile".
- **Q7. Version labels** (`OpenBot v${version}` in `packages/ui/src/features/settings/stores/updates-store.ts:26,71`) and the version number scheme: the T7 QA notes put the scheme in T10 or E10. Recommendation: T10 only changes the word; the scheme is E10.

### 2.1 The Manager's answers (provisional, recorded)

- **Q1 accepted.** The check protects the shipped `LICENSE` and `NOTICE`: both `Required Notice:` lines, the license text (by hash) and the derivation line. The in-app license and notices screen belongs to E10 (ENG-339 already requires "shows them in the app"); this is also stated in T10's done comment.
- **Q2 changed.** New vaults use "Shared with E6 Code", and lookups accept only the E6 name, with no fallback to "Shared with OpenBot". A vault with the OpenBot name in the user's 1Password, Bitwarden or Proton Pass belongs to the installed OpenBot; reading it would share OpenBot's data with E6 (SAFE-1, DATA-1). A test must show that a vault named "Shared with OpenBot" is neither found nor used (10c).
- **Q3 accepted.** Neutral wording ("the bot") for the `@OpenBot` mentions.
- **Q4 accepted, extended.** `apps/auth-api` and T16's agent-facing text are excluded explicitly, each with a reason. `apps/mobile` non-catalog files (`app.json` and similar) are excluded too: mobile is out of release 1 (REL-1). Catalog values, mobile keys included, are scanned and renamed, since they share the catalog files.
- **Q5 accepted.** Log lines are reworded too, so the check needs no log-call exclusions.
- **Q6 deferred.** The mobile app's own name is decided when mobile comes back; in the catalogs, mobile keys say "E6 Code". That includes `mobile.liveActivity.appName` (`packages/i18n/src/messages/en/mobile/liveActivity.ts:4`), which is the one place on the phone that shows the product name by itself; it says "E6 Code" now and is the first place to change if Q6 later decides on another mobile name.
- **Q7 accepted.** The version scheme stays with E10.

## 3. Catalog inventory

### 3.1 What counts as a catalog

Three families, all under `packages/i18n/src/messages/<locale>`: the app catalog (`index.ts`, 10,798 keys in English), the mobile catalog (`mobile.ts` and `mobile/*`, 7,391 keys) and the `source` catalog (2,307 keys, all of them also in the app catalog, so counted once). The 14 other locales are partial: `de`, `es`, `fr`, `it`, `ja`, `tr` have 10,113 app keys, the rest of the keys fall back to English at run time. Editing the English value therefore also fixes every fallback; the locale files only need edits where they hold their own text. The same value is shared by 351 keys that sit in both the app and the mobile catalog (the `error.*` modules), so those are edited once.

### 3.2 Classes

Each occurrence of the name is classed from the English sentence, and the same class applies to that key in every locale.

| class | meaning | treatment |
|---|---|---|
| a-name | the product name ("Update OpenBot", "OpenBot cannot…") | becomes "E6 Code" |
| b-service | OpenBot's online services, account, website, team ("OpenBot account", "Sign in to OpenBot", "the OpenBot team", "Verified by OpenBot", every `sitePage.*` value) | neutral wording (D2) |
| b-url | `openbot.run` or `openbot.site` addresses | neutral wording or removal (D2) |
| h-handle | `@OpenBot` bot mention | Q3 |
| f-functional | the vault or folder name the app creates in a password manager | Q2 |
| d-ident | an identifier in a sentence: `openbot.tool_describe`, `OPENBOT_WEBHOOK_SECRET`, `~/.hermes/skills/openbot-export/SKILL.md`, `nightly-labs/openbot`, `@openbotgit`, `sudo openbot update` | stays (D3); listed in the manifest |
| c-license | license and attribution | stays (LIC-1); none today |

The classifier is a first pass (pattern based) over the English sentence. It is exact about what it counts and approximate about the b/a boundary; the 140 b-service occurrences were read by hand, and the boundary cases are in 3.4.

### 3.3 Per locale (unique keys, app and mobile together)

| locale | keys with the name | occurrences | a-name | b-service | b-url | h-handle | f-functional | d-ident | c-license |
|---|---|---|---|---|---|---|---|---|---|
| en | 1342 | 1469 | 1268 | 140 | 4 | 20 | 14 | 23 | 0 |
| ar | 1327 | 1474 | 1276 | 138 | 4 | 20 | 14 | 22 | 0 |
| de | 1271 | 1399 | 1203 | 138 | 4 | 20 | 14 | 20 | 0 |
| es | 1270 | 1393 | 1197 | 138 | 4 | 20 | 14 | 20 | 0 |
| fr | 1270 | 1393 | 1197 | 138 | 4 | 20 | 14 | 20 | 0 |
| he | 1330 | 1462 | 1264 | 138 | 4 | 20 | 14 | 22 | 0 |
| it | 1270 | 1393 | 1197 | 138 | 4 | 20 | 14 | 20 | 0 |
| ja | 1254 | 1370 | 1175 | 137 | 4 | 20 | 14 | 20 | 0 |
| ko | 1288 | 1405 | 1207 | 138 | 4 | 20 | 14 | 22 | 0 |
| nl | 1287 | 1414 | 1218 | 138 | 4 | 20 | 12 | 22 | 0 |
| pl | 1237 | 1370 | 1174 | 138 | 4 | 20 | 14 | 20 | 0 |
| pt | 1273 | 1398 | 1202 | 138 | 4 | 20 | 14 | 20 | 0 |
| ru | 1270 | 1407 | 1211 | 138 | 4 | 20 | 14 | 20 | 0 |
| tr | 1272 | 1395 | 1199 | 138 | 4 | 20 | 14 | 20 | 0 |
| zh | 1297 | 1419 | 1221 | 138 | 4 | 20 | 14 | 22 | 0 |

The app/mobile split per locale is in the JSON file. Key forms checked and not counted as the name: key names that contain `openbot` (12 keys, kept by D4), `Open Bot` (0 values), `OPENBOT_` environment names (2 values, class d).

### 3.4 What is in each non-plain class (English)

- **b-service, 140 occurrences in 133 unique keys** (124 in the app catalog, 29 in the mobile catalog, 20 in both). 87 keys are the `sitePage.*` website pages (consumed only by `apps/auth-api`). The rest, by prefix: `error.*` 18 (account, team, host, relay and update errors, also held by the mobile catalog: "This OpenBot account is not a member of the team", "Sign in to OpenBot first", "the OpenBot connection service", "the OpenBot service did not answer", "The OpenBot GitHub App cannot see this repository"), `chat.feedbackSent.*` and `status.agent.feedback*` and `prompt.approval.report.send` ("Send to the OpenBot team"), `app.rail.website`, `app.link.unavailable.body`, `account.login.*`, `settings.profile.email.description`, `server.install.agentPrompt`, `server.ownerTransfer.incomingMachine`, `marketplace.skills.source.verifiedLong|publicLong` ("Verified by OpenBot"), `connector.github.*` ("OpenBot GitHub App"), `webClient.error.incompatible` ("OpenBot web"), `mobile.link.*`, `mobile.auth.*`. Boundary cases I classed as the product name, for your review: "OpenBot Host Manager" (the updater component, 4 values), "OpenBot server" (the local server page), "OpenBot Mobile", "the OpenBot browser", "OpenBot web" is classed b because the web client is a hosted page.
- **b-url, 4 keys:** `error.update.signatureNotConfirmed` ("download OpenBot from openbot.run/download"), `server.settings.hostedSitesDescription` (`openbot.site`), `onboarding.setup.invitationPlaceholder` (`https://openbot.run/join`), `sitePage.report.intro`.
- **h-handle, 13 app + 7 mobile keys:** `connector.slack.*` and `connector.discord.*` (and the `mobile.server.connectors.*` twins).
- **f-functional, 12 app + 6 mobile keys:** `connector.onePassword.howItWorks|stepVaultDescription`, `connector.bitwarden.setup|scope|setupHost|scopeHost|folderName`, `connector.protonPass.vaultName`, `error.connector.bitwardenFailed|bitwardenFolderMissing|bitwardenHostFailed|protonPassSetupFailed`, and the mobile twins.
- **d-ident, 18 app + 15 mobile keys:** `error.agent.historyArgumentsInvalid|toolCallDiscoveryTool|toolCallMissingName|toolCallUnknownTool|toolDescribeUnknownNames|routineScheduleArgumentsInvalid`, `error.provider.antigravityOverrideInvalid`, `error.backend.agentIdUnknown|agentWaitLimit|agentWaitNoRoutine`, `error.update.signatureNotConfirmed`, `settings.profile.share.fileName` (`openbot-activity.png`), `routine.webhook.howToSignHint` (`OPENBOT_WEBHOOK_SECRET`), `server.update.path.manual` (`nightly-labs/openbot`), `server.setup.signOutDescription` (`openbot logout`), `workflow.github.event.mention|assigned` (`@openbotgit`), `import.guide.hermesSkillNote`. Several are agent-facing tool guidance and move with T16; the check lists them in the manifest until then.

### 3.5 Carry-over items from the Linear comments, mapped to keys

- "Open OpenBot" button and first-run setup copy: `island.label.idle`, `island.question.defaultText`, `onboarding.*` (26 keys with the name).
- Settings → Updates ("OpenBot updates", "What's new in OpenBot", "Restart OpenBot", version): `settings.updates.*`, `update.*`, and the hard-coded `OpenBot v${version}` (Q7).
- "OpenBot is free for personal use": `sitePage.pricing.description`, `sitePage.landing.faq.*`, `billing.order.license.summary`; first-run: `onboarding.*`.
- `openbot.send_feedback` in agent prompts: `src/backend` agent-facing, T16.
- Notification titles, WhatsApp linked-device name, Slack/Discord/Telegram bot names, `LINK_CLIENT_HINT`, backup manifest name, CLI usage: section 5.

### 3.6 The Vault copy from T14

The Vault intro, the empty state and the reset text say "OpenBot types passwords…" and "OpenBot deletes all items…". Keys: `vault.items.description`, `vault.items.scopedDescription`, `vault.items.descriptionNoCards`, `vault.items.scopedDescriptionNoCards` (old and new keys, in all 15 locales, so 4 × 15 values; the two NoCards keys I translated in T14 also say "OpenBot"), `vault.resetDescription`, plus 6 other `vault.*` keys. All are class a-name. The tests that hold the English intro literally are `src/renderer/src/features/vault/vault-cards-hidden.test.tsx:124-130`; they must follow the new text. The `hidden-vault-tabs` e2e step compares through `t(key)` and follows the catalog.

## 4. Attached and inflected forms per locale

Counts are occurrences of the capitalised name in unique keys. "Plain" means a space or punctuation on both sides, so the replacement is mechanical. The name "E6 Code" is two words and begins with a vowel sound ("ee"), ends in "-od" (read "kod").

| locale | forms that are not plain | what changes with "E6 Code" | handling |
|---|---|---|---|
| en | `OpenBot's` 10, `an OpenBot` 16 | nothing ("an E6 Code" is right) | mechanical |
| de | 186 hyphen compounds (72 distinct: -Version 30, -App 13, -Dienst 13, -Host 11, -Team 11, -Bot 9, -Fenster 8, -Konto 7, -Desktop 7, -Server 6, …) | a name with a space needs hyphens in a compound: "E6-Code-Version", "E6-Code-App"; the article already agrees with the head noun | reviewed rewrite of the 186; the rest mechanical |
| nl | 148 hyphen compounds (56 distinct: -app 16, -service 13, -host 12, -team 11, -bot 9, …) | "E6 Code-app" is correct Dutch (hyphen after a multi-word name) | mechanical with a check of the compounds |
| fr | 143 `d’`, `qu’`, `l’` elisions, 13 `cet/un/le` articles | "E6" begins with a vowel sound: elision stays ("d’E6 Code"); "cet E6 Code" stays | mechanical |
| it | 3 `dall’/dell’`, 87 `a/da/o/un` | vowel start, elision stays | mechanical |
| es | 54 `a`, `del`, `un` | masculine "el" (código) is the choice; none of the forms uses "el" before the name | mechanical |
| pt | 1,258 `o`, `do`, `no`, `ao`, `pelo`, `um` | masculine contractions stay ("o E6 Code", "do E6 Code") | mechanical, gender recorded as masculine |
| ru | none attached; the name is not declined ("в OpenBot") | past tense verbs agree with the masculine ("OpenBot остановил") and "E6 Code" is read masculine | mechanical, review of verb agreement in a sample |
| pl | 5 declined forms (`-em`, `-a`, `-owi`) | "E6 Code" is not declined; the 5 become "z E6 Code", "w E6 Code" or are reworded | reviewed rewrite of the 5 |
| tr | 366 suffixes that stay (`'u` 298, `'un` 94, `'a` 51 …) and 117 that change by vowel and consonant harmony (`'ta` 58, `'tan` 54, `'taki` 5; "OpenBot" ends in t, "kod" ends in d) | `'ta` → `'da`, `'tan` → `'dan`, `'taki` → `'daki`; `'u`, `'un`, `'a` stay if the name is read "kod" | reviewed rewrite of the 117; native review of the rest |
| ko | 859 josa change (`이` 477, `을` 272, `은` 70, `으로` 21, `이라는` 10, `과` 9) and 190 stay (`에서`, `에`, `의`, `에는`, `에게`, `도`) | the name ends in the vowel sound 드: 이→가, 을→를, 은→는, 으로→로, 이라는→라는, 과→와 | scripted rewrite of the 859, each diff reviewed |
| ja | none attached; the name is set off by spaces from Japanese text (648 before and 1,620 after, 4 and 10 without; counted over both catalogs, shared keys twice) | no change; keep the existing spacing | mechanical |
| zh | none attached; spaces around the name already used (999 before, 1,399 after; same counting) | no change | mechanical |
| ar | 53 punctuation marks attached (`،`, `؛`, `؟`), 49 `لـ` prefixes written with a space | no change to the grammar; "E6 Code" is Latin text with a digit inside a right-to-left sentence: check the order on screen | mechanical, screenshot check |
| he | 279 prefix letter plus hyphen (`ל-OpenBot`, `ב־OpenBot`, `ש־OpenBot`), 2 attached closing marks | the prefix attaches to "E6" only ("ל-E6 Code"): acceptable, check on screen | mechanical, screenshot check |

Plain-form counts are the a-name column of 3.3 minus the forms above.

Also affected by length: "E6 Code" has the same number of characters as "OpenBot", so no layout change is expected from the name itself.

## 5. User-visible text outside the catalogs

Product-form counts from a syntax-aware scan (strings, template text and JSX text; comments and import specifiers are excluded by construction). The "UI" column counts titles, notifications, dialogs, menu labels, aria/alt text and JSX text.

| area | literals | identifier or protocol | path or file name | functional name | UI | error, log or other text |
|---|---|---|---|---|---|---|
| `src/main` | 155 | 16 | 7 | 3 | 6 | 123 |
| `src/renderer` (not `preview`) | 30 | 10 | 0 | 0 | 14 | 6 |
| `src/renderer/src/preview` (demo fixtures) | 32 | 0 | 0 | 0 | 0 | 32 |
| `packages/ui` | 14 | 0 | 0 | 0 | 10 | 4 |
| `packages/brand` | 1 | 0 | 0 | 0 | 1 | 0 |
| `packages/contracts` | 46 | 8 | 0 | 0 | 0 | 38 |
| `apps/mobile/src` | 28 | 13 | 0 | 0 | 6 | 9 |
| `src/backend` (not agent-facing) | 70 | 0 | 0 | 0 | 1 | 69 |
| `src/backend` agent-facing (T16) | 341 | 26 | 0 | 0 | 16 | 299 |
| `apps/auth-api` (website, out of scope, Q4) | 1,190 | 2 | 4 | 0 | 672 | 512 |
| other apps (`site-router`, `status`, `mobile-updates`) | 17 | 0 | 0 | 0 | 10 | 7 |

Lowercase address forms in desktop, ui, mobile and contracts code (`openbot.run`, `api.openbot.run`, `openbot.site`): 39 literals (`packages/contracts/src/{invite-links,marketplace-links,agent-template-links,plugin-links}.ts:1-5`, `src/main/account-service-access.ts:51`, `src/main/routine-feed-ics.ts:32`, `src/backend/mcp-oauth-provider.ts:83`, `apps/mobile/src/features/{app-update,quick-actions,links}/…`). T8 already repointed or hid the visible links; these are the constants behind them. They are b-url: removed or reworded, listed in the manifest while they stay.

### 5.1 Shown by the app or the OS (file:line)

Main process:

- Notification titles `"OpenBot"`: `src/main/index.ts:1147`, `src/main/ipc/notification-handlers.ts:33`.
- Window and page titles: `src/main/browser-picture-in-picture.ts:70` (`OpenBot Browser`); `src/main/loopback-callback-server.ts:148` (`<title>OpenBot</title>` of the page the user sees after a sign-in callback); `src/main/remote-screen-gateway.ts:1396` (`OpenBot Moonlight Remote`).
- Names that appear in other apps or services: `src/main/sunshine-moonlight-runtime.ts:654,1031` (`OpenBot Remote Desktop`, shown in Moonlight), `src/main/onepassword-connector-service.ts:632,643` (service account description and `OpenBot on {host}`), `src/main/password-managers/proton-pass-driver.ts:35,599` (access reason and `OpenBot {host}`), `src/main/link-auth.ts:10` (`LINK_CLIENT_HINT`; Link is hidden), `src/main/development-remote-bootstrap.ts:69` (dev only).
- Files the user receives: `src/main/maintenance-service.ts:38,48,71,138,213` (`OpenBot-backup-*.zip`, the `OpenBot Backup` folder, the manifest `application.name`, `OpenBot-diagnostics-*.json`, `OpenBot-start-diagnostics-*.json`). The file names are D3 "file names"; the manifest name and the folder inside the zip are text. Recommendation: rename all five and keep restore compatible (the restore code must still read old backups).
- Failure text that can reach the user or the agent: `src/main/video-reader.ts` (17 messages, lines 165-718), `src/main/github-mcp-proxy.ts:31,39,41`, `src/main/chat-visual-preview.ts:112,174`, `src/main/ipc/provider-handlers.ts:203,209` (also `src/renderer/src/features/provider-updates/provider-runtime-store.ts:95` and mocks), `src/main/start.ts:47`, `src/main/single-instance-owner.ts:21-22`, `src/main/host-service.ts:1160`, `src/main/github-bot-tokens.ts:107` ("The OpenBot API refused…": b-service, the API does not exist in this build), `src/main/application-services.ts:870,1693,1709,1718,1754,4051,4092,4298`, `src/main/local-skill-library.ts:57`, `src/main/managed-skill-service.ts:38,41`, `src/main/newer-database-recovery.ts:57,128`, `src/main/secret-storage-cipher.ts:87`, `src/main/sign-in-relay-client.ts:206,240`, `src/main/loopback-callback-server.ts:68`, `src/main/mac-installed-copy.ts:70,81,96`, `src/main/mac-panel-activation.ts:51,88`, `src/main/idle-restart.ts:129`, `src/main/index.ts:415-432,1156,1174,1188,1193,1703,1752,1958,2048`, `src/main/linux-wayland-output.ts:198-261`, `src/main/linux-gpu-mode.ts:159`.
- Update service (`src/main/update-service.ts:78,80,237,291,528,590,596,600,643,673,724`): text that goes to the log and the failure state.
- Diagnostics (log lines): `src/main/cua-driver-runtime.ts:390-484` (7), `src/main/sunshine-moonlight-runtime.ts:467-1124` (10), `src/main/remote-screen-gateway.ts:789,913,1157`, `src/main/exit-watchdog.ts:13`, `src/main/cua-driver-structured-text.ts:3,122`.
- Process and service names matched by other code (change in pairs): `src/main/resource-monitor.ts:79-81`, `src/main/voice-speech-host-process.ts:7`, `src/main/voice-transcription-host-process.ts:7`, `src/main/agent-database-host-process.ts:18`, `src/main/perf-probes-install.ts:395,397`.
- Identifiers that stay (D3), listed in the manifest: `X-OpenBot-*` and `OpenBot-*-Version`/`-Capabilities` headers (`team-webrtc-host-peer.ts:789-793,1105`, `sunshine-moonlight-runtime.ts:344`, `central-auth-manager.ts:1346`), `OpenBot-runtime-installer` User-Agent (`provider-runtime-manager.ts:1182,1212`, `provider-runtime-releases.ts:36`), `/opt/OpenBot/…` paths (`host-release-service.ts:51`, `hosted-update-adapter.ts:24`), `PRODID:-//OpenBot//Routines//EN` (`routine-feed-ics.ts:18`), `window.openbotVideo` (`video-reader.ts:55`), `Archive.exportOpenBotData` (`maintenance-service.ts:33`), `OPENBOT_SETUP_PAGE_PORT` text.
- No custom About panel and no `setAboutPanelOptions` exist: the About text is Electron's default from `app.setName("E6 Code 2")` (`src/main/index.ts:337`) and the version. The macOS app menu, tray, context menu and dialogs take their text from catalog keys (section 6). `productName`, `appId`, `artifactName` and `protocols` in `electron-builder.yml` are already E6 Code 2 (T7 4b).
- The window title strings in `main-window.ts:294,427,797` and `start-recovery-window.ts:72` come from keys: `window.localHostTitle` ("OpenBot Local Host"), `window.localClientTitle`, `window.computerUsePermissionTitle`, `startup.recoveryWindowTitle`.

Renderer, ui, brand and shared code (UI text hard-coded in code):

- `PRODUCT_NAME = "OpenBot"` (passed into catalog sentences): `packages/ui/src/features/account/AccountLogin.tsx:46`, `packages/ui/src/features/account/LanguageWheel.tsx:22`, `packages/ui/src/features/updates/UpdateRequiredScreen.tsx:11`, `src/renderer/src/features/server-setup/ServerSetupScreen.tsx:17`, `src/renderer/src/features/onboarding/SetupReadError.tsx:7`, `src/renderer/src/features/web-client/WebPhoneAppScreen.tsx:10`, `src/renderer/src/features/computer-use/ComputerUsePermissionHelp.tsx:22` (`OPENBOT_APP_NAME`).
- Default names that are shown and may be compared with stored data: `src/renderer/src/features/server-setup/ServerSetupScreen.tsx:18` (`DEFAULT_SERVER_NAME`), `src/renderer/src/features/servers/server-settings.tsx:28`, `src/renderer/src/features/web-client/WebWorkspace.tsx:379,2768,3065`, `src/renderer/src/platform.tsx:31`, `packages/ui/src/user-avatar.tsx:12`, `apps/mobile/src/features/workspace/context/mobile-workspace-context.tsx:323`. Any comparison with a saved name must still accept the old name.
- Text in code: `src/renderer/src/features/onboarding/SetupProviderPicker.tsx:80` and `packages/contracts/src/agent-providers.ts:95,119,143,354,377` ("Included with OpenBot"), `src/renderer/src/features/agent-templates/agent-template-card.tsx:117,144` (drawn text "OpenBot", "Add to OpenBot"), `src/renderer/src/features/servers/ServerDesktopPanel.tsx:30` (`OpenBot Remote Host Gateway`), `packages/ui/src/features/settings/stores/updates-store.ts:26,71`, `packages/brand/src/AppLogo.tsx:164` (aria-label "Animate OpenBot logo"; the other brand text is artwork), and the `packages/contracts` error texts: `agent-template-links.ts`, `marketplace-links.ts`, `plugin-links.ts`, `invite-links.ts` ("The OpenBot invitation link is invalid"), `ipc-mcp-servers.ts:134`, `feedback.ts`, `ipc-agent-import.ts:11,14`, `app-folders.ts:2` (`INSTALLED_OPENBOT_HOME_FOLDER_NAME`: stays, D3), `ipc-agents.ts:58` (the commit trailer `Co-authored-by: OpenBot <…>`: an identity with a fixed address, stays, in the manifest), `two-step-code.ts:93` (`otpauth://totp/OpenBot`: the issuer shown in the user's authenticator, text).
- HTML titles: `src/renderer/index.html:7,10`, `browser-pip.html:7`, `browser-window.html:7`, `helper.html:7`, `server-setup.html:7`, `team-webrtc.html:7`.
- Mobile: `apps/mobile/app.json:3` (app name) and the 13 permission prompts at `:17,73,74,82-84,90,91,118,214,215,221,222`, `apps/mobile/src/features/settings/screens/about-settings-screen.tsx:16`, `support-settings-screen.tsx:19-20` (an X handle and URL: an external account, in the manifest), `rating-ask.ts:16`, `share-sender.ts:241`, `support-log-capture.ts:148,245`, `invite-ticket.tsx:298`. The native module names (`OpenBotAppLock`, `OpenBotShareExtension`, …) are identifiers.
- Other shipped text: `resources/cli/openbot-cli.mjs` (usage and error text, lines 7-24 and 116-394; the command name `openbot-cli` stays, D3), `resources/agent-import` (25 mentions), `resources/managed-skills` (8), `resources/plugin-catalog` (5), the plugin catalog texts in `src/renderer/src/features/settings/marketplace-plugin-catalog.ts` and `apps/mobile/…/plugin-catalog.generated.ts` (5 texts; generated, so the source is `resources/plugin-catalog`), the third-party model license notes `build/licenses/*-LICENSE` ("OpenBot downloads this speech recognition model…", 11 lines in 5 files; shipped notices, decision with Q1), and `build/installer.nsh` and `build/linux/openbot.apparmor` (comments and the AppImage path; no user-visible string).

## 6. Where "E6 Code 2" (the installed app's own name) is shown, proposal for D1

The OS and Electron already show "E6 Code 2" from `app.setName` and `productName` (About panel, macOS app menu title, Windows and Linux titles from the package). Catalog text that stands for those places, proposed as "E6 Code 2": `menu.quit` ("Quit OpenBot", the macOS app-menu item), `menu.trayOpen`, `menu.trayQuit`, `menu.trayTooltip`, `menu.quitConfirmTitle`, `window.localHostTitle`, `window.localClientTitle`, `window.rendererStoppedTitle`, `startup.recoveryWindowTitle`, `startup.failedTitle`, the notification titles in `index.ts:1147` and `notification-handlers.ts:33`, the renderer and PiP window titles in the HTML files, and the mobile OS prompts. Everything else, including `menu.quitConfirmBody`, startup bodies, notices and Settings, reads "E6 Code". I am asking for a ruling because the line between "the app's name in its own chrome" and "the product in a sentence" is a judgment: please confirm or edit this list in review; 10c encodes the final list as exact keys in the manifest.

## 7. The brand check (`scripts/e6-brand-check.ts`)

### 7.1 What it scans

Roots (explicit, listed in the manifest with a reason for each exclusion):

1. **Catalogs**: all 15 locales of the three families, loaded through the same functions the app uses (`appTranslation`, `mobileCatalog`, `sourceTranslation`), so the effective value (including the English fallback) is what is read. Plural objects are read leaf by leaf.
2. **Code strings**: a syntax-aware scan (string fragments, template text, JSX text, JSX attribute strings; comments, types and import specifiers excluded by construction) over `src/main`, `src/preload`, `src/backend` (except the agent-facing files), `src/renderer` (not `preview` or stories), the packages and `resources/cli`. `apps/mobile` non-catalog files are excluded (Q4).
3. **Static files**: the renderer HTML files and the shipped `LICENSE`, `NOTICE` and `electron-builder.yml` (section 7.3). The `productName`, `appId` and `artifactName` of `package.json` and `electron-builder.yml` are already E6 Code 2 (T7 4b) and hold only identifiers otherwise, so those two files are not scanned for the name.
4. **Forms**: the name in any case written together (`OpenBot`, `OPENBOT`, `openbot.run`, `@openbot`), also **inside a word** (an attached case ending such as Polish `OpenBota` and `OpenBotem`, a suffix such as `openbotgit`, a compound); and the name written apart (`Open Bot`, `open-bot`, `open_bot`, also with a soft hyphen or a zero-width character) when the second word ends there or both words start with a capital (any Unicode dash counts as a separator, and the text is normalised to NFKC first, so fullwidth letters count), so "open bottle" and "Reopen botany" are not hits and "Open Bota" is. Identifiers are not skipped by a pattern, they are listed.
5. **How the sources are read** (after Reviewer's 10b round): code is read with the TypeScript parser (`@typescript/typescript6`, a dev dependency), not a hand-written tokenizer: string literals with their escapes resolved, template text, JSX text and attribute values with entities decoded, and hyphenated attribute names such as `data-openbot-*`; not read: comments, regular expressions, type positions and module specifiers. Pages are parsed with jsdom and every text node and every attribute value is read, entities decoded. Catalogs are read through the three loaders the app uses (`appTranslation`, `mobileCatalog`, `sourceTranslation`), so what an aggregator merges or overrides is what is checked.

### 7.2 The manifest (`scripts/e6-brand-manifest.json`)

No patterns, and a field that is not in the schema is refused (a test shows it). Exact tables, in the style of the T9 manifest:

- `allowedCatalog`: a catalog `key`, the exact identifier `tokens` that may stay in it with their counts (removed literally before the scan, never matched by a pattern), a `class` and a `reason`. The entry applies to the key in every locale: each locale that holds the key must hold exactly the same token counts, and no other form of the name may remain.
- `allowedCode`: a `file`, the exact string (`text`, or for a long string its `textSha256`, a hash over the UTF-16 code units so that a lone surrogate keeps its identity, with its `textStart`), its `count` (how many strings of that file are exactly this one), a `class` and a `reason`. Empty after 10b (the code is renamed in 10c, where the headers, paths and similar identifiers are listed).
- `excludedCatalogKeys`: catalog keys that are skipped in every locale, each with a reason (for example the website-only `sitePage.*` keys, Q4). An entry that no catalog holds is stale. The check also fails when any source outside `apps/auth-api` names an excluded key or any dotted ancestor of one (`sitePage`, `sitePage.billing`, also with a trailing dot), so a key built at run time cannot reach the desktop app.
- `excludedRoots` and `scannedRoots`: path, extensions or reason, and issue. Every child of `apps`, `packages` and `src` must be in one of the two lists, so a new directory cannot be skipped by accident.
- `appNameKeys`: the exact set of keys that show "E6 Code 2" (section 6). A key outside the set that shows it, or a listed key that does not, fails.
- `wordmarks`: the code part of the app-name set: every screen that draws the wordmark, with the text it shows ("E6 Code 2" on the onboarding screens; section 10f).
- `vaultName`: every catalog key that names the shared vault, in two exact lists: `sentenceKeys` (11 keys that name it inside a sentence) and `labelKeys` (3 keys whose value is only the name). `githubAppKeys`: the 9 catalog keys that name the GitHub App. The three lists are pinned here and never taken from the English values, so an English value that renames or drops a name cannot take its key out of the check. A new or removed mention needs a manifest edit, after a person has checked the text.
- **The pinned names are checked in English too** (`glossaryVerdict`; the rules for the other locales are in section 11). Each key in `sentenceKeys` holds the exact "Shared with E6 Code" in English curly quotes “ ” at every exact mention, with nothing between a mark and the name; each key in `labelKeys` equals it exactly. Each key in `githubAppKeys` holds the exact term "GitHub App", with no letter joined to it ("GitHub Application" and "GitHub Apps" do not count). A pinned key that the English catalog no longer holds fails. Any other English value that names the vault or the GitHub App fails, in any casing or spacing; for the GitHub App also joined by a dash or by nothing, and as "apps" or "application". English is checked also while another locale has pending entries.
- **Every pinned key is a single string, and every finished locale serves it** (`vaultName` and `githubAppKeys`). A pinned key held as plural forms fails, in English too. A locale with no pending entry holds each pinned key in every catalog (app, mobile, source) that serves it in English, and a missing one fails: a missing translation shows the English text (`createTranslate`), and plural forms would show text that the rules never see. There is no exception list; `packages/i18n/untranslated.json` does not excuse a pinned key.
- Temporary ledgers, which shrink to empty by 10e, each hit listed **exactly**: `pendingCatalog` (per locale, the id of each hit: the loader family, the key (`key#form` for a plural form) and a short hash of the effective text, with its count; the same text under the same key in two families is one hit), `pendingCode` and `pendingPlain` (per file, the exact string, or its hash for a long one, with the number of times it appears) and `pendingAppName` (per locale, the exceptions to the app-name set). A hit that moves to another key or another string while the count stays the same fails, because the id or the string differs. The source locale can never be pending.

The check fails on: a hit that is in no table (unlisted); an entry with no hit (stale); a different count than listed, up or down (mismatch: a stage that fixes strings must lower the number, so progress is recorded); a manifest with an unknown field, a missing reason or a duplicate; a catalog key that a locale holds and English does not; an unclassified root; and an empty scan. It exits 0 when everything is exact, and with `--final` only when the ledgers are empty (the release condition). `--print-ledger` prints the ledgers that would make the current tree exact, read-only; a person pastes them into the manifest. The report names locales, files and keys, never the text of a hit.

### 7.3 LIC-1 inside the check

A separate section reads `LICENSE` and `NOTICE` and requires, verbatim: the two `Required Notice:` lines (`LICENSE:75,77`), the PolyForm Noncommercial terms (compared with the known license text hash, so a hand edit fails), and the derivation line `NOTICE:175` ("E6 Code 2 is derived from OpenBot commit a31e9a368."). It requires `electron-builder.yml` to package both files. The attribution block of `NOTICE` (lines 1 to 6: the OpenBot name, the Synthetify Labs copyright and the commercial-license contact) is kept verbatim, like `LICENSE`; the rest of `NOTICE` must not show the old name (lines 8 and 9, which name the product, were rewritten in 10b). The in-app license and notices screen is E10 (Q1). When E10 adds the screen, the strings it shows are added to the same table.

### 7.4 Proof

Each part is shown red first: a synthetic catalog and a synthetic source file with an unlisted hit, a stale entry, a count mismatch, an entry with a pattern field, a modified `Required Notice:` line, and an empty scan must each fail with the key or file named and no text echoed; then the real tree. The expected sets (the classes, the manifest, the locale list, the roots) come from one source each, never from what the scan found. The check is not run against screenshots; the screenshot step in 10f reads fixed chrome text only (never user text) and compares it with exact keys, as `hidden-vault-tabs` does after its T14 fix.

## 8. Tests and e2e scripts that name OpenBot

- 48 test files hold 226 lines with `OpenBot`. Those that assert a visible sentence or a name must follow: `src/backend/app-home-folder.test.ts` (18, the `~/OpenBot` folder: stays by D3), `src/preload/app-decoding.test.ts` (10), `src/backend/guarded-walk.test.ts` (3), `src/backend/agent/developer-instructions.test.ts` (3; T16), `src/main/hosted-site-service.test.ts` (2), `src/backend/attachment-files.test.ts` (2), `scripts/e6-isolation-control.test.ts` (2), `src/renderer/src/features/vault/vault-cards-hidden.test.tsx:124-130` (T14 Vault copy), and one each in `src/main/skill-package.test.ts`, `src/main/remote-diagnostics.test.ts`, `src/main/team-api/connector-routes-hidden.test.ts`, `src/backend/agent-workspace-root-migration.test.ts`.
- 97 e2e and smoke scripts hold 311 lines. Assertion-heavy: `messaging-whatsapp-e2e.ts` (11), `messaging-discord-access-e2e.ts` (9), `mobile-release-announcement-e2e.ts` (6), `mcp-oauth-e2e.ts` (5), `antigravity-mcp-load-failure-e2e.ts` (5), `codex-turn-context-e2e.ts` (4), `release-upgrade-e2e.ts` (3), `messaging-slack-ping-reply-e2e.ts` (3), `hermes-catalog-tools-e2e.ts` (3), `codex-midturn-compaction-e2e.ts` (3), `claude-process-crash-e2e.ts` (3). Most of the 97 compare through `t(key)` or only use the name in a comment; 10b and 10c run the full list and fix each assertion.
- The gate scripts (`e6-no-upstream-e2e.ts` and the `e6-hidden-*` modules) read text through `t(key)` and follow the catalog; the T9 paid-term guard test and the manifest in `scripts/e6-paid-term-manifest.json` count words in the catalogs and may need new line numbers after the edits (10b checks it).
- The new brand check is a new script; it does not replace any existing one.

## 9. Stage proposal

Every stage: signed commits, no push, red first for each new check, exact sets, no loosening, no key renames or removals (D4), the gate only on the Manager's go with at least 6 GB free.

- **10b: the check, the manifest and the English text.** Add `scripts/e6-brand-check.ts`, its manifest (with `pending` holding the exact current counts for the 14 other locales and the code roots) and its tests, red first (7.4). Rewrite the English app and mobile catalogs: 1,268 a-name occurrences mechanically, reviewed in the diff; 140 b-service, 4 b-url, 20 h-handle and 14 f-functional occurrences by hand (the neutral English wording becomes the source for the translations); d-ident and c-license entries listed. The Vault copy and its tests move with it. The check passes for `en`. Size: about 1,470 edits in about 100 files of `packages/i18n/src/messages/en`.
- **10c: code strings and files.** `src/main` (155 literals, about 25 shown by the app or other apps, the rest text for logs and failures: Q5), `src/preload`, the renderer and `packages/ui` constants (section 5.1), `packages/contracts` texts, `packages/brand` aria-label, the renderer HTML titles, `resources/cli`, `apps/mobile` (Q6), and the code changes that Q2 needs (legacy vault-name lookup, with tests for old backups and old stored names). Update the tests of section 8. The check passes for all code roots.
- **10d: locales with plain forms, in two commits.** `es`, `fr`, `it`, `pt`, `ru`, `ja`, `zh` first (mechanical a-name replacement by script, diffs reviewed; 138 b-service values re-translated from the new English wording; `ru` verb agreement sampled), then `pl` (5 declined forms by hand). Each commit lowers `pending` by exactly its counts. About 1,200 a-name replacements and 138 b-service rewrites per locale.
- **10e: locales with attached or inflected forms, one commit per locale.** `de` (186 compounds), `nl` (148), `tr` (117 harmony changes and a native read of the 366 unchanged suffixes), `ko` (859 josa changes by script, every diff read), `ar` and `he` (mechanical plus an on-screen check of order and prefixes). `pending` reaches empty.
- **10f: screenshots and the gate.** A new read-only step block in `e6-no-upstream-e2e.ts` (`brand-onboarding`, `brand-sidebar`, `brand-settings`): real pointer, fixed chrome text compared with exact keys, no user text read or reported, screenshots saved; also a run in one RTL and one CJK locale for the layout. Then `bun run dev:automation screenshot` for the three screens requested by the issue. The gate runs once on the Manager's go.

Order and size: 10b is the largest decision stage; 10d and 10e are the volume. I would ask Reviewer to review 10b and one locale in each of 10d and 10e before the rest are done, because the rest repeat the pattern.

## 10. Stage 10b, what was done

- `scripts/e6-brand-check.ts` with its manifest `scripts/e6-brand-manifest.json` and tests `scripts/e6-brand-check.test.ts` (51 tests). Run it with `bun scripts/e6-brand-check.ts` (`--final` for the release, `--print-ledger` to print the ledgers). It reads the 15 locales file by file (229,775 values), 2,875 source files and the renderer pages, and checks `LICENSE`, `NOTICE` and `electron-builder.yml`.
- Red first: the real-tree tests and the command failed on the English catalogs and `NOTICE` before the rewrite (103 English catalog files with hits, `NOTICE` lines 8 and 9), and pass after it; each rule has its own failing case in the unit tests (unlisted hit, stale entry, mismatch, pattern field, empty scan, changed license line, changed attribution block, unclassified root, pending source locale).
- English: 1,339 values changed in `packages/i18n/src/messages/en` (app and mobile): 1,221 plain replacements and 118 written by hand, listed with old and new text in `docs/e6/brand-name-english-rewrites.md` for the copy review. The 10 app-name keys show "E6 Code 2"; the seven T7 and T9 sentences that said "E6 Code 2" now say "E6 Code" (D1). The English catalogs have no form of the old name left except 19 identifier entries (tool names, environment variables, `openbot logout`, `openbot update`, `@openbotgit`), each with its exact tokens in the manifest.
- `NOTICE` lines 8 and 9 now say E6 Code; the attribution block and the derivation line are untouched.
- Ledgers at the end of 10b, as first written: 19,439 catalog hits in the 14 other locales, 1,395 code hits in 476 files, 8 hits in 6 renderer pages, and 16 app-name exceptions per locale (per file and per locale counts; Reviewer's round replaced them with exact lists, see the end of this section).
- Tests that held the old English text were updated: `vault-cards-hidden.test.tsx`, `connector-routes-hidden.test.ts`, the T8 link test (a new `CLEAN_LOCALES` list says which locales must have no address left; `en` is the first), and the e2e scripts that name catalog text (`webhook-analytics`, `workflow-webhook`, `server-setup-page`, `landing-demo`, `mcp-sign-in-public-tools`, `messaging-discord-access`).
- Not done in 10b: the code strings and the Q2 vault-name code (10c), and the 14 other locales (10d, 10e).

### Reviewer's round on 10b (one fix commit)

Five false passes in the check were fixed, each shown first with Reviewer's reproduction (the old check passed it) and then green: (1) the name inside a word (`OpenBota`, `OpenBotem`, `openbotgit`) is a hit; (2) code is read with the TypeScript parser (a string after `({ total: 4 }) / 2;` was lost by the old tokenizer); (3) pages are parsed, entities are decoded (`Open&#66;ot`) and every attribute value is read; (4) catalogs are read through the app's own loaders, so an inline override in an aggregator is checked (phone and source families included); (5) every pending and allowed entry is exact: catalogs by locale, key and plural form with a count; code and pages by file and exact string with a count. With the exact lists the ledgers are 17,861 catalog entries, 1,203 code strings, 7 page strings and 16 app-name exceptions per locale.

Final precision round (Reviewer at `78ce16b6`): any Unicode dash (`\p{Pd}`) and NFKC normalisation in the forms; the long-string hash is over UTF-16 code units; a catalog hit is identified by family, key, form and a hash of its text. Further precision items go to a follow-up issue unless they hide a string that is really shown.

## 10c. Stage 10c, what was done

- **Code strings** (commit "the code strings say E6 Code"): about 1,200 strings in about 460 files (logs, error texts, notices, the renderer page titles, `resources/cli`, the contracts and `packages/ui` constants). "E6 Code 2" only where the installed app is named (notification titles, window and tray names, the default server name, paths, User-Agent). Online services, accounts and the website use neutral wording (D2). Identifiers stay and are listed exactly in `allowedCode` (939 strings, each with a reason): headers, paths, file names, tool names, environment variables, the GitHub App slug `openbotgit`. The 19 roots of agent-facing text are excluded for T16 (ENG-361). The check passes with no pending code or page string.
- **D1 extension, names as macOS lists them** (Reviewer's round): where the text tells the user to find, turn on, drag or quit the app in a macOS list or folder (Privacy & Security, Accessibility, Automation, Screen Recording, notifications, Finder and Applications), the entry is called "E6 Code 2", so those mentions say "E6 Code 2". Eight more keys joined the app-name set (`remoteDesktop.notSharingDescription`, `marketplace.app.automation.refused`, `settings.testNotification.description`, `computerUse.restartRequired.description`, `composer.voice.blocked`, `error.agent.screenCapturePermissionMissing`, `error.update.readOnlyLocation`, `status.agent.screenCapturePermissionNext`), and so did the permission help in the renderer (`ComputerUsePermissionHelp.tsx`) and the default server name fallbacks, which now match `E6 Code 2` in `server-mode.ts`. Only the entry mentions change; the other mentions in the same sentence keep "E6 Code". The eight keys are changed in en, es, fr, it, pt, ru, ja, zh and pl; ar, de, he, ko, nl and tr get them in 10e (they are in `pendingAppName`).
- **Q2, the vault name**: Bitwarden, 1Password and Proton Pass find and make only "Shared with E6 Code"; a vault with the old name is neither found nor used (`src/main/shared-vault-name.test.ts`, red first). Reviewer's round added the use-time rule: items are read and written only in the vault, share or folder whose **current** name is exactly that, checked on every list, search and item read, also for direct ids and cached ids. 1Password indexes only that vault and checks it before each read; Proton Pass fetches only the shares of that name and re-checks the share list before each cached read (the stored vault names hold only that name); Bitwarden re-reads the folder list after each sync and drops the cached folder id when it no longer matches (`src/main/shared-vault-use-time.test.ts`, red first). Bitwarden also fetches an item only when the latest member list of the shared folder holds its id. **Accepted limit:** a provider that renames a vault between the name check and the read (1Password `onepassword-connector-service.ts` `#stillShared` then `items.get`; Proton Pass `vault list` then `item view`) cannot be stopped, because the remote APIs offer no atomic check-and-read; such a rename is a user action in their own password manager (the same line as T2 and T17).
- **English copy review**: the Designer's 34 replacements, applied exactly, and the Marketplace badges "In catalog".
- **sitePage**: 86 website-only keys are excluded (section 11).
- **T7 follow-up, feedback**: nothing to change. The feedback and withdraw tools are already in `CENTRAL_ONLY_TOOL_NAMES` (`src/backend/central-tools.ts`), so an agent is not offered them and the router refuses them while central services are off; the instructions drop the line that tells an agent to call `send_feedback`; there is no other feedback entry in the app (the approval prompt and the "sent" card only appear after that tool runs). Tests: `src/backend/central-tools.test.ts`, `developer-instructions.test.ts`.
- **e2e**: `server-setup-page` passes (it expected the server name "OpenBot" and a link that T8 removed; both updated). `landing-demo` runs the OpenBot website demo (`apps/auth-api`, excluded): it loads the page, finds the renamed iframe title and plays the whole scene, then fails at a step that does not depend on the name: it waits for a "Send message" button while the empty composer shows the voice button instead (screenshot checked; the first runs also timed out while the machine was overloaded). It is not confirmed and not changed here; it is a website test outside the E6 Code release.
- Not changed: `PRIVACY.md`, `CHANGELOG.md`, `docs/architecture/integrations.md` and the auth-api email templates still say "Shared with OpenBot" or "OpenBot account"; they are documents or website text, outside the stages 10a to 10f.

## 10d and 10e. Stages 10d and 10e, what was done

- **10d** (es, fr, it, pt, ru, ja, zh, pl): for the 1,207 values whose English change is the plain replacement, the name was replaced by script ("E6 Code", "E6 Code 2" in the app-name places); the 82 values whose English wording changed (without the 45 website-only `sitePage` values) were re-translated by hand from the new English text with the glossary terms. Polish: the five declined forms (`OpenBota`, `OpenBotem`, `OpenBotowi`) were reworded ("aplikacji E6 Code", "z tą aplikacją E6 Code"), as the name is not declined.
- **10e** (ar, he, nl, de, tr, ko), one commit per locale after one commit for the scripted renames: German hyphen compounds (`E6-Code-Version`, `E6-Code-App`, suspended `E6-Code- und Browser-Werkzeuge`), Dutch `E6 Code-app`, Turkish suffixes by harmony (`'da`, `'dan`, `'daki`; `'u`, `'un`, `'a` stay), Korean josa for a vowel ending (`가`, `를`, `는`, `로`, `와`, `라는`), Arabic and Hebrew unchanged in grammar. The four German window and notification texts name "E6 Code 2" with "von" so the app-name check reads the exact name.
- **Result:** every locale has an empty ledger; `bun scripts/e6-brand-check.ts --final` passes. The glossary check (vault-name marks and exact literal, bare labels equal the name, "GitHub App" kept) applies to every finished locale, so now to all 14. `scripts/e6-no-openbot-links.test.ts` lists all 15 locales as renamed (the website-only `sitePage` files stay exempt outside English).
- **Not done:** native-speaker review of the six 10e locales and of ja, zh, ru, pl (Reviewer reads one locale per group); 10f's live runs, screenshots and gate (the steps are in section 10f; the runs wait for the Manager's go); the macOS screenshot check of Arabic and Hebrew bidirectional order.

## 10f. The live brand steps

Two proofs, with different jobs. **Completeness** is the static check: `bun scripts/e6-brand-check.ts --final` reads every catalog and code string. **Rendering** is three read-only steps of `scripts/e6-no-upstream-e2e.ts`, which show that the running app uses the new catalogs (`scripts/e6-brand-surfaces.ts`). They do not search the page.

Each screen has one root that must be there once and be visible, and static anchors inside it. An anchor must be the only match of its selector in the root, shown (also every ancestor: no `display:none`, `visibility:hidden`, zero opacity, `hidden`, `inert`, `aria-hidden`, or clipping that leaves copy for screen readers only), with a box larger than one pixel inside the window (it is scrolled to first), and must equal the expected copy. For a text anchor that is the text a person sees in it: its text nodes, without any hidden or clipped part inside it. An anchor that the app renders in two variants (the sidebar's full search field and its compact button, both always in the page, the other mode's one marked `aria-hidden`) has each variant exactly once in the root and exactly one of them shown, and the shown one's label is compared. The comparison runs in the page; only booleans and counts leave it.

| step | screen (root) | anchors and expected copy |
|---|---|---|
| `brand-onboarding` (fresh profile only) | language (`main.account-login-screen`) | wordmark "E6 Code 2"; title `account.language.title` |
| | name step (`main.account-login-screen`) | wordmark "E6 Code 2"; title `onboarding.profile.title` |
| `brand-sidebar` | main window (`aside#agent-sidebar`) | label `conversation.globalSearch.title` of the shown search button (full or compact sidebar); window title "E6 Code 2" |
| `brand-settings` | General tab (`section.settings-modal-page`) | page heading `settings.tab.general.title` |
| | Appearance tab (same root) | `settings.interfaceSize.description` |

- The main window shows the app's own name in no element of the page, so its "name chrome" is the window title; the title alone passes nothing, because the root and the search label must be there too. The interface-size row is on the Appearance tab, and it is the step's name anchor: the General tab's description line (`settings.tab.general.description`) is clipped for screen readers only (`.settings-page-description`), so no person sees it, and no other visible General copy shows the name; the General anchor is therefore the visible heading.
- The steps never read an agent row, a message, an input or a thread title.
- Whole-window screenshots (the brand ones and those of the `settings` step) are taken only on a profile that the run created (`--fresh-profile`, or the release gate's own profile); otherwise the step says that it skipped them.
- **A brand step's failure holds fixed diagnostics only**, on every profile: the step's name, the catalog key or selector it was looking for, and counts. The brand steps open and wait through their own path (`brandClick`, `brandWaitForGone`, `brandPhase`, `runBrandStep`), which drops the text of whatever failed: a browser automation error quotes the elements it resolved, and the shared click helper reads the page body. When Settings does not open for the brand step, the `settings` step that follows tries again with the shared helper, as before.
- **Finding a control reads no page content either.** The brand steps use no role or text lookup: to match one, Playwright reads accessible names or text across the page, agent rows and messages among them. They use fixed markup that the app already has, so no app code changed (the UI foundation check allows no test ids): `nav.window-rail button.window-rail-button:has(> svg.lucide-settings)`, `.settings-page-nav button.settings-modal-nav-item[data-key="appearance"]`, the splash element `main.app-loading` and `[role="menu"]`. `scripts/e6-brand-lookups.test.ts` runs the installed Playwright's selector engine on a synthetic page and records every text and name read; it relies on that package's internal injected script, so a Playwright upgrade that moves it fails the test with a message. The `brand-onboarding` walk (fresh profile only) and the steps that are not brand steps still use role and text lookups.
- A step fails on a missing, hidden or doubled root or anchor, on an unreadable or empty read, on a missing screen of a two-screen step, and on any other text.
- Unit tests: `scripts/e6-brand-surfaces.test.ts` (synthetic pages, all 15 locales, and the selectors checked against the component sources) and `brand-anchors.test.tsx` (the real onboarding components, the real sidebar in full and compact mode, the real page rail, and the real Settings with both its anchors around the Appearance click).
- **The onboarding wordmark is part of the app-name set (D1, Manager's decision).** It is the installed app's identity (the brand handoff names the app "E6 Code 2", `build/icon.svg`), so every onboarding screen shows "E6 Code 2": the language screen (the web client's language step draws the same component), the name step, the sign-in screen and the setup-read-error screen. It is a code constant, not a catalog value. The manifest's `wordmarks` list names every screen that draws the wordmark (class `account-login-wordmark`) with the one text it shows; the check reads what each wordmark element renders and fails on a different text, on a screen that is not listed and on a stale entry. Three screens that are not onboarding are listed with "E6 Code": update required, the headless server's setup page and the web client's phone-app screen.
- Not covered by the fresh-profile screenshot rule: the older whole-window screenshots of the `server-menu`, `paid-*`, `hidden-*` and Marketplace steps are still taken on any profile. Not covered by the fixed-diagnostics rule: the failure details of the steps that are not brand steps (`settings` and the others that use the shared click helper) can still hold page text.

## 11. Glossary and copy decisions for the translations (10d, 10e)

Source: the Designer's review of the 147 English rewrites (`Shared/e6/design/copy/t10-english-rewrites-review.md`): 113 entries were OK and 34 were replaced; the 34 replacements are applied exactly in the English catalogs (commit "English copy review").

### Glossary (from the Designer's copy review; binding for 10d and 10e)

Use these terms in all 15 locales.

| Term | Use for | Notes for translators |
|---|---|---|
| **E6 Code** | The product, in sentences (D1) | Never translate. Never "E6 Code's online services" (D2) |
| **E6 Code 2** | Only the 10 places that show the installed app's name: quit, tray, window titles, startup failure titles | Never translate |
| **online services** | Anything hosted: accounts, invitations, shared agents, marketplace listings, webhooks, hosted sites | Plural, no article in running text ("need online services"), never possessive |
| **the connection service** | The remote-connection and directory service (`error.remote.*`, "keep remote sessions") | Replaces a bare "the service", which says nothing |
| **the account service** | The service that pairs and notifies the mobile app | Mobile only |
| **sign in** (verb), **sign-in** (noun), **account** | Signing in; the user's account | No owner ("your account", never "your OpenBot account") |
| **the developers** | The people who make the app: feedback, bug reports | **Not "the team"**: the app has its own teams and team members (`error.team.*`, Teams), so "Send to the team" is ambiguous |
| **us** | Website pages only ("Contact us") | First person for the site's owner |
| **the bot** | The Slack or Discord bot user that people mention (Q3) | Refer back with "it". Do not swap in "E6 Code" when the bot is what acts |
| **the GitHub App** | The GitHub App the GitHub connector uses | Keep "GitHub App" in English (it is GitHub's product term) |
| **Shared with E6 Code** | The vault and folder name in 1Password, Bitwarden and Proton Pass (Q2) | **Never translate.** Keep it literally in English, as `de` already does for the old name. Use the locale's own quotation marks |
| **Reviewed** / **Verified** | Marketplace badges | See the ⚠ D2 note: true only if E6 reviews what it ships |
| **the web app** | The browser client | — |
| **hosted site** | A site agents published (was openbot.site) | — |

Answers to Builder's question:
- **"online services": yes.** Keep it plural and without an owner.
- **"the bot": yes.** But the Slack invite note must say the bot joins, not E6 Code.
- **"the team": no, in the app.** Use "the developers". On the website, use "us".
- **"Reviewed" / "Verified": the words are fine, the claim may not be.** They are badges that state a guarantee. Keep them only if E6 reviews the catalog it ships; otherwise use "In catalog" (Manager decides).

### Decisions that came with the review

- **Marketplace badges.** The three keys `marketplace.skills.source.verified`, `marketplace.skills.source.verifiedLong` and `marketplace.skills.source.publicLong` ("Verified", "Verified", "Reviewed") say **"In catalog"** in English, because a bare "Verified" or "Reviewed" reads as E6's own guarantee. The other 14 locales still hold their old words and must be translated to "In catalog" in 10d and 10e (the brand check does not see these three keys, so they are listed here and in the 10d and 10e checklists).
- **The 34 replaced English texts** change meaning in places ("the developers", "the connection service"), so the 14 translations of those keys are redone from the new English text in 10d and 10e, not only renamed.
- **Website pages (`sitePage.*`).** These keys are used only by `apps/auth-api` (checked with `git grep`: no other file reads them). The 86 keys that hold the name in some locale are listed in `excludedCatalogKeys` in the manifest as "website only, Q4"; their 14 translations (1,203 values, 1,301 hits) are not done. English for the three contact keys follows the Designer ("Contact us"). If E6 gets a website, those keys are renamed or replaced then (OPEN-8).
- **The vault name is never translated** ("Shared with E6 Code"), and it is quoted with the locale's own quotation marks in the sentences that ask the user to create it. It is wrapped in the locale's own quotation marks when it stands in a sentence: ar « », de „ “, es « », fr « » (spaces allowed inside), he “ ”, it « », ja 「 」, ko “ ”, nl “ ”, pl „ ”, pt “ ”, ru « », tr “ ”, zh “ ”. A value that is only the name (a field label) stays bare. **"GitHub App" is kept** in every locale (GitHub's product term). `bun scripts/e6-brand-check.ts` enforces both (`glossaryVerdict`): which keys they apply to is pinned in the manifest (`vaultName` and `githubAppKeys`, section 7.2), not read from the English values. English is always checked (section 7.2). Every other locale that has no pending entry serves every pinned key as a single string (section 7.2). There, each key in `sentenceKeys` holds the name in the locale's own marks, each key in `labelKeys` equals it, and each key in `githubAppKeys` holds the text "GitHub App".
- **Known limits of the pinned names** (accepted by the Manager for T10; no code covers them):
  - A pinned value that holds one correct name (for the vault, in its quotation marks) and also a second mention in a different casing or spacing still passes.
  - Only English is searched for unpinned mentions. A translated name in a non-English value of a key that is not pinned cannot be found by its literal text.
  - An invisible left-to-right mark (U+200E) inside a word evades the unpinned English search, and so do other direction marks such as U+200F and U+2066. It cannot change the vault lookup, which uses the name written in the code, and it shows nothing wrong.
- **One more limit, ACCEPTED (Manager, 2026-11-26):** outside English, a pinned GitHub App value only has to hold the text "GitHub App", so letters joined after it pass ("GitHub Application" would). Some translations join a grammatical ending to the term. It goes to ENG-371, the native-speaker review, which also covers the Turkish "GitHub Appnın" and the 16 untranslated Dutch keys on the mobile Bitwarden page.
