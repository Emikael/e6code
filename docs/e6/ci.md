# CI

E6 Code 2 has one workflow, `.github/workflows/ci.yml` (T13, ENG-355). It runs on a push and a pull request to `e6-next`. It also has a manual trigger (`workflow_dispatch`); GitHub offers manual runs only for workflows that are on the default branch, so confirm it on T13b. It uses no secret except GitHub's `GITHUB_TOKEN`, no `vars.*`, no other repository, and only GitHub's `ubuntu-latest` runners. Its first run on GitHub is T13b, after gate G1: until then none of it has run on GitHub.

## Jobs that run

| Job | What it checks |
| --- | --- |
| `detect` | Picks the jobs that a change needs. A push or a manual run runs all of them, except `changelog`, which runs on pull requests only. |
| `check` | Unused code, image assets, Markdown links, UI rules, lint, desktop types and build, migrations, translations, ratcheted types, agent context size, What's new notes, minimum app versions, scripts that change `HOME` while they run, or start themselves again with their own `HOME`. |
| `browser` | The embedded browser, in a real Electron app under a virtual display. |
| `tests-desktop` | The Vitest suite, in two shards. |
| `signal-e2e` | The relay service, locally. |
| `automation-cli-e2e` | The Local scripts command line tool. |
| `team-api-routes-e2e` | The Team API routes. |
| `reverse-actions-e2e` | The end-to-end scripts for actions and their reverses. |
| `provider-fakes-e2e` | The provider integrations, against fake providers. |
| `surfaces` | Type checks of the parked workspaces and shared packages, also the website and API. |
| `changelog` | On a pull request: a release note, or the `no-changelog` label, and the format of every note file. |
| `storybook` | The Storybook build. |
| `all-checks-pass` | Fails when any other job failed or was cancelled. |

## The release note rule

It was `changelog.yml`. The `Changelog` job runs for pull requests only. It looks for a note first. Only when there is none does it read the pull request's labels, at that moment and not from the event, so after you add `no-changelog`, re-run the failed jobs. A label change alone starts no run. When there is no note and it cannot read the labels, it fails.

Not moved: the checks of the mobile app's update sections and of its Discord announcement. The commit hook still checks staged mobile update sections.

## Jobs that were dropped

The maintainer decided this list on ENG-355. Their code and test scripts stay in the tree. Restore a job from commit `f66cbe17` (`git show f66cbe17:.github/workflows/ci.yml`). A version that comes back must use E6's own secrets and no OpenBot repository.

### `deploy-production`: Deploy Cloudflare production

- **Purpose:** Deployed OpenBot's website, account service and site router to its Cloudflare account.
- **Secrets:** `APNS_KEY_ID`, `APNS_PRIVATE_KEY`, `B2_WORKER_APPLICATION_KEY_EU`, `B2_WORKER_KEY_ID_EU`, `BOAT_API_KEY`, `BOAT_WEBHOOK_SECRET`, `CLOUDFLARE_PRODUCTION_DEPLOY_TOKEN`, `CLOUDFLARE_SITE_ROUTER_DEPLOY_TOKEN`, `COMPANY_SIGN_IN_SECRET`, `EMAIL_SMTP_PASSWORD`, `FCM_SERVICE_ACCOUNT`, `HOSTED_ARCHIVE_KEY_SECRET`, `LASER_FLOW_DEPLOY_KEY`, `OPENBOT_GITHUB_APP_PRIVATE_KEY`, `OPENPANEL_CLIENT_ID`, `OPENPANEL_CLIENT_SECRET`, `REMOTE_AUTH_WEBHOOK_SECRET`, `REMOTE_TICKET_PRIVATE_JWK`, `REMOTE_TICKET_PUBLIC_JWKS`, `SERVER_CLAIMS_ADMIN_TOKEN`, `SITE_OPERATIONS_ADMIN_TOKEN`, `SITE_REPORT_HASH_SECRET`, `SKILLS_ADMIN_TOKEN`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- **Vars:** `CLOUDFLARE_ACCOUNT_ID`, `SITE_HOSTING_EXPECTED_ENABLED`
- **OpenBot repositories:** `nightly-labs/openbot-laser-flow`
- **Bring back:** With E6's landing page and hosted services, after the desktop app is finished, as an E6 version.
- **Steps:** Check out repository; Check out the home page beam; Set up Bun; Skip when production has a newer commit; Build production Worker; Keep the code files of earlier builds; Prepare runtime secrets; Apply production D1 migrations; Deploy public site router; Deploy email relay Worker; Deploy production Worker; Remove temporary runtime secrets; Verify production deployment.

### `api`: API

- **Purpose:** Type checked, tested and built OpenBot's website and account service, with its hosted, billing and credits tests, and uploaded a preview build. The type check now runs in `surfaces`.
- **Secrets:** `LASER_FLOW_DEPLOY_KEY`
- **Vars:** none
- **OpenBot repositories:** `nightly-labs/openbot-laser-flow`
- **Bring back:** With the landing page, after the desktop app is finished, without the private home page code.
- **Steps:** Check out repository; Look for the home page beam key; Check out the home page beam; Set up Bun; Check API; Upload preview build.

### `mobile-share-sender-e2e`: Share extension page E2E

- **Purpose:** Drove the page that the iPhone share extension runs.
- **Secrets:** none
- **Vars:** none
- **OpenBot repositories:** none checked out
- **Bring back:** After the desktop app is finished.
- **Steps:** Check out repository; Set up Bun; Run the share extension page E2E test; Upload the share extension page E2E report.

### `mobile-ota-e2e`: Mobile update server E2E

- **Purpose:** Ran the mobile app's update server with a local bucket, and its release note and announcement tests.
- **Secrets:** none
- **Vars:** none
- **OpenBot repositories:** none checked out
- **Bring back:** After the desktop app is finished.
- **Steps:** Check out repository; Set up Bun; Run the mobile update server E2E test; Run the mobile OTA release notes E2E test; Run the mobile release announcement E2E test; Upload the mobile update E2E reports.

### `mobile-runtime`: Mobile runtime version

- **Purpose:** Said when a pull request made a new native version of the mobile app.
- **Secrets:** none
- **Vars:** none
- **OpenBot repositories:** none checked out
- **Bring back:** After the desktop app is finished.
- **Steps:** Check out repository; Find changes that can reach the native build; Set up Bun; Install the base commit; Compare the runtime versions.

## Steps that were dropped from kept jobs

| Job and step | Why | Bring back |
| --- | --- | --- |
| `check`: Check released database schemas (`git fetch` of `v*` tags, then `bun scripts/released-schema-fixtures.ts --check`) | It builds the expected file from release tags of v0.1.12 and later, so it cannot check the committed `releases.json` without them. E6 has no release tag. With E6 Code 1's tags it fails: they are all older, so it compares an empty list. | When E6 has its first release tag. |
| `surfaces`: Validate the remote Compose files (`bun run remote:check:compose`) | This build refuses server mode (ENG-351). | Servers phase. |

## Removed workflows

All are in commit `f66cbe17`: `git show f66cbe17:.github/workflows/<file>`. "Needs" lists what the file named; GitHub's own token is not listed. The return phases other than the mobile ones are proposals for the maintainer.

