# No paid features in E6 Code 2 (T9, ENG-353)

Status: implemented on `eng-353-t9-no-paid-features`; reviewed per stage.
Decisions behind it: COM-1 and LIC-1 (E6 Code 2 is never sold). Provisional choice of the Manager: paid features are **deleted, not gated**. The account and hosted-server connection code that T7 gates behind `CENTRAL_SERVICES_AVAILABLE` stays behind that flag.
Related: [no-central-api.md](no-central-api.md) (T7, section 2 lists what T9 owns), [upstream-services.md](upstream-services.md) (T5).

## What is gone

| Stage | Removed |
| --- | --- |
| 9a | Credit models in workflow steps: no entry in the step menus, `edit_workflow` and the create and save paths refuse a credit step (`creditStepWriteRefusal`, one shared write boundary), and a stored credit step is read as it is, shown as unavailable with its output playable, and never run. Sunra and Higgsfield keep their own credits (they are the user's accounts with those services, not E6's). |
| 9b | Settings pages and tabs for billing, referral, license and hosted servers; the credits page; plan, upgrade, order, paywall, pricing and upsell dialogs and reminders; the server-menu credit cards; referral code capture at sign-in, in the web client and in the app; the IPC groups `billing`, `credits`, `license`, `referral` and the purchase channels of `hosted-servers` with their preload decoders and desktop services. |
| 9c | The Team API capability `workflows-credit-media-v1` (route, client, decoding; a stale request gets the JSON 404); the paid analytics events (`limit_reached` stays as a local capacity count that sends nothing); the OpenBot members of the workflow IPC contract; the OpenBot credit balance in the media API; the unused host-header methods of `central-auth-manager`. |
| 9d | Translations of the two new messages into the 14 other languages; the leftover words "billing pages" in the external-links setting (found by the e2e step below, fixed in all 15 languages); the inventory below and its test; the old-preference startup proof; the screenshots of the e2e run. |

## What the scan still finds, and why

The scan is the one the task names, over `src`, `packages/ui` and `packages/contracts`:

```
git grep -n -i -E 'stripe|billing|credits?|pricing|referral|hosted.?server|paywall|upgrade' -- src packages/ui packages/contracts
```

`scripts/e6-paid-term-manifest.json` lists every file that the scan finds, by exact path, with its group; `scripts/e6-paid-term-inventory.ts` holds the reason of each group. `scripts/e6-paid-term-inventory.test.ts` compares the scan with the manifest path by path and fails on any file that was added, removed or renamed (a new paid file cannot take the place of a listed one), on a path listed twice or a group that does not exist, when this table's number of files or hit lines of a group differs from the scan, or when a client uses the plan, checkout, catalog or order parsers of `hosted-servers.ts`. To add a file on purpose, run `bun scripts/e6-paid-term-inventory.ts --write-manifest --group=<id>` and justify it in the review; `bun scripts/e6-paid-term-inventory.ts` prints the numbers for this table.

| Group | Files | Hit lines | Why it stays |
| --- | --- | --- | --- |
| `server-side-contracts` | 10 | 680 | Contracts that apps/auth-api, the mobile app and the hosting scripts still use. Server-side, not in the desktop bundle: the desktop imports none of them except the stored-data and disk-size imports that the guard test lists, and from hosted-servers.ts only the connection helpers (the plan, checkout, catalog and create-order parsers in it have no desktop caller; a test proves it). |
| `server-side-ui` | 6 | 131 | UI helpers that only apps/auth-api renders (OrderForm, money, CreditIcon, MakerLogo, their CSS and package exports). No desktop or web-client file imports them; the guard test fails if one does. |
| `hosted-server-connection` | 62 | 462 | A hosted server as a place to connect to: list, join, start, wake, restart, delete, install claim, storage and memory display, and the safe-mode and WebSocket plumbing around it. No price, plan, order, upgrade or purchase. The account side stays behind CENTRAL_SERVICES_AVAILABLE (T7). Some of these files also name a provider's media or usage credits (third-party-credits below) or the CRM Stripe key store (application-services); the hosted-server wiring is their main content. |
| `third-party-credits` | 66 | 419 | Credits, balance, quota or billing of a service the user signs in to (Claude, Codex, Cursor, Grok, Muse, ACP agents, Sunra, Higgsfield): the provider's state shown as the user's own, never E6's. Includes the provider media services and their credit read-outs in the page rail, workflow media steps and the Team API. |
| `credit-step-refusal` | 14 | 175 | The T9 removal itself: the code that refuses to write, shows as unavailable and never runs a workflow step on a credit model, and the tests that prove it and that guard the removals. |
| `crm-stripe` | 21 | 94 | The CRM page's Stripe connector and customer fields: it reads the user's own Stripe account with the user's own read-only key. Not E6 billing. |
| `marketplace-apps` | 3 | 75 | Marketplace entries for third-party apps (Stripe, RevenueCat, Higgsfield, Sunra and others) whose own description uses these words, and the MCP server list that offers Stripe's server. Not E6 features. |
| `vault-billing-contact` | 26 | 66 | A vault card's billing-address contact: the user's own card autofill, not a purchase flow. |
| `other-meaning` | 19 | 42 | The word means something else: a WebSocket or SQLite upgrade, a database upgrade note, a model's list price in a cost estimate, a feedback or channel icon name, a browser flow-control credit, a docs comment. |
| `stored-history` | 43 | 186 | History that must stay readable: database migrations, released schemas and their tests, and the release notes of past versions in 15 languages. A past note is not an offer in this build. |
| `fixtures` | 41 | 232 | Stories, preview and mock data: sample text and fake rows, no behaviour. |

