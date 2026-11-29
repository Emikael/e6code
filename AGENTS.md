# Repository guidance

E6 Code 2 is a fork of OpenBot. Its notes are in [`docs/e6/`](docs/e6/). Some internal names keep the
word "openbot", such as `openbot.db` and the `@openbot/*` packages.

## Communication

Use ASD-STE100 Simplified Technical English for all text you write: questions, updates,
explanations, final answers, commit messages, PR descriptions, and review comments. Be as concise as
possible. Keep quotations, code, commands, paths, identifiers, and required technical terms unchanged.

When a step doesn't need the developer's input, keep going. Put status notes in the same message as
your next action. Stop and ask only when you can't continue without the developer, or before
anything destructive: deleting data, force-pushing, or changing anything outside this repository.

For work with more than a few steps, keep a checklist in `TASKS.md` at the worktree root (git
ignores it). Tick each item when it is done, and add new items that you find. The file stays
available after the context is summarized.

For an audit or migration that divides into independent areas, give each area to its own subagent.
Check the evidence in each subagent's report before you accept it. Finish with one table.

Mark each claim that you could not confirm, and say where you looked.

**Non-negotiable** rules protect user data, released contracts, and security. Change them only on
an explicit developer decision. All other rules are defaults: follow the developer's preference
and state which default you set aside. Do not argue by citing this file.

## Non-negotiable

- **Never touch an installed OpenBot (SAFE-1).** A development or release build of E6 Code 2 never
  reads or writes the data of an installed OpenBot: the `~/OpenBot` folders, Electron user data,
  caches, keychain items, the `openbot://` link scheme, and the app identity. This holds from the
  first launch.
- **Migrations are irreversible.** No backup of `openbot.db` is made before an upgrade. Preserve all
  user data and support every shipped source schema. Never assume a backup exists.
- **Keep the renderer-to-main trust boundary:** Electron sandboxing, context isolation, navigation
  policy, IPC sender validation, and their tests. A new coding agent has full access by default.
- **Redact secrets** on every log, export, and send path, including diagnostics and analytics.
  Exception: an agent's chat-app post (`redactPostText`) masks known key formats and a saved secret
  only as a whole token, not inside a word, an email address or a domain, and not labeled passwords
  that are not saved. Decided by the developer on 2026-11-22.
- **Keep PolyForm Noncommercial 1.0.0.** Do not add incompatible dependencies or relicense files.
  Keep `LICENSE` and `NOTICE`, and keep third-party notices complete. Code ported from E6 Code 1
  keeps its MIT notices (T3 Tools Inc. and Emikael Silveira), see `LICENSES/E6CODE-1-MIT.txt`.