| Workflow | What it did | Needs | Bring back? |
| --- | --- | --- | --- |
| `changelog.yml` | Required a release note on each pull request and checked the note files, the mobile update sections and the mobile Discord announcement. | none | Partly kept: the note rule and the note file check are the `Changelog` job of `ci.yml`. The mobile checks: after the desktop app is finished. |
| `cloudflare-preview.yml` | Uploaded a preview of the website for a pull request. | secrets `CLOUDFLARE_PREVIEW_DEPLOY_TOKEN`; vars `CLOUDFLARE_ACCOUNT_ID`; environments `cloudflare-preview` | With the landing page, after the desktop app is finished. |
| `contribution-policy.yml` | Applied OpenBot's rules for outside issues and pull requests: labels, comments, closing. | none | No. `CONTRIBUTING.md` asks for an agreed issue first. |
| `cua-driver.yml` | Checked that the pinned Computer Use driver still installs. | none | Yes, as an E6 version, in the release phase. |
| `mobile-ota.yml` | Sent over-the-air updates to the mobile app. | secrets `EXPO_TOKEN`, `MOBILE_OTA_PRIVATE_KEY`, `MOBILE_OTA_R2_ACCESS_KEY_ID`, `MOBILE_OTA_R2_SECRET_ACCESS_KEY`; vars `CLOUDFLARE_ACCOUNT_ID`; environments `release-mobile-ota` | After the desktop app is finished. |
| `mobile-release-announcement.yml` | Announced a mobile release on Discord. | secrets `DISCORD_MOBILE_RELEASE_WEBHOOK_URL`; vars `DISCORD_MOBILE_RELEASE_ROLE_ID`; environments `release-mobile` | After the desktop app is finished. |
| `mobile-updates-deploy.yml` | Deployed the mobile update server. | secrets `CLOUDFLARE_MOBILE_UPDATES_DEPLOY_TOKEN`; vars `CLOUDFLARE_ACCOUNT_ID`; environments `cloudflare-production` | After the desktop app is finished. |
| `norbiai-review.yml` | Had OpenBot's review bot review pull requests. | self-hosted runner | No. |
| `provider-cli-canary.yml` | Tested the newest provider CLI releases on a schedule and opened an issue when one broke. | names the repository `nightly-labs/openbot` | Yes, as an E6 version, in the release phase, with E6's own blocklist address. |
| `provider-live-e2e.yml` | Ran one real turn on Codex, Claude and Gemini ([how](../provider-live-e2e.md)). | names the repository `nightly-labs/openbot`; self-hosted macOS runner | Yes, as an E6 version, when E6 has its own runner with provider sign-ins (release phase). |
| `publish-android-apk.yml` | Made the Android APK public. | none | After the desktop app is finished. |
| `release-android-apk.yml` | Saved the Android APK on a draft release. | secrets `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY`; environments `release-android` | After the desktop app is finished. |
| `release-android.yml` | Built the Android app and uploaded it to Google Play. | secrets `EXPO_TOKEN`, `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY`; environments `release-android` | After the desktop app is finished. |
| `release-health.yml` | Compared a new release with the one before it, from production analytics. | secrets `OPENPANEL_CLICKHOUSE_PASSWORD`, `OPENPANEL_CLICKHOUSE_USER`, `RELEASE_REGRESSION_SSH_HOST`, `RELEASE_REGRESSION_SSH_KEY`, `RELEASE_REGRESSION_SSH_KNOWN_HOSTS`, `RELEASE_REGRESSION_WEBHOOK_URL`; environments `analytics`; names the repository `nightly-labs/openbot` | No while analytics are off. |
| `release-ios.yml` | Built the iPhone app and uploaded it to TestFlight. | secrets `ASC_ISSUER_ID`, `ASC_KEY_ID`, `ASC_PRIVATE_KEY`, `EXPO_TOKEN`; environments `release-ios`; runner label `xcode-27`, which is not a standard GitHub label | After the desktop app is finished. |
| `release-regression.yml` | Reported release regressions from production analytics each day. | secrets `OPENPANEL_CLICKHOUSE_PASSWORD`, `OPENPANEL_CLICKHOUSE_USER`, `RELEASE_REGRESSION_SSH_HOST`, `RELEASE_REGRESSION_SSH_KEY`, `RELEASE_REGRESSION_SSH_KNOWN_HOSTS`, `RELEASE_REGRESSION_WEBHOOK_URL`; environments `analytics`; names the repository `nightly-labs/openbot` | No while analytics are off. |
| `release-rollout.yml` | Set the share of installed apps that were offered a release. | none | No while app updates are off. Decide with updates (OPEN-2). |
| `release-upgrade-history.yml` | Checked that the newest release starts on data of old OpenBot releases. | names the repository `nightly-labs/openbot` | Yes, as an E6 version, once E6 has releases (release phase). |
| `release.yml` | Built, signed and published the desktop app, the server packages and images, and announced the release. | secrets `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_ID`, `APPLE_TEAM_ID`, `BOAT_TEMPLATE_API_KEY`, `CLOUDFLARE_PRODUCTION_DEPLOY_TOKEN`, `CSC_INSTALLER_KEY_PASSWORD`, `CSC_INSTALLER_LINK`, `CSC_KEY_PASSWORD`, `CSC_LINK`, `DISCORD_RELEASE_WEBHOOK_URL`, `MAC_PROVISIONING_PROFILE`; vars `CLOUDFLARE_ACCOUNT_ID`, `DISCORD_RELEASE_ROLE_ID`, `RELEASE_STAGING_PERCENTAGE`; environments `release`, `cloudflare-production` | Yes: E10 writes E6's release pipeline. |
| `remote-desktop-runtime.yml` | Built and published the remote desktop runtime. The build no longer packages it. | none | No for release 1. Decide in the servers phase. |
| `status-page.yml` | Ran OpenBot's public status page and its alerts. | secrets `STATUS_WEBHOOKS`; environments `github-pages`; names the repository `nightly-labs/openbot` | No, unless E6 runs services (servers phase). |
| `windows-installer-e2e.yml` | Downloaded two OpenBot installers from the releases of the workflow's own repository (`GITHUB_REPOSITORY`), built the pull request's installer from the app of the newer one, then installed the older one on Windows and updated it with that build. | releases `v0.52.1` and `v0.53.0` in that repository, each with `OpenBot-<version>-x64.exe` | Yes, as an E6 version, once E6 has a released installer (release phase). |

### Names, jobs and steps of the removed workflows