### The kept server-side contracts

`apps/auth-api`, the mobile app and the hosting scripts still use `billing`, `billing-details`, `credits`, `credit-media`, `license`, `referral`, `custom-server-plans`, `promotion-code` and `hosted-servers` (and `OrderForm`, `money`, `CreditIcon`, `MakerLogo` with their CSS in `packages/ui`). Those are server-side, not in the desktop bundle. `src/main/paid-features-removed.test.ts` parses every import, require, re-export and dynamic import of the desktop, the web client, `packages/ui` and `packages/team-client`, and fails on any of those contracts or helpers except five exceptions. Each exception names its file, module, exact imported names and whether each is type-only:

| File | Module | Names | Why |
| --- | --- | --- | --- |
| `src/main/hosted-server-bootstrap.ts` | `billing` | `serverStorageGb` | the disk size of an existing hosted server |
| `src/main/central-auth-records.ts`, `src/main/remote-server-stored-shape.ts`, `packages/team-client/src/remote-directory.ts` | `custom-server-plans` | `type CustomServerPlan`, `optionalCustomServerPayment` | decode saved server data that an older build wrote |
| `src/preload/team-decoding.ts` | `custom-server-plans` | `parseCustomServerPlan` | the same stored data, at the preload boundary |

A widened import, `export *`, a re-export, a namespace or default import, a dynamic import or a type-only name imported as a value fails the test.

## Old data stays readable and is ignored

- **Workflows.** A stored credit step still opens; it shows that it is unavailable and is never run (tests of 9a and its fixes).
- **Saved servers.** A saved server that carries a plan of an older build still loads: the plan is decoded and forwarded, never shown (the five exceptions above).
- **Window preferences.** Older builds wrote `openbot:server-plan-reminders`, `openbot:hosted-server-upsell:v1:<account>`, `openbot:server-upgrade-offered:<server>` and `openbot.referral-code.v1` to the window's localStorage; the old web client also wrote `openbot.promotion-code.v1` (the e2e run seeds it too; the web client itself is another build and has no checkout any more, and `promotion-code` is a server-side contract of `apps/auth-api`). Nothing reads them any more: `src/renderer/src/features/servers/servers-context.test.tsx` mounts the servers provider with those keys present, with and without central services, and checks that no key is read, written or removed and that every value is unchanged (it fails if a read of one key is added). The e2e run (below) does the same in the real app.
- **Release notes.** The release notes of past versions are history in 15 languages. They stay.

## Proof in the e2e run

`scripts/e6-no-upstream-e2e.ts` (the default scenario, also phase 1 of `--release-gate`) has these steps for T9, each with screenshots in the run's `screens` folder. **The required run is in English**: the paid-surface words are English, and the step `paid-language` fails on any other UI language. Other languages are supplemental: they only get the amount and payment-processor checks.

| Step | Runs on | What it does |
| --- | --- | --- |
| `paid-language` | every profile | Fails unless the UI language is English. |
| `old-preferences` | a profile that the run created | Seeds six old keys with the values the old code wrote (a time record, the four upsell fields, `low` and `full`, an 8-character referral code, a promotion code), reloads the window, waits for the workspace and requires every key to have its exact value. It fails on a vanished key, a changed value or a failed read. It puts the keys back in a `finally`. |
| `paid-settings` | every profile | The Settings window must list exactly the 11 tabs of a window without central services (ids in `SETTINGS_TABS_CENTRAL_OFF`, kept equal to `navItems` by a test). Each is pressed, must become the selected tab with its own panel, and its text must be read and not empty; the text is scanned and photographed (`paid-settings-NN`). |
| `paid-step-menu` | every profile | Opens the Add node menu (10 nodes in 3 groups), reads and photographs it, and closes it. Nothing is written. |
| `paid-model-list` | a profile that the run created | Adds an Image step, opens its model list, reads and photographs it, and removes the step again in a `finally` (autosave would keep it); it fails if the step is still there. |
| `paid-agent-settings` | every profile | Opens the settings of the probe agent, reads and photographs them. |

The two steps that write to the profile run only where the run created the profile (`--fresh-profile`, or phase 1 of `--release-gate`). On any other profile they are reported as skipped with that reason and are not required.

A step fails on an amount of money or a payment processor in any language, and, on an English UI, on the words billing, pricing, upgrade, subscribe, checkout, referral, paywall, top up, invite friends, hosted servers, and (except in a provider's own model list) credits. A surface that cannot be read or is empty fails.
