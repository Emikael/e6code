# E6 Code 2

E6 Code 2 is a desktop app in which several AI coding agents work side by side on your computer. Each agent has its own workspace folder, its own conversation and its own session with its AI provider. Agents can send messages to each other, share files, work together in channels, run routines and use an embedded browser.

E6 Code 2 is for developers who want to run and supervise more than one coding agent on one computer.

> [!WARNING]
> A new agent has full access by default. It can read and change files, run commands, use the network and control the embedded browser. You can limit an agent to its workspace. Run only agents and tasks that you trust, and keep backups.

## What it does

- **Persistent agents.** An agent keeps its workspace, its conversation and its identity when you restart the app or change its provider.
- **Many providers.** An agent works through a provider tool: Codex, Claude, Grok, OpenCode, Gemini, Cursor, Cline, Kimi, Devin, GitHub Copilot, Mistral and others. You need an account with at least one provider.
- **Work together.** Agents send messages and files to each other. Channels let several agents share one task and one history.
- **Routines and workflows.** Run work on a schedule, or as a chain of steps.
- **Memory and skills.** Agents keep memories and reuse skills.
- **Embedded browser.** Agents can open, read and control web pages. Computer Use is optional.

Your agents and conversations stay on your computer. Your provider gets what the agent sends to it. See [PRIVACY.md](PRIVACY.md).

## E6 Code 2 and OpenBot

E6 Code 2 is a fork of OpenBot, from OpenBot commit `a31e9a368`. It is an independent project. The developers of OpenBot do not support E6 Code 2: report problems with E6 Code 2 in this repository, not to OpenBot.

What is different from OpenBot:

- **No account and no online services.** There is no sign-in. Features that need online services are not in this version: hosted servers, joining a server, invitations, remote access, the phone app, the Agents and Skills tabs of the Marketplace, and routine webhooks.
- **No paid features.** E6 Code 2 sells nothing. It has no plans, billing, credits or referrals of its own. Credits that a provider shows are your account with that provider.
- **No app updates and no analytics.** The app does not update itself. Product analytics and error reports are off.
- **A narrower set of features.** These features are hidden: the CRM, the Slack, Discord, Telegram and WhatsApp bridges, hosted sites, payment cards in the Vault, and the built-in image tool of Codex agents. Stored data of these features stays.
- **A new name and look.** The app is called E6 Code 2, with its own logo and agent avatars.

E6 Code 2 can run beside E6 Code 1 on the same computer. It has its own app name, its own link scheme (`e6code2://`) and its own data folder (`~/E6`).

Some internal names keep the word "openbot", for example the database file `openbot.db` and the `@openbot/*` packages. They are identifiers, not product names.

The notes of the fork are in [`docs/e6/`](docs/e6/). Other pages in `docs/` still describe OpenBot.

## Install

There is no released installer of E6 Code 2 yet. Build it from source.

## Build and run from source

You need:

- [Bun](https://bun.sh/) 1.4.2
- Node.js 24 (the version in `.nvmrc`)
- git
- at least one provider tool, and an account with that provider

E6 Code 2 is checked on macOS so far. The Windows and Linux package scripts come from OpenBot and are not yet checked for E6 Code 2.

```bash
git clone https://github.com/Emikael/e6code.git e6code2
cd e6code2
bun install --frozen-lockfile
bun run dev
```

- `bun install` also installs Electron and the git hooks of the repository.
- `bun run dev` starts the development services and opens the app with a development profile for this folder. A new profile gets sample data.
- `bun run dev:stop` stops the development services of this folder.
- `bun run codex:doctor` checks your Codex setup without a model turn.
- In a new git worktree, run `bun run dev:bootstrap` before `bun run dev`.
- `bun run dev:reset` deletes the development profiles. Quit the app first.

To build an app folder for macOS, run `bun run package`. The result is in `dist/`. It is not signed and not notarized.

To check your changes, see [CONTRIBUTING.md](CONTRIBUTING.md#checks).

## Documentation

- [AGENTS.md](AGENTS.md): the rules for code changes, also for AI coding agents.
- [`docs/e6/upstream-services.md`](docs/e6/upstream-services.md): every outside host that the code names, and what the fork does with it.
- [`docs/e6/no-central-api.md`](docs/e6/no-central-api.md): how the app runs without a central service.
- [`docs/e6/hidden-features.md`](docs/e6/hidden-features.md): which features are hidden, and how.
- [`docs/e6/brand-name.md`](docs/e6/brand-name.md) and [`docs/e6/brand-assets.md`](docs/e6/brand-assets.md): the name and the brand.

## Help, security and conduct

- Help and bug reports: [SUPPORT.md](SUPPORT.md)
- Security problems: [SECURITY.md](SECURITY.md). Do not report them in a public issue.
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- Changes: [CHANGELOG.md](CHANGELOG.md)

## Licence

E6 Code 2 is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). You can use, change and share it for noncommercial purposes only. E6 Code 2 is not sold.

When you give a copy of E6 Code 2, or of a part of it, to another person, include the licence terms (or their address) and the lines that start with `Required Notice:` in [LICENSE](LICENSE).

[NOTICE](NOTICE) holds the attribution for OpenBot and the notices of third-party parts. The parts of E6 Code 2 that come from E6 Code 1 are licensed under the MIT License: see [`LICENSES/E6CODE-1-MIT.txt`](LICENSES/E6CODE-1-MIT.txt).

The names of AI providers and their products are used only to describe compatibility. They belong to their owners.