- `changelog.yml`, "Changelog": *Release notes*: Check out repository; Set up Bun; Require release notes; Check changelog fragments; Check the mobile OTA sections; Check the mobile Discord announcement.
- `cloudflare-preview.yml`, "Cloudflare preview": *Find the pull request build*: Find the pull request and its build. *Upload Cloudflare preview*: Check out main; Set up Bun; Build the main Worker config; Download the pull request build; Require the main Worker config; Upload preview version; Add preview comment.
- `contribution-policy.yml`, "Contribution policy": *Apply contribution policy*: Check out the default branch; Set up Bun; Apply the policy.
- `cua-driver.yml`, "Computer Use driver pin": *Install the pinned driver (${{ matrix.target }})*: Check out repository; Set up Bun; Install and verify the pinned driver.
- `mobile-ota.yml`, "Mobile OTA update": *${{ inputs.action }} (${{ inputs.platform }}, ${{ inputs.channel }})*: Check out the commit of the update; Require update credentials; Set up Bun and Node; Check the mobile source; Read the public values of the build environment; Run the update.
- `mobile-release-announcement.yml`, "Announce mobile release on Discord": *Find the posts that are due*: Check out main; Set up Bun; Compare production with the post tags. *Post on Discord*: Check out main; Set up Bun; Post the announcements.
- `mobile-updates-deploy.yml`, "Deploy mobile update server": *Deploy the update Worker*: Check out repository; Require the deploy token; Set up Bun; Typecheck the update server; Run the update server E2E test; Deploy the update Worker; Verify the deployment.
- `norbiai-review.yml`, "NorbiAI PR Review": *authorize*: Verify the requester can merge. *review*: Checkout repository; Resolve pull request; Load previous findings and author responses; Run NorbiAI review; Publish PR comment; Block on unresolved P0 and P1 findings; Report commit status.
- `provider-cli-canary.yml`, "Provider CLI canary": *Newest provider CLIs*: Check out repository; Set up Bun; Run the provider CLI canary; Upload the report. *Report a failed canary*: Open or close the alert issue.
- `provider-live-e2e.yml`, "Provider live E2E": *Real provider turns*: Check out repository; Set up Bun; Set up the newest Node 24; Run the live provider test; Show the result of each provider; Upload the report.
- `publish-android-apk.yml`, "Publish the Android APK": *Make the APK release public*: Check out; Set up Bun and Node; Make the draft of the newest Google Play version public.
- `release-android-apk.yml`, "Stage the Android APK": *Save the APK on a draft GitHub release*: Check out; Set up Bun and Node; Set up Ruby for Fastlane; Install Fastlane; Download the universal APK; Check the APK and save it as a draft release.
- `release-android.yml`, "Release Android to Google Play": *Build Android and upload to Google Play*: Check out release commit; Require release credentials; Free runner disk; Set up Bun and Node; Set up Java; Set up Ruby for Fastlane; Install and verify Android tools; Give Gradle more memory; Install dependencies; Check source; Compute the runtime version of this commit; Build production Android on this runner; Save signed AAB; Check the update settings of the binary; Upload to Google Play; Summarize release. *Stage the APK*: calls ./.github/workflows/release-android-apk.yml. *Record the store build*: Check out release commit; Set up Bun; Tag the commit with the build and its runtime version.
- `release-health.yml`, "Release health": *Check the newest release*: Check the age of the newest release; Check out repository; Set up Bun; Restore the last posted rows; Open the tunnel to the analytics server; Check the release; Post a notice after a failure; Save the posted rows; Remove the key and the report.
- `release-ios.yml`, "Release iOS to TestFlight": *Build iOS and upload to TestFlight*: Check out release commit; Require release credentials; Set up Bun and Node; Select and verify iOS tools; Install dependencies; Check source; Compute the runtime version of this commit; Build production iOS on this runner; Save signed IPA; Check the update settings of the binary; Upload to App Store Connect; Summarize upload. *Record the store build*: Check out release commit; Set up Bun; Tag the commit with the build and its runtime version.
- `release-regression.yml`, "Release regression report": *Compare the newest release*: Check out repository; Set up Bun; Restore the last sent statuses; Open the tunnel to the analytics server; Send the report; Clear the state after a failure; Save the sent statuses; Remove the key and the report.
- `release-rollout.yml`, "Release rollout": *Set the rollout percentage*: Check the inputs; Check out repository; Download the update manifests; Set up Bun; Change the rollout percentage; Upload the update manifests; Check the published manifests.
- `release-upgrade-history.yml`, "Release upgrade history": *Upgrade from ${{ matrix.label }}*: Read the newest published release; Check out the newest release; Set up Bun; Download the newest release; Upgrade from the old release; Upload the report. *Upgrade a large database*: Check out repository; Set up Bun; Upgrade the generated database; Upload the report.
- `release.yml`, "Release desktop": *Validate release tag*: Check out tagged source; Require release commit on main; Set up Bun; Validate release version; Read the rollout percentage; Require deployed Universal Links support. *Check Host signing keychain*: Check out source; Set up Bun; Build the Host signing keychain and sign a throwaway package. *Check Windows Artifact Signing*: Check out source; Set up Bun; Log in to Azure Artifact Signing; Cache Azure Artifact Signing token; Sign a throwaway executable now and after a release build's delay; Log out of Azure Artifact Signing. *Run repository check*: Check out tagged source; Set up Bun; Run repository check. *Build signed macOS ${{ matrix.label }} release*: Check out tagged source; Set up Bun; Require signing and notarization credentials; Install dependencies; Install and verify native runtimes; Install Developer ID provisioning profile; Build, sign, and notarize ${{ matrix.label }} update artifacts; Verify packaged application metadata and launch; Verify application signature and notarization; Verify release files; Upgrade from the previous release; Test native tenant setup; Build, sign, notarize, and verify Host installer; Generate checksums; Generate macOS release SBOM; Generate Host package SBOM; Attest macOS release provenance; Include macOS provenance bundle; Upload macOS release assets. *Build ${{ github.event_name == 'push' && 'signed' \|\| 'unsigned' }} Windows x64 release*: Check out tagged source; Set up Bun; Install and verify provider control artifacts; Log in to Azure Artifact Signing; Cache Azure Artifact Signing token; Build NSIS installer; Log out of Azure Artifact Signing; Verify packaged application metadata and launch; Verify installer; Upgrade from the previous release; Generate checksums; Generate Windows release SBOM; Attest Windows release provenance; Upload Windows release assets. *Build unsigned Linux ${{ matrix.arch }} release*: Check out tagged source; Set up Bun; Install a virtual display for the launch check; Run Linux checks; Install and verify provider control artifacts; Build AppImage; Permit the Electron sandbox for the verification build; Verify packaged application metadata and launch; Verify AppImage; Mount the AppImage without libfuse2; Upgrade from the previous release; Generate checksums; Generate Linux release SBOM; Attest Linux release provenance; Upload Linux release assets. *Build Docker image ${{ matrix.platform }}*: Check out tagged source; Download Linux release assets; Check the AppImage against the release checksums; Build the image; Start and stop the image; Save the image; Upload the image. *Publish GitHub Release*: Check out tagged source; Set up Bun; Download macOS ARM64 release assets; Download macOS x64 release assets; Download Windows release assets; Download Linux x64 release assets; Download Linux arm64 release assets; Generate combined checksums; Publish GitHub Release. *Announce the release on Discord*: Check out tagged source; Set up Bun; Post the announcement. *Publish boat server snapshot*: Check out tagged source; Set up Bun; Build and select production snapshot. *Publish Docker image*: Download the amd64 image; Download the arm64 image; Push the image; Attest Docker image provenance; Verify anonymous Docker image access. *Open Nix sources PR*: Check out main; Set up Bun; Update nix/sources.json; Open the PR.
- `remote-desktop-runtime.yml`, "Remote desktop runtime": *Read build identity*: Check out repository; Set up Bun; Install dependencies; Require a recipe version bump for build process changes; Read input digest; Check existing release and stable release; Select build mode; Export build mode. *Build ${{ matrix.target }}*: Check out repository; Restore successful PR runtime build; Set up Bun; Set up Windows Node.js; Export Windows tool paths; Install macOS build dependencies; Set up Windows build dependencies; Install Linux build dependencies; Install dependencies; Build runtime on Linux; Build runtime on macOS; Build runtime on Windows; Verify runtime; Run macOS smoke test; Run Linux smoke test; Check Linux runtime libraries on Ubuntu 26.04; Create deterministic archive; Generate runtime SBOM; Attest runtime provenance; Upload runtime build. *Publish immutable runtime prerelease*: Check out repository; Set up Bun; Install dependencies; Download macOS ARM64 build; Download macOS x64 build; Download Windows build; Download Linux x64 build; Create common release manifest; Publish or verify immutable prerelease; Confirm stable OpenBot release did not change. *Verify published ${{ matrix.target }}*: Check out repository; Set up Bun; Restore Whisper model cache; Install dependencies; Download and pin release manifest; Install published runtime; Verify published runtime; Run published macOS smoke test; Run published Linux smoke test; Package OpenBot from the downloaded runtime. *Open runtime lock PR*: Check out main; Set up Bun; Install dependencies; Pin immutable artifacts.
- `status-page.yml`, "Status page": *Check and publish*: Check out repository; Set up Bun; Read the check history; Check the services; Save the check history; Decide to publish; Restore the page build; Build the page; Add the status files; Upload the page; Upload the status file for the webhooks. *Deploy*: Deploy the page. *Send webhooks*: Check out repository; Set up Bun; Download the status file; Read the webhook state; Send the webhooks; Save the webhook state. *Report failed checks*: Open or close the alert issue. *Start the next check run*: Wait, then start the next run.
- `windows-installer-e2e.yml`, "Windows installer E2E": *Windows home install update*: Check out repository; Set up Bun; Download released installers; Build the installer of this pull request; Update the installers; Upload report.