Read [CONTRIBUTING.md](CONTRIBUTING.md#rules-that-protect-users) when a change touches the trust
boundary or a security test, and [architecture change rules](docs/architecture/change-rules.md#change-rules) when
adding a module or moving ownership between workspaces.

## Product constraints

- Workspaces, conversations, attachments, browser data, and team data stay on the computer that
  runs E6 Code 2. Providers, visited pages, and plugins can use the network. Approved exceptions,
  which the parked clients keep for when they return: a signed-in phone keeps an encrypted,
  read-only copy of the agents, sections, recent chats, channels and drawer values of its servers
  (`apps/mobile/src/features/workspace/model/workspace-cache.ts`). The copy stays on that phone, the
  host stays the source of truth, and sign-out, session expiry and server removal delete it. The
  phone also keeps the newest backdrop page that an agent set for its user with `set_backdrop`
  (`apps/mobile/src/features/settings/model/chat-backdrop.ts`); sign-out, session expiry and server
  removal delete it too. A desktop or browser client also keeps a copy of the agent and channel
  pictures that it loaded from another server (`src/main/remote-picture-cache.ts`,
  `src/renderer/src/features/web-client/web-agent-pictures.ts`), so the saved workspace shows the
  agent pictures while the host is offline. Sign-out, server removal and the end of access delete it.
- This build has no central service (`src/main/central-services-policy.ts`) and no paid feature. The
  app sends no request to a service that OpenBot runs: its website and subdomains, relays, update
  feed and analytics. Read [docs/e6/no-central-api.md](docs/e6/no-central-api.md) and
  [docs/e6/no-paid-features.md](docs/e6/no-paid-features.md) before changing either.
- The user's SQLite database is the source of truth, not a remote cache.
- Agents keep their workspace, thread, and identity across provider switches and restarts.
  Do not reset an agent to simplify state.

## Joined servers

In this build, the only other servers are the child servers that the app starts on this computer.
Joining a server on another computer, and hosted servers, are off and return with the servers phase.
A feature for agents, chats, channels, routines or server settings must work on a joined server as it
does on this computer. Make it local only when it needs this computer itself: its files and folders,
its windows, its OS dialogs or its native notifications.

- Ship the remote path in the same change as the local one: the host route in `src/main/team-api/`,
  a new optional capability in `packages/contracts/src/team-protocol/` (see
  [packages/contracts/AGENTS.md](packages/contracts/AGENTS.md)), the `remote` branch of the IPC
  handler, and the desktop with a joined server. The web client
  (`src/renderer/src/features/web-client/`) and mobile (`apps/mobile`) are parked: keep them working
  with the shared types.
- Do not add a `remote` branch that always throws or returns empty data, or a `kind === "local"`
  gate, for a feature that can work on a server. When a part must stay local, write the reason in
  the PR.
- Gate the client on the host capability. Hide the action while the host does not have it; do not
  show an action that then fails. A host without the capability keeps working without the feature.
- Test the host route through the Team API (as `scripts/team-api-routes-e2e.ts` does), not only the
  local IPC path.

## Effect

- Use Effect 4.0.0 for migrated server and desktop domain services, schemas, typed errors,
  asynchronous workflows, and external I/O. Keep the Bun catalog and lockfile aligned.
- Read the installed Effect source and documentation. Do not use v3 compatibility aliases.
- Prefer named `Effect.fn`, `Effect.gen`, `Context.Service`, explicit layers, and `Schema.TaggedError`.
- Derive validated domain types from schemas. Decode untrusted values at their boundary;
  preserve released decoder behavior. Do not validate trusted internal values again.
- Wrap expected I/O failures with `Effect.tryPromise` or `Effect.try` at the adapter.
  Keep causes private and safe. Preserve public error codes and localized messages.
- Run Effects at framework boundaries. Keep routing, request schemas, rendering, and callbacks native.
  Expose one Effect-returning operation per async service method. Do not add paired Promise methods
  or run an Effect only to wrap its Promise in another Effect. Adapt browser and mobile native
  callbacks at their call sites; preserve released wire and event contracts.
- Reuse process-owned managed runtimes and await disposal in existing shutdown paths. Preserve
  desktop teardown ordinals. Worker bindings and background I/O belong to their invocation;
  retain `waitUntil` and streaming lifetimes rather than adding a process shutdown hook.
- Tie owned resources to finalizers. Preserve existing deadlines and retries, and forward cancellation
  where the API supports it. Do not add generic retry, fallback, or service-wrapper policies.
- Keep business authorization and validation in domain operations, and centralize public error mapping.
- The database host may import `effect` in addition to `node:*`. It remains a separate killable process
  and must not import Electron or the application database. Effect cannot interrupt blocked SQLite.
- Test through injected boundaries and include affected tests in CI selections. Mobile and browser
  application workflow migration is outside this change; shared package consumers still need checks.

## Shared UI

`packages/ui` (`@openbot/ui`) owns shared SolidJS controls and feature components used by
desktop, public web, and Storybook. Reuse these components before adding UI. Import primitives
from `@openbot/ui` and feature components from explicit subpaths such as
`@openbot/ui/features/sidebar/Sidebar`. Do not copy them back into an app.

Keep shared components independent of application contexts, desktop storage, host connections,
and `window.openbot`. Pass data and actions through typed props. Platform adapters and the main
conversation controller stay in the renderer. Component extraction must preserve the existing
UI, styles, and behavior unless the user requests a design change. Native mobile shares brand
tokens and contracts; it does not render SolidJS DOM components.

Read [packages/ui/AGENTS.md](packages/ui/AGENTS.md) before changing shared UI.

## Phone screens

Phones use the native app (`apps/mobile`). The desktop renderer, the web client and `packages/ui`
are designed for a computer screen only.

- Do not design, style, write stories or take screenshots for these surfaces at a phone width, and
  do not list phone gaps in reports. A narrow desktop window and the compact sidebar stay in scope.
  The narrowest window is the `minWidth` in `src/main/main-window.ts`: 960 px for the main window
  and 380 px for a separate chat window. Design the web client for 960 px and wider too.
  On a tiling Linux desktop (`src/main/linux-tiling-desktop.ts`) the compositor sets the size and
  the windows have no minimum. Below 721 px the main window zooms out, so its layout stays at
  least 721 CSS px wide and keeps the desktop layout.
- On a phone (narrow screen and touch pointer), the web client opens on `WebPhoneAppScreen`, which
  links to the App Store and Google Play. "Continue in browser" keeps the old phone layout
  (`WebMobileNavigation` and the `max-width: 720px` rules in `web-client.css`). Keep it working;
  do not add to it.
- A phone feature belongs in `apps/mobile`, which is parked.
- The parked public site (`apps/auth-api` pages other than `/app`) stays responsive: phone visitors
  read it.

## Comments

Never add comments to code or configuration files. This includes line, block, doc (JSDoc and
TSDoc), JSX, HTML, CSS, SQL, YAML and shell comments. Do not keep a comment in a line that you
change. Show intent with names, types and small functions. Put the reason for a change in the
commit message, the PR description or `docs/`.

Only these remain, because a tool reads them: license headers, shebangs, `/// <reference>`,
`@vitest-environment`, `@ts-expect-error`, `biome-ignore`, `#__PURE__`, `# shellcheck`,
`# syntax=`, JSDoc types in plain `.js` files, file headers that a generator writes, the
`// scope:` line of each GritQL rule, the `// flag` markers of lint fixtures, the help text of
`scripts/install-server.sh`, and the `# openbot-boat-pre-stop:` marker. Comments that are data
in a string stay too, such as a sample file or a task for a model.

These files keep their comments: vendored code, fixtures, released schemas, released migrations
(`check:migrations` compares them byte for byte), and the native build inputs of `apps/mobile`
(a change makes a new runtime version, see `apps/mobile/AGENTS.md`).

## Motion

- A scene renders no frame while it is hidden, paused (`AmbientMotion`), idle or under reduced
  motion, where it shows a still. Without WebGL it shows a static image. Outside a scene, a new
  transition or feedback animation lasts at most 300 ms. When it plays a fixed number of times, all
  its runs count together. The durations that the code already declares stay. Loops follow MOTION-7.
  (MOTION-3)
- A loop repeats until its state ends, or for as long as it shows. It has no length limit. Outside a
  scene, a new loop is a status loop or an idle loop. A status loop shows a state that is active now,
  such as loading, work, waiting or a focused input, and stops when that state ends. Under reduced
  motion it shows a still or moves more slowly. If it pauses with `AmbientMotion`, its paused frame
  still shows the state. An idle loop belongs to the logo or an agent avatar. It pauses with
  `AmbientMotion` and off screen, and it shows a still under reduced motion. A setting in Settings,
  Motion stops it. Any other new decorative loop goes in a scene. No loop flashes more than 3 times
  a second. The loops that the code already has stay. (MOTION-7)
- Every 3D scene uses the shared `Scene3D` host in `packages/ui`. The host is not built yet: add it
  before the first scene.

## Interface text

Text that a user reads comes from `@openbot/i18n` catalog keys, on desktop, web and mobile. Do not
write a literal. Errors that the main process, backend or team client send use `sourceText(key)`.
Read [docs/i18n.md](docs/i18n.md) before adding a key or a language.

## Checks

Do not run broad checks locally. They overload the user's computer. This explicit user preference
replaces the previous full lint and typecheck defaults. Leave repository-wide lint, aggregate
`bun run typecheck`, full UI checks, builds, and full test suites to CI. Do not request these checks
as a routine completion or PR step. CI does not run for this fork until it is set up for the E6
repository: state what remains unverified.

1. In a fresh worktree, run `bun install --frozen-lockfile` first.
2. Run only the narrowest relevant test file and lint the changed files. Run checks one at a time, with one test worker where supported.
   Use `bun run test:changed` by default: it runs, on one worker, only the desktop and mobile test
   files that import a file you changed since `origin/e6-next`, or since the local `e6-next` while
   the remote has no `e6-next`. Use `bun run test:related -- <source>`
   for the tests of named source files, and `bun run test:desktop -- <path>` for one test file.
3. To check types, run one project for the code you changed, one at a time:
   `bun run typecheck:node` (`src/main`, `src/backend`, `src/preload`, `scripts`),
   `bun run typecheck:renderer` (`src/renderer`, `packages/ui`), or the `typecheck` script of the
   one package or app you changed. Each takes under 10 seconds. Do not run `bun run typecheck`, the
   mobile typecheck, or parallel checks. Leave broad type validation to CI and state what remains
   unverified.
4. Do not run `bun run format`: it rewrites the whole repository. Use
   `biome check --write --max-diagnostics=none <paths>` for changed files.
5. The pre-commit hook (`.githooks/pre-commit`) runs `check:staged`, `check:ui`, and
   `scripts/staged-typecheck.ts` when the commit stages code. The script runs, one at a time, only
   the `typecheck:*` projects that can see a staged file; a root `package.json`, `tsconfig*.json` or
   `bun.lock` selects all of them. `--dry-run [<path>...]` shows the selection. This is the only
   exception to rule 3. Do not run these checks by hand, and do not bypass the hook with
   `--no-verify`. The hook also runs the schema parity test when a database schema file in
   `src/backend` is staged. It stops the commit if Biome fixes a file that also has unstaged
   changes; stage the fixes you want and commit again.

[Check design notes](docs/development-checks.md#check-coverage) explain CI coverage, command aliases,
and the separate Node and Bun type environments. Read them when changing checks or dependencies.

## Surfaces to check

State which surfaces a change touches. Check all affected consumers and reverse actions.

- Desktop renderer (`src/renderer`), main process and backend, and the packages that they use.
- Joined servers: the desktop with a local child server. See [Joined servers](#joined-servers).
- Parked workspaces, kept in the tree and not deployed: `apps/auth-api`, `apps/mobile`,
  `apps/mobile-updates`, `apps/site-router`, `apps/status` and `remote/`. Check them when you change
  a package that they use.
- IPC contracts (`packages/contracts`) and their preview implementation
  (`src/renderer/src/preview/mock-openbot.ts`).
- Reverse actions: snooze/unsnooze, pause/resume, revoke/reconnect, mute/unmute.
- Migrations, which also build each new database.
- Documentation: `README.md`, `docs/architecture/`, and `PRIVACY.md` when outbound data changes.

## Development data and processes

### Secrets and parked services

- Do not commit `.env` files, keys or credentials. Never print a secret.
- Do not deploy a parked workspace or run its remote commands. Use no OpenBot account, server, key
  or test account.

### Local processes

- `bun run dev:seed --dry-run` is read-only.
- Never kill by process pattern, such as `pkill -f electron` or `pkill -f bun`. `bun run dev:stop`
  stops only this worktree's stack; name another one with `--pid=<supervisor pid>` or `--all`.
  For a process outside the registry, target a PID you started or ask.
- Never drive another worktree's app. Use `bun run dev:automation` for smoke checks instead of
  starting Electron directly; `snapshot` and `screenshot` are read-only, and `click` and `type`
  need `--allow-mutations` and a named instance.
- Do not delete a dead stack record you did not resolve. Stop keeps the record and exits non-zero
  when it cannot confirm a PID's identity; resolve the process, then `bun run dev:forget`. Dead
  records do not reserve ports.
- Reuse a running dev instance. `bun run dev` opens a profile tied to this worktree; `--shared`
  opens the shared `E6 Code 2 Dev` profile. Use the ports the stack reports rather than a fixed port.

See
[docs/architecture/change-rules.md](docs/architecture/change-rules.md#change-rules) for why the registry works this way, when a dev command
does not behave as expected.

## Terms

- **bot** is not for new product code. Released names stay: Team API v1-v3 `bot`/`botId`,
  `bots.json`, `legacy-import:bots:v1`, and `~/OpenBot/Bots` path prefixes.
- **teammate** and **group** are prompt and UI words, never types.

Use [docs/glossary.md](docs/glossary.md) when naming a new type, table, IPC channel or product
string, or when a term in the code disagrees with the UI.

## Task-specific instructions

Read the instruction file for each directory you change. Use the
[workspace map](docs/architecture/structure.md#workspace-map) to find its owner.

| File | Scope |
| --- | --- |
| [src/renderer/AGENTS.md](src/renderer/AGENTS.md) | SolidJS, stores, components, palette |
| [src/main/AGENTS.md](src/main/AGENTS.md) | Renderer-to-main boundary and main-process ownership |
| [src/main/ipc/AGENTS.md](src/main/ipc/AGENTS.md) | Handler binding and endpoint registration |
| [src/backend/AGENTS.md](src/backend/AGENTS.md) | SQLite migrations and database creation |
| [packages/contracts/AGENTS.md](packages/contracts/AGENTS.md) | Frozen Team API protocols and IPC mirrors |
| [apps/auth-api/AGENTS.md](apps/auth-api/AGENTS.md) | Account Worker and D1 deployment races |
| [src/preload/AGENTS.md](src/preload/AGENTS.md) | Preload bridge and payload decoding |
| [packages/ui/AGENTS.md](packages/ui/AGENTS.md) | Shared SolidJS controls and feature components |
| [packages/team-client/AGENTS.md](packages/team-client/AGENTS.md) | Team WebRTC client and framing |
| [apps/mobile/AGENTS.md](apps/mobile/AGENTS.md) | Expo and build/simulator permissions |
| [remote/api/AGENTS.md](remote/api/AGENTS.md) | Signal and TURN credentials |

Write release notes in a new `changelog.d/<branch>.md` file, not in `CHANGELOG.md`, as
[changelog.d/README.md](changelog.d/README.md) says. Notes for the iPhone app go in
`apps/mobile/changelog.d/<branch>.md`. CI fails a PR with no notes unless it
has the `no-changelog` label. A version bump with no notes fails.

Before a version bump or tag, use
[release-upgrade-safety](.agents/skills/release-upgrade-safety/SKILL.md) to audit upgrade and data-loss
risks since the last release.

## Tests

This is the recommended test policy (OPEN-5). It is provisional until the maintainer decides.

- Use E2E tests only. Do not add unit tests. An E2E test is a script under `scripts/` (such as
  `scripts/*-e2e.ts` or `scripts/*-smoke.ts`) that drives the real app, process or service. At the
  end, it writes a verifiable and repeatable artifact, such as a JSON report or a screenshot under
  `.openbot-build/`.
- Start a new E2E script with `import "./fake-home-enter";` as its first line, and take its folders
  from `fakeHome` ([scripts/fake-home.ts](scripts/fake-home.ts)). Leave it out only when the script
  must use the real home. Do not set `HOME` while a script runs: Bun's `homedir()` keeps the home
  that the process started with. Do not build a made-up home and start the script again yourself,
  and do not remove the made-up home; the helper does both. After a script change, run
  `bun run check:fake-home`.
- Vitest files are permitted only for these protected areas:
  - Database migrations: data-preservation fixtures for every affected released schema, plus the
    failure and rollback cases that [src/backend/AGENTS.md](src/backend/AGENTS.md) lists. A
    migration always needs them.
  - The renderer-to-main trust boundary: sender validation, navigation and permission policy, CSP,
    sandboxing, and preload payload decoding.
  - Secret redaction on log, export, and send paths.
  - Lint and UI check rule fixtures (see [Check rules](#check-rules)).
- Git and checkpoint logic ported from E6 Code 1 brings its Vitest tests with it.
- [docs/e6/test-exceptions.md](docs/e6/test-exceptions.md) lists the Vitest files outside these
  areas that E6 added. They are provisional exceptions: do not delete one to meet this policy, and do
  not add one without a developer decision.
- Do not assert what TypeScript, Biome, or `check:ui` already enforce.
- Wait for state, an event, or a promise, not elapsed time.
- Assert behavior and data. Do not assert markup, classes, layout, animation timing, or snapshots.
- Use Storybook for visual details only. Do not add story `play` functions: CI does not run them.
  Do not add `data-testid` hooks; `check:ui` allows none.
- `*.test.ts` uses Node; `*.test.tsx` uses JSX and jsdom; `*.dom.test.ts` uses DOM without a
  component.

### Check rules

- Fix errors. Assess warnings; do not make correct code worse to silence one. Do not add
  `biome-ignore`. Explain retained warnings in the PR.
- GritQL rules must match syntax, not infer domain decisions, and must not duplicate a built-in
  Biome rule. Consider traversal cost before adding a rule.
- Each rule in `tools/biome/anti-slop/rules` needs positive and negative fixtures in `../fixtures`.
  Mark rejected lines with `// flag`; verify with `scripts/anti-slop-rules.test.ts`.
- Each UI check needs both `renderer` and `renderer-clean` fixtures in `tools/ui-foundation/fixtures`.
  Verify with `scripts/ui-foundation-check.test.ts`.

Read [check design notes](docs/development-checks.md#lint-and-ui-rules) when changing these checks.
They describe the enforced syntax, fixture behavior, and reasons for removed rules.

## Pull requests

- Open a PR only when asked.
- Write the PR body from `.github/PULL_REQUEST_TEMPLATE.md`.
- For UI changes, show before and after. State the model and harness in the PR body.
  Do not commit screenshots or other PR review image assets to the repository.
- Do not run wider checks locally before a PR. Report focused checks and leave broad checks to CI.
- A PR needs a named reason and is not auto-approvable if it adds `biome-ignore`, `@ts-expect-error`,
  or `@ts-ignore`; disables rules through `biome.json` overrides or removes a GritQL plugin; widens
  a boundary to `any` or `unknown`; or uses an assertion to bypass a checker. Fix the domain issue,
  or explain why the rule is wrong and let the developer decide.