## Other removed files

All are in commit `f66cbe17`.

| File | What it was | Bring back? |
| --- | --- | --- |
| `.github/ISSUE_TEMPLATE/mobile_bug_report.yml` | The mobile app's bug form | After the desktop app is finished. |
| `.github/ISSUE_TEMPLATE/status-incident.yml` | The form that opened an incident on the status page | No: E6 has no status page. |
| `.github/CODEOWNERS` | OpenBot's owners | With E6's own owners, if needed. |
| `.github/dependabot.yml` | OpenBot's dependency update schedule | After T13b, with E6's schedule. |
| `.github/norbiai-review-prompt.md` | The review bot's instructions | No. |
| `.github/release-announcement.json` | The Discord text of an OpenBot release | With E6's release pipeline, if it announces releases. |
| `.github/review/contracts-and-migrations.md` | Review guidance for the bot. It described the account service's database deploy and cited a support window in the root `AGENTS.md` | No. |
| `.github/review/tests.md` | Review guidance for the bot. It listed fewer permitted test kinds than E6's policy, and asked for a "Failure modes" section that `AGENTS.md` does not ask for | No. |
| `.github/review/ui-consistency.md` | Review guidance for the bot. It named a colour token file and a component folder that are not the current ones | No. |

## Known gaps

- **`check:migrations` protects what its baseline lists** (`scripts/frozen-migrations-baseline.json`, ENG-380). It reads no tag and uses no network. A migration added after the last refresh is not protected until the next one. A change that edits a protected migration and its line in the baseline together passes, so review a changed or removed line in that file as a change to a released migration.
- **No end-to-end step has its own time limit.** One hang uses up the job's time, and the log does not name it as a time-out.
- **`bun run marketplace:build:plugins -- --check` fails** since T8. No job of `ci.yml` runs it, so T13 did not change it.
- **`verify-linux-package.ts` and `verify-windows-package.ts`** run in no job of `ci.yml`. They have not run on their own systems since T7.
- **Dropped code can break unseen.** Only type checks cover the parked website, API and mobile app.

## Left outside T13

- `scripts/compose-review-prompt.ts`, `scripts/contribution-policy.ts` and `scripts/discord-release-announcement.ts` read files that T13 removed, and so do release steps that use the announcement script, such as `scripts/prepare-release.ts`. No test fails, but they break when run.
- `nix/package.nix` and `scripts/nix-sources.ts` still download from OpenBot's repository. The update rollout scripts, `merge-mac-update-manifests` and `verify-update-artifacts` have no CI user. `scripts/release-upgrade-e2e.ts` downloads old OpenBot releases; no job runs it.
- `docs/development-checks.md`, `docs/architecture/change-rules.md` and `providers.md`, the `release-upgrade-safety` skill, the READMEs of the parked apps, `apps/slack-app/LAUNCH.md` and `plans/012` still describe removed workflows or jobs.

## Before the first push (G1)

- The repository address, https://github.com/Emikael/e6code, is filled in, also in `.github/ISSUE_TEMPLATE/` and `package.json`. Check the issue chooser after the push.
- The labels `bug`, `enhancement` and `no-changelog` must exist in the repository.
- The removed workflows stay in the git history that the push publishes, with the names of their secrets. The branch's files no longer hold them.
- Refresh the migration baseline from the commit that you push: `bun run check:migrations --write-baseline`, and commit the file if it changed. Do it again at each release (E10).
- Run the list below on a Mac.

## G1 Mac run

One row for each `run` step of each job, in the order of `ci.yml`. Run them from the repository root, one at a time. Checkout, setup and report upload steps are not listed. Check first that `bun --version` prints 1.4.2, the version that `packageManager` in `package.json` pins; if it does not, put a folder that holds that version first on `PATH` in this shell only, and do not change the installed Bun (an older Bun, such as 1.3.11, makes every script with a made-up home refuse to start). Then run `bun install --frozen-lockfile`. Set these first:

```sh
export CI=true GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=init.defaultBranch GIT_CONFIG_VALUE_0=main
```

GitHub sets `CI=true` itself; `ci.yml` sets the rest. On a Mac, also set this privacy line:

```sh
export DO_NOT_TRACK=1 BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
```

`DO_NOT_TRACK=1` stops Bun's crash reporter from uploading to `bun.report`, which it does by default on macOS (from Bun's documentation); the second variable keeps Bun's transpiler cache out of your real home. Neither is set in CI, and neither changes what a check tests.

Before you run the rows, read [how to stop one](#stop-a-row-with-its-whole-process-group).

On a Mac, leave out `xvfb-run -a`: it is a Linux virtual display. The note says when that changes the command.

| Job | Step | Command on the Mac | Note |
| --- | --- | --- | --- |
| `detect` | Select lanes | not run | CI logic that picks jobs. On the Mac, run every row. |
| `check` | Check unused files and dependencies | `bun run knip:check` |  |
| `check` | Check image asset directories | `bun run check:assets` |  |
| `check` | Check Markdown links and anchors | `bun run check:doc-links` |  |
| `check` | Check desktop application | `bun run check:desktop:static` |  |
| `check` | Check frozen migrations | `bun run check:migrations` |  |
| `check` | Check that scripts keep their starting home folder | `bun run check:fake-home` |  |
| `check` | Check translation catalogs | `bun run i18n:check` |  |
| `check` | Check ratcheted TypeScript options | `bun run types:ratchet` |  |
| `check` | Check agent context budget | `bun run check:agent-context` | Expected to fail on macOS, for `instructions.claude` and `instructions.codex` only. Their budgets are Linux's, and on macOS each text is 333 bytes longer: the command that detaches a long job and the Computer Use rule differ (ENG-374). With the platform reported as Linux it passed (ENG-388; not run on real Linux). Any other line is a real failure. Confirm on T13b. |
| `check` | Check translated What's new notes | `bun scripts/whats-new-translations.ts` |  |
| `check` | Check minimum app versions | `bun run check:app-minimum-version` |  |
| `browser` | Install a virtual display | not run | Linux only. |
| `browser` | Run the browser smoke test | `bun run test:browser` | Expected to fail on macOS: the check needs a focused, visible window. Seen: "Timed out waiting for the focused local tab to open", and once "Current display surface not available for capture". Likely, not proven; only run in a sandbox. Confirm on T13b. Without `xvfb-run`. |
| `browser` | Run the agent browser session E2E | `bun run test:browser-agent-session` | Without `xvfb-run`. |
| `browser` | Run the browser steps E2E | `bun run test:browser-steps` | Without `xvfb-run`. |
| `browser` | Run the browser dialogs E2E | `bun run test:browser-dialogs` | Without `xvfb-run`. |
| `browser` | Run the browser idle freeze E2E | `bun run test:browser-idle-freeze` | Without `xvfb-run`. |
| `browser` | Run the browser fingerprint E2E | `bun run test:browser-fingerprint` | Without `xvfb-run`. |
| `browser` | Run the browser ambiguous targets E2E | `bun run test:browser-ambiguous-targets` | Without `xvfb-run`. |
| `tests-desktop` | Run desktop tests | `bun run test:desktop -- --shard=1/2` |  |
| `tests-desktop` | Run desktop tests | `bun run test:desktop -- --shard=2/2` |  |
| `signal-e2e` | Run the Signal E2E test | `bun run test:signal` |  |
| `automation-cli-e2e` | Run the Local scripts CLI E2E test | `bun run test:automation-cli` |  |
| `team-api-routes-e2e` | Run the Team API routes E2E test | `bun run test:team-api-routes` |  |
| `team-api-routes-e2e` | Run the CRM Team API E2E test | `bun run test:crm-team-api` |  |
| `team-api-routes-e2e` | Run the release version comparator E2E test | `bun scripts/release-version-comparator-e2e.ts` |  |
| `reverse-actions-e2e` | Run the Team API legacy clients E2E test | `bun run test:team-legacy-clients` |  |
| `reverse-actions-e2e` | Run the Team API protocol 10 E2E test | `bun run test:team-protocol-v10` |  |
| `reverse-actions-e2e` | Run the Team WebRTC wire parity E2E test | `bun run test:team-webrtc-wire-parity` |  |
| `reverse-actions-e2e` | Run the remote viewer proxy E2E test | `bun run test:remote-viewer-proxy` |  |
| `reverse-actions-e2e` | Run the server safe mode E2E test | `bun run test:server-safe-mode` |  |
| `reverse-actions-e2e` | Run the Team session revoke and reconnect E2E test | `bun run test:team-session-revoke` |  |
| `reverse-actions-e2e` | Run the sign-in relay paste E2E test | `bun run test:sign-in-relay-paste` |  |
| `reverse-actions-e2e` | Run the sign-in relay replay E2E test | `bun run test:sign-in-relay-replay` |  |
| `reverse-actions-e2e` | Run the MCP member access E2E test | `bun run test:mcp-member-access` | Expected to fail on macOS (it passed with the platform reported as Linux, not on real Linux). Confirm on T13b. |
| `reverse-actions-e2e` | Run the server mute and unmute E2E test | `bun run test:server-mute` |  |
| `reverse-actions-e2e` | Run the desktop and phone notification E2E test | `bun run test:desktop-notifications` |  |
| `reverse-actions-e2e` | Run the phone notification away and Live Activity E2E test | `bun run test:push-notification-away` |  |
| `reverse-actions-e2e` | Run the computer activity phone notification E2E test | `bun run test:computer-activity` |  |
| `reverse-actions-e2e` | Run the notification summary E2E test | `bun run test:notification-summary` |  |
| `reverse-actions-e2e` | Run the side thread notification and Live Activity link E2E test | `bun run test:thread-notifications` |  |
| `reverse-actions-e2e` | Run the routine pause and resume E2E test | `bun run test:routine-pause-resume` |  |
| `reverse-actions-e2e` | Run the routine time zone move E2E test | `bun run test:routine-timezone-move` |  |
| `reverse-actions-e2e` | Run the routine overnight window E2E test | `bun run test:routine-overnight-window` |  |
| `reverse-actions-e2e` | Run the agent open-wait tools E2E test | `bun run test:agent-waits-tools` |  |
| `reverse-actions-e2e` | Run the side-thread open-wait E2E test | `bun run test:agent-waits-side-thread` |  |
| `reverse-actions-e2e` | Run the browser takeover deadline E2E test | `bun run test:browser-takeover-deadline` |  |
| `reverse-actions-e2e` | Run the agent hide and restore E2E test | `bun run test:agent-hide-restore` |  |
| `reverse-actions-e2e` | Run the agent create retry E2E test | `bun run test:agent-create-retry` |  |
| `reverse-actions-e2e` | Run the update host takeover E2E test | `bun run test:update-host-takeover` |  |
| `reverse-actions-e2e` | Run the hosted update idle wait E2E test | `bun run test:hosted-update-idle-wait` |  |
| `reverse-actions-e2e` | Run the hosted watchdog E2E test | `bun run test:hosted-watchdog` |  |
| `reverse-actions-e2e` | Run the messaging pause and resume E2E test | `bun run test:messaging-pause-resume` |  |
| `reverse-actions-e2e` | Run the Discord role list and reply context E2E test | `bun run test:messaging-discord-access` |  |
| `reverse-actions-e2e` | Run the Discord embeds E2E test | `bun run test:messaging-discord-embeds` |  |
| `reverse-actions-e2e` | Run the place history E2E test | `bun run test:messaging-place-history` |  |
| `reverse-actions-e2e` | Run the Telegram answer mentions E2E test | `bun run test:messaging-telegram-mentions` |  |
| `reverse-actions-e2e` | Run the Slack ping reply E2E test | `bun run test:messaging-slack-ping-reply` |  |
| `reverse-actions-e2e` | Run the turn input E2E test | `bun run test:turn-input` |  |
| `reverse-actions-e2e` | Run the zero-filled settings file E2E test | `bun run test:zero-filled-settings` |  |
| `reverse-actions-e2e` | Run the server key rotation E2E test | `bun run test:host-key-rotation` |  |
| `reverse-actions-e2e` | Run the provider update during a turn E2E test | `bun run test:provider-update-busy` |  |
| `reverse-actions-e2e` | Run the automatic provider update E2E test | `bun run test:provider-update-automatic` |  |
| `reverse-actions-e2e` | Run the provider CLI removal E2E test | `bun run test:provider-runtime-remove` |  |
| `reverse-actions-e2e` | Run the provider session after a process exit E2E test | `bun run test:provider-exit-session` |  |
| `reverse-actions-e2e` | Run the ACP subagent card E2E test | `bun run test:acp-subagents` |  |
| `reverse-actions-e2e` | Run the Codex subagent steps E2E test | `bun run test:codex-subagent-steps` |  |
| `reverse-actions-e2e` | Run the subagent status and failure alert E2E test | `bun run test:subagent-status` |  |
| `reverse-actions-e2e` | Run the hung Codex app-server E2E test | `bun run test:codex-hung-app-server` |  |
| `reverse-actions-e2e` | Run the Codex mid-turn compaction E2E test | `bun run test:codex-midturn-compaction` |  |
| `reverse-actions-e2e` | Run the Codex missing rollout backfill E2E test | `bun run test:codex-missing-rollout` |  |
| `reverse-actions-e2e` | Run the Codex idle thread release E2E test | `bun run test:codex-idle-thread-release` |  |
| `reverse-actions-e2e` | Run the Codex usage metering E2E test | `bun run test:codex-usage-metering` |  |
| `reverse-actions-e2e` | Run the Codex usage reset E2E test | `bun run test:codex-usage-reset` |  |
| `reverse-actions-e2e` | Run the Codex model capacity retry E2E test | `bun run test:codex-capacity-retry` |  |
| `reverse-actions-e2e` | Run the Codex warning banner E2E test | `bun run test:codex-warning-banner` |  |
| `reverse-actions-e2e` | Run the usage read pacing E2E test | `bun run test:usage-read-pacing` |  |
| `reverse-actions-e2e` | Run the routine session E2E test | `bun run test:routine-fresh-session` |  |
| `reverse-actions-e2e` | Run the routine failure report E2E test | `bun run test:routine-report-failure` |  |
| `reverse-actions-e2e` | Run the routine skipped runs report E2E test | `bun run test:routine-skipped-runs-report` |  |
| `reverse-actions-e2e` | Run the agent webhook routine E2E test | `bun run test:agent-webhook-routine` |  |
| `reverse-actions-e2e` | Run the agent channel management E2E test | `bun run test:agent-channel-manage` |  |
| `reverse-actions-e2e` | Run the agent channel creation E2E test | `bun run test:agent-channel-create` |  |
| `reverse-actions-e2e` | Run the Library folders agent tool E2E test | `bun run test:library-folders` |  |
| `reverse-actions-e2e` | Run the workflow folders E2E test | `bun run test:workflow-folders` |  |
| `reverse-actions-e2e` | Run the agent workflow gate E2E test | `bun run test:agent-workflow-gate` |  |
| `reverse-actions-e2e` | Run the pinned message agent tool E2E test | `bun run test:pinned-message-agent-tool` |  |
| `reverse-actions-e2e` | Run the agent profile accounts E2E test | `bun run test:agent-profile-accounts` |  |
| `reverse-actions-e2e` | Run the browser profile agents E2E test | `bun run test:browser-profile-agents` |  |
| `reverse-actions-e2e` | Run the agent browser profile tool E2E test | `bun run test:agent-browser-profile-tool` |  |
| `reverse-actions-e2e` | Run the agent delete tool E2E test | `bun run test:agent-delete-tool` |  |
| `reverse-actions-e2e` | Run the agent commit co-author tool E2E test | `bun run test:agent-commit-co-author-tool` |  |
| `reverse-actions-e2e` | Run the Claude usage after a resume E2E test | `bun run test:claude-usage-resume` |  |
| `reverse-actions-e2e` | Run the Claude background hold at low memory E2E test | `bun run test:claude-background-hold` |  |
| `reverse-actions-e2e` | Run the Claude turn context after a runtime refresh E2E test | `bun run test:claude-turn-context` |  |
| `reverse-actions-e2e` | Run the Claude late steer E2E test | `bun run test:claude-late-steer` |  |
| `reverse-actions-e2e` | Run the Claude steer during a tool call E2E test | `bun run test:claude-steer-now` |  |
| `reverse-actions-e2e` | Run the Claude message during a question E2E test | `bun run test:question-steer-order` |  |
| `reverse-actions-e2e` | Run the provider session reuse E2E test | `bun run test:provider-session-reuse` |  |
| `reverse-actions-e2e` | Run the backup model failover E2E test | `bun run test:backup-model-failover` |  |
| `reverse-actions-e2e` | Run the Codex empty lead turn E2E test | `bun run test:codex-empty-lead-turn` |  |
| `reverse-actions-e2e` | Run the ZIP attachment E2E test | `bun run test:zip-attachments` |  |
| `reverse-actions-e2e` | Run the MP4 attachment E2E test | `bun run test:mp4-attachments` |  |
| `reverse-actions-e2e` | Run the SVG attachment E2E test | `bun run test:svg-attachments` |  |
| `reverse-actions-e2e` | Run the any file attachment E2E test | `bun run test:any-file-attachments` |  |
| `reverse-actions-e2e` | Run the channel notifications and channel settings E2E test | `bun run test:channel-notifications` |  |
| `reverse-actions-e2e` | Run the agent MCP server tools E2E test | `bun run test:agent-mcp-tools` |  |
| `reverse-actions-e2e` | Run the MCP sign-in client refusal E2E test | `bun run test:mcp-sign-in-client-refused` |  |
| `reverse-actions-e2e` | Run the unreadable MCP server row E2E test | `bun run test:mcp-server-unreadable-row` |  |
| `reverse-actions-e2e` | Run the agent bulk settings E2E test | `bun run test:agent-update-agents` |  |
| `reverse-actions-e2e` | Run the Gemini usage E2E test | `bun run test:antigravity-usage` |  |
| `reverse-actions-e2e` | Run the Gemini accounts E2E test | `bun run test:antigravity-accounts` |  |
| `reverse-actions-e2e` | Run the Gemini usage metering E2E test | `bun run test:antigravity-usage-metering` |  |
| `reverse-actions-e2e` | Run the Gemini quota failover E2E test | `bun run test:antigravity-quota-failover` |  |
| `reverse-actions-e2e` | Run the Gemini failing session E2E test | `bun run test:antigravity-failing-session` |  |
| `reverse-actions-e2e` | Run the Gemini account verification link E2E test | `bun run test:antigravity-verification-link` |  |
| `reverse-actions-e2e` | Run the Gemini Windows zip E2E test | `bun run test:antigravity-windows-zip` |  |
| `reverse-actions-e2e` | Run the workflow model steps E2E test | `bun run test:workflow-model-steps` |  |
| `reverse-actions-e2e` | Run the workflow channel output E2E test | `bun run test:workflow-channel-output` |  |
| `reverse-actions-e2e` | Run the workflow agent tools E2E test | `bun run test:workflow-agent-tools` |  |
| `reverse-actions-e2e` | Run the workflow join E2E test | `bun run test:workflow-join` |  |
| `reverse-actions-e2e` | Run the workflow agent step E2E test | `bun run test:workflow-agent-step` |  |
| `reverse-actions-e2e` | Run the workflow answers E2E test | `bun run test:workflow-answers` |  |
| `reverse-actions-e2e` | Run the workflow output templates E2E test | `bun run test:workflow-output-templates` |  |
| `reverse-actions-e2e` | Run the workflow trigger fields E2E test | `bun run test:workflow-trigger-fields` |  |
| `reverse-actions-e2e` | Run the workflow file codec E2E test | `bun run test:workflow-file-codec` |  |
| `reverse-actions-e2e` | Run the workflow format E2E test | `bun run test:workflow-format` |  |
| `reverse-actions-e2e` | Run the workflow schedule E2E test | `bun run test:workflow-schedule` |  |
| `reverse-actions-e2e` | Run the provider image MIME E2E test | `bun run test:provider-image-mime` |  |
| `reverse-actions-e2e` | Run the workflow step settings E2E test | `bun run test:workflow-step-settings` |  |
| `reverse-actions-e2e` | Run the workflow Team API E2E test | `bun run test:workflow-team-api` |  |
| `reverse-actions-e2e` | Run the instance transfer E2E test | `bun run test:instance-transfer` |  |
| `reverse-actions-e2e` | Run the Discord files to GitHub E2E test | `bun run test:discord-github-files` |  |
| `reverse-actions-e2e` | Run the OpenCode usage metering E2E test | `bun run test:opencode-usage-metering` |  |
| `reverse-actions-e2e` | Run the Claude API key E2E test | `bun run test:claude-api-key` |  |
| `reverse-actions-e2e` | Run the Claude stored sign-in E2E test | `bun run test:claude-stored-sign-in` | Expected to fail on macOS in a sandbox that blocks the Keychain. The app reads the Claude sign-in with `/usr/bin/security`; any error other than "item not found" reads as no stored sign-in (`src/backend/claude-stored-sign-in.ts:163-181`), so the check's own credential file is not read. The result without the sandbox is unknown. Confirm on T13b. |
| `reverse-actions-e2e` | Run the Cursor usage E2E test | `bun run test:cursor-usage` |  |
| `reverse-actions-e2e` | Run the Cursor key accounts E2E test | `bun run test:cursor-key-accounts` |  |
| `reverse-actions-e2e` | Run the OpenCode Go usage E2E test | `bun run test:opencode-go-usage` |  |
| `reverse-actions-e2e` | Run the Pi sign-in outside OpenBot E2E test | `bun run test:pi-sign-in-watch` |  |
| `reverse-actions-e2e` | Run the provider launch order E2E test | `bun run test:provider-launch-order` |  |
| `reverse-actions-e2e` | Run the agent API key E2E test | `bun run test:agent-api-keys` |  |
| `reverse-actions-e2e` | Run the memory review E2E test | `bun run test:memory-review` |  |
| `reverse-actions-e2e` | Run the memory changes wire E2E test | `bun run test:memory-changes-wire` |  |
| `reverse-actions-e2e` | Run the local skill revision E2E test | `bun run test:skill-revision` |  |
| `provider-fakes-e2e` | Run the custom ACP agents E2E test | `bun run test:custom-agents` |  |
| `provider-fakes-e2e` | Run the custom ACP agent login shell PATH E2E test | `bun run test:custom-agents:login-path` |  |
| `provider-fakes-e2e` | Run the Codex login shell PATH E2E test | `bun run test:codex:login-path` |  |
| `provider-fakes-e2e` | Run the Antigravity login shell PATH E2E test | `bun run test:antigravity:login-path` |  |
| `provider-fakes-e2e` | Run the Antigravity MCP load failure E2E test | `bun run test:antigravity-mcp-load-failure` |  |
| `provider-fakes-e2e` | Run the Antigravity expired token E2E test | `bun run test:antigravity-expired-token` |  |
| `provider-fakes-e2e` | Run the Antigravity tool filter E2E test | `bun run test:antigravity-tool-filter` |  |
| `provider-fakes-e2e` | Run the ACP additional directories E2E test | `bun run test:acp-directories` |  |
| `provider-fakes-e2e` | Run the ACP flavors E2E test | `bun run test:acp-flavors` |  |
| `provider-fakes-e2e` | Run the ACP MCP server names E2E test | `bun run test:acp-mcp-names` |  |
| `provider-fakes-e2e` | Run the Copilot MCP relay E2E test | `bun run test:copilot-mcp-relay` |  |
| `provider-fakes-e2e` | Run the ACP turn stall E2E test | `bun run test:acp-turn-stall` |  |
| `provider-fakes-e2e` | Run the agent database host start E2E test | `bun run test:agent-database-host-start` |  |
| `provider-fakes-e2e` | Run the versioned JSON stores E2E test | `bun run test:versioned-json-stores` |  |
| `provider-fakes-e2e` | Run the ACP instructions once E2E test | `bun run test:acp-instructions-once` |  |
| `provider-fakes-e2e` | Run the ACP audio input E2E test | `bun run test:acp-audio-input` |  |
| `provider-fakes-e2e` | Run the Antigravity steer E2E test | `bun run test:antigravity-steer` |  |
| `provider-fakes-e2e` | Run the Devin steer E2E test | `bun run test:devin-steer` |  |
| `provider-fakes-e2e` | Run the Grok steer E2E test | `bun run test:grok-steer` |  |
| `provider-fakes-e2e` | Run the OpenCode steer E2E test | `bun run test:opencode-steer` |  |
| `provider-fakes-e2e` | Run the custom agent steer E2E test | `bun run test:custom-agent-steer` |  |
| `provider-fakes-e2e` | Run the Grok question E2E test | `bun run test:grok-question` |  |
| `provider-fakes-e2e` | Run the Grok partial model list E2E test | `bun run test:grok-partial-model-list` |  |
| `provider-fakes-e2e` | Run the Pi steer E2E test | `bun run test:pi-steer` |  |
| `provider-fakes-e2e` | Run the Pi idle release E2E test | `bun run test:pi-idle-release` |  |
| `provider-fakes-e2e` | Run the Muse instructions once E2E test | `bun run test:muse-instructions-once` |  |
| `provider-fakes-e2e` | Run the provider conformance E2E test | `bun run test:provider-conformance` |  |
| `provider-fakes-e2e` | Run the OpenCode expired key E2E test | `bun run test:opencode-expired-key` |  |
| `provider-fakes-e2e` | Run the OpenCode downgraded session E2E test | `bun run test:opencode-downgraded-session` |  |
| `provider-fakes-e2e` | Run the OpenCode service failure E2E test | `bun run test:opencode-service-failure` |  |
| `provider-fakes-e2e` | Run the OpenCode thought interleave E2E test | `bun run test:opencode-thought-interleave` |  |
| `provider-fakes-e2e` | Run the OpenCode background turn E2E test | `bun run test:opencode-background-turn` |  |
| `provider-fakes-e2e` | Run the Cursor stream closed E2E test | `bun run test:cursor-stream-closed` |  |
| `provider-fakes-e2e` | Run the Cursor model set E2E test | `bun run test:cursor-model-set` |  |
| `provider-fakes-e2e` | Run the Cline free models E2E test | `bun run test:cline-free-models` |  |
| `provider-fakes-e2e` | Run the Cline plan limit failover E2E test | `bun run test:cline-plan-limit-failover` |  |
| `provider-fakes-e2e` | Run the recorded provider transcripts E2E test | `bun run test:provider-transcript-replay` |  |
| `surfaces` | Typecheck mobile | `bun run mobile:typecheck` |  |
| `surfaces` | Typecheck team client | `bun run typecheck:team-client` |  |
| `surfaces` | Typecheck site router | `bun run typecheck:sites` |  |
| `surfaces` | Typecheck mobile update server | `bun run typecheck:updates` |  |
| `surfaces` | Typecheck remote API | `bun run typecheck:remote` |  |
| `surfaces` | Typecheck status page | `bun run typecheck:status` |  |
| `surfaces` | Typecheck website and API | `bun run typecheck:api` |  |
| `surfaces` | Typecheck logging | `bun run typecheck:logging` |  |
| `surfaces` | Typecheck telemetry | `bun run typecheck:telemetry` |  |
| `surfaces` | Typecheck user errors | `bun run typecheck:user-errors` |  |
| `surfaces` | Typecheck i18n | `bun run typecheck:i18n` |  |
| `changelog` | Require release notes | not run | Needs a pull request. The commit hook checks the format of staged notes. |
| `changelog` | Check changelog fragments | the block below the table |  |
| `storybook` | Build Storybook | `OPENBOT_STORYBOOK_CHECK=true bun run build-storybook` |  |
| `all-checks-pass` | Fail on a failed or cancelled job | not run | It only sums the other jobs' results on GitHub. |

**Check changelog fragments** (job `changelog`):

```sh
find changelog.d apps/mobile/changelog.d -name '*.md' \
  ! -path changelog.d/README.md ! -path apps/mobile/changelog.d/README.md -print0 |
  xargs -0 -r bun scripts/check-release-notes.ts --fragments
```

### Stop a row with its whole process group

A script that starts with `import "./fake-home-enter";` runs as two processes (ENG-387). The first one becomes a small supervisor and keeps its process ID. It runs the script in a process group of its own, and passes `SIGINT`, `SIGTERM`, `SIGHUP`, `SIGQUIT` and `SIGALRM` to that group (`SIGQUIT` is forwarded, not tested). A real `QUIT` sent to a helper script can write macOS crash reports. From the first of these signals, the script and the programs in its group have 5 seconds, also for their own clean-up. Then the supervisor sends `KILL` to what is left. A later signal does not restart the 5 seconds. The supervisor then removes the made-up home and ends by the first signal. When a signal of its own ends a script, the supervisor ends by the same signal only for `HUP`, `INT`, `KILL`, `PIPE`, `ALRM` and `TERM`. For any other signal it prints the name that Bun reports and exits 1, because Bun can misname a signal (on macOS it reports a death by `USR2` as `SIGSYS`) and some signals write a crash report. Many rows above run such a script.

A runner that stops a row, or limits its time, should still signal the row's whole process group: a row can hold more processes than these two, such as `bun run` above the script. Start each row in its own group. Send `TERM` to the group (`kill -TERM -<group id>`). Wait longer than 5 seconds. Send `KILL` to the group only if it is still running.

Tested on macOS with a stand-in script that uses the helper (ENG-388, again after the ENG-387 signal fix). "The group" is the group that the caller started:

| Signal | The script | The caller's result | Made-up home |
| --- | --- | --- | --- |
| `TERM` to the group | Ended | Ended by `TERM` | Removed |
| `TERM`, `INT` or `ALRM` to the first process only | Ended | Ended by the same signal | Removed |
| `TERM` to a script that ignores it (a case in `scripts/fake-home-e2e.ts`) | Ended by `KILL` after 5 seconds | Ended by `TERM` | Removed |
| `QUIT` (forwarded, not tested) | Not tested | Not tested | Not tested |
| `KILL` to the group, or to the first process only | Ended | Ended by `KILL` | The `e6-home-*` folder stays in the temporary folder |

`KILL` cannot be passed on, and it does not reach the script's own group. The script checks every 0.2 seconds that its supervisor is still there, and ends its group if not. That check cannot run during a blocking call, and it does not reach a process that the script put in another group. Where core dumps are on, `QUIT`, and any other signal that dumps a core, can take longer than the 5 seconds while the dump is written.

The supervisor needs `process.execve`. At commit `ce3904b3`, `scripts/fake-home-e2e.ts` passed all 39 cases that it had then on Linux: Bun 1.4.2 on arm64, not x64, in a container, on a clean copy after `bun install --frozen-lockfile --ignore-scripts`, as a normal user, with an outer throwaway `HOME` and core dumps off. The app home-folder case and the 5-second cases were among them. `check:fake-home` did not run there, because the image had no `git`. An earlier run with core dumps on found that `QUIT` took too long. The helper changed after `ce3904b3` in how it ends after a script's own signal. Nothing has run on x64 or on GitHub: confirm on T13b. No `ci.yml` step and no G1 row runs `scripts/fake-home-e2e.ts`, so the signal handling is untested on Linux x64. Where `process.execve` is missing, as with an older Bun or on Windows, the script refuses to start.

### Bun's cache goes to the starting home

Bun writes its transpiler cache under the `HOME` that a command starts with. This is also true for a script with a made-up home: Bun compiles the script's imports before any line of it runs. To keep that cache out of your home, the Mac privacy line in [G1 Mac run](#g1-mac-run) sets `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0`. With it, `scripts/signal-security-e2e.ts` passed and wrote no file into its starting home; without it, it wrote 218 cache files there (ENG-387). Other rows were not measured. The variable does not make a run write-free: `bun install --frozen-lockfile` also writes Bun's cache under `HOME`.

### Converted to the fake home, not in CI, not run before G1

No `ci.yml` step runs these 42 files in `scripts/`, so no row above does. The Manager accepted them as unrun for G1: G1 covers the CI checks that E6 keeps, and these are not CI checks (ENG-388). Run a script from this list with an outer throwaway `HOME` before relying on it; the fake-home helper changed how it starts.

#### Needs a real provider program (11)

In its made-up home, a script finds no program that is installed only under your own home folder, unless its folder is on the runner's `PATH`. Your own shell profile is not read there.

| Script in `scripts/` | Program | How to give it |
| --- | --- | --- |
| `codex-mcp-unavailable-e2e.ts` | Codex | `CODEX_CLI`, or `PATH` |
| `grok-mcp-sign-in-e2e.ts`, `grok-tool-trim-e2e.ts` | Grok | `GROK_CLI`, or `PATH` |
| `opencode-custom-model-e2e.ts`, `opencode-mcp-reconnect-e2e.ts`, `opencode-tool-trim-e2e.ts`, `opencode-agent-smoke.ts`, `opencode-prompt-settings-bench.ts` | OpenCode | `OPENCODE_CLI`, or `PATH` |
| `opencode-token-stream-e2e.ts` | OpenCode | The first argument, or `OPENBOT_OPENCODE_PATH`. It does not search `PATH`. |
| `pi-custom-endpoint-cache-retention-e2e.ts` | Pi | `OPENBOT_REAL_PI_PATH`. You must set it: the default path is under the home folder. |
| `record-provider-transcript.ts` | The one that `--provider` names | `PATH`, or `--executable=<path>` |

Set a variable to the program's full path. `OPENBOT_CODEX_PATH`, `OPENBOT_GROK_PATH` or `OPENBOT_OPENCODE_PATH`, when set, replaces the app's own search. A version manager's shim can read its settings from the home folder; if a shim fails, give the path of the program itself.

#### Library (1)

It is not run on its own.

- `opencode-agent-harness.ts`

#### Ran as a sample in ENG-387 (5)

- `claude-session-login-path-e2e.ts`
- `pi-empty-answer-e2e.ts`
- `queue-restore-loop-e2e.ts`
- `routine-restart-retry-e2e.ts`
- `workflow-webhook-e2e.ts`

#### Never run (25)

- `agent-message-access-e2e.ts`
- `antigravity-refused-history-e2e.ts`
- `channel-context-e2e.ts`
- `claude-cache-expiry-compaction-e2e.ts`
- `claude-empty-turn-e2e.ts`
- `claude-foreign-session-e2e.ts`
- `claude-process-crash-e2e.ts`
- `claude-stale-turn-stop-e2e.ts`
- `codex-compaction-queue-e2e.ts`
- `codex-sign-in-watch-e2e.ts`
- `codex-state-busy-e2e.ts`
- `codex-transport-fallback-e2e.ts`
- `messaging-owner-card-e2e.ts`
- `mistral-stuck-turn-e2e.ts`
- `opencode-server-lost-e2e.ts`
- `pi-compaction-marker-e2e.ts`
- `plan-continuation-e2e.ts`
- `provider-cli-canary.ts`: it needs no installed program, but it needs the network, because it downloads the provider programs
- `provider-loss-scope-e2e.ts`
- `queue-edit-hold-e2e.ts`
- `routine-session-start-retry-e2e.ts`
- `stuck-running-deliveries-e2e.ts`
- `usage-limit-idle-recheck-e2e.ts`
- `webhook-analytics-e2e.ts`
- `welcome-answer-order-e2e.ts`
