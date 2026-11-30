# Contributing to E6 Code 2

Thank you for helping. A pull request that is small and shows how you checked it is the easiest to review.

There is no contributor licence agreement. Every commit needs a sign-off line. See [Licence of contributions](#licence-of-contributions).

## Before you start

- For a bug fix, a translation or a documentation change, you can open a pull request at once.
- For a new feature, a change to how a feature works or looks, a new dependency, or a change to migrations, IPC contracts, security boundaries or CI, open an issue first. Wait for a maintainer to agree before you write code.
- Search the existing issues first.
- Report a security problem as [SECURITY.md](SECURITY.md) says, never in a public issue.
- Read [AGENTS.md](AGENTS.md). It has the rules for code in this repository, for people and for AI coding agents.

## Set up

Follow [Build and run from source](README.md#build-and-run-from-source):

```bash
git clone https://github.com/Emikael/e6code.git e6code2
cd e6code2
bun install --frozen-lockfile
bun run dev
```

Use Bun 1.4.2 and Node.js 24. Biome is the only lint and format tool. Do not add another linter, Prettier, a second state library or a UI kit without an agreed issue.

## Branches

- Create your branch from `<default branch>`.
- Give the branch a short name that says what it changes, in lower case with `-` between words. For example: `fix-composer-paste`.
- Keep one change in one branch.

## Commits

- **Sign every commit.** Use an SSH or a GPG key, so that GitHub shows the commit as "Verified". To sign with SSH:

  ```bash
  git config gpg.format ssh
  git config user.signingkey ~/.ssh/id_ed25519.pub
  git config commit.gpgsign true
  ```

  Add the same key to your GitHub account as a signing key.
- **Sign off every commit** with `git commit -s`. The sign-off is not the signature: a commit needs both. See [Licence of contributions](#licence-of-contributions).
- Write commit messages in plain, simple English. [AGENTS.md](AGENTS.md#communication) asks for ASD-STE100 Simplified Technical English.
- Start the subject with the type of change, as the history does: `feat`, `fix`, `docs`, `test`, `style` or `chore`. For example: `fix(composer): keep the draft when a paste fails`.
- Do not bypass the pre-commit hook with `--no-verify`.
- Do not commit generated output (`out`, `dist`, coverage), browser profiles, Electron user data, `.env` files, credentials, real conversations or user files.

## Checks

Run only the checks for what you changed, one at a time. The full checks are slow and heavy, and they are for CI.

| What you changed | Command |
| --- | --- |
| Any code | `bun run test:changed` runs the tests that import a file that you changed. |
| A named source file | `bun run test:related -- <source file>` |
| One test file | `bun run test:desktop -- <test file>` |
| `src/main`, `src/backend`, `src/preload` or `scripts` | `bun run typecheck:node` |
| `src/renderer` or `packages/ui` | `bun run typecheck:renderer` |
| One package | the `typecheck` script of that package |
| Any file | `biome check --write --max-diagnostics=none <paths>` (use `bunx biome` if `biome` is not on your path) |
| Interface text or a translation | `bun run i18n:check` |
| A product name in text or code | `bun run check:brand` |
| An image, icon or logo | `bun run check:assets` |

Do not run `bun run format`: it rewrites the whole repository. Instead of `bun run typecheck`, which checks all projects at the same time, check only the project that you changed. `bun run check` runs all the checks of the repository.

The pre-commit hook runs `check:staged`, `check:ui` and a type check of the projects that your staged files belong to. `bun install` installs the hook.

How to write tests is in [AGENTS.md, Tests](AGENTS.md#tests).

## Pull requests

1. Make sure that the change can be sent: see [Before you start](#before-you-start).
2. Write release notes in a new file `changelog.d/<branch name>.md`, not in `CHANGELOG.md`. See [`changelog.d/README.md`](changelog.d/README.md). A pull request with no change that a user can see gets the `no-changelog` label.
3. Fill in the pull request template. Say what changed for the user, how you checked it, and the risks. Link the issue that the pull request closes.
4. For a change that you can see, add screenshots from before and after to the pull request. Do not commit them.

## Rules that protect users

Do not weaken these. A change near one of them needs a short threat note in the pull request.

- **User data.** Migrations cannot be undone. Keep all user data, and support every released database schema.
- **The trust boundary.** Keep Electron sandboxing, context isolation, the navigation policy, IPC sender validation and their tests. Keep the page preload of the browser tabs without IPC.
- **Files.** Keep the checks on attachment paths, types, sizes and quotas.
- **Secrets.** Remove secrets from every log, export and send path, also from diagnostics.
- **No OpenBot services.** The app must not send a request to an OpenBot service, or read the folders of an installed OpenBot app.
- **The E6 checks.** The checks for the name, the brand assets, the links, the hidden features and the paid terms use exact lists. Change a list only when its subject really changes, and say why in the pull request. Never loosen a check to make it pass.

## Interface text and translations

Text that a user reads comes from the catalog keys in `packages/i18n`. Do not write text directly in code. English is the source text. Use the terms of the glossary in [`docs/e6/brand-name.md`](docs/e6/brand-name.md#glossary-from-the-designers-copy-review-binding-for-10d-and-10e), for example "E6 Code" in sentences. To add a key, a translation or a language, follow [docs/i18n.md](docs/i18n.md).

## Dependencies

- Use the platform and the existing dependencies first. A new dependency must remove more work than it adds. Give the reason in the pull request.
- A new dependency must have a licence that is compatible with the PolyForm Noncommercial License 1.0.0.
- Bun does not install a version that is less than 3 days old (`minimumReleaseAge` in `bunfig.toml`).
- Only the packages in `trustedDependencies` in `package.json` can run install scripts. To add one, give the reason in the pull request.

## Licence of contributions

E6 Code 2 is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). Contributions are accepted under the project's license (inbound = outbound). When you send a pull request, you agree that your contribution is licensed under the same terms as the files that it changes.

Every commit needs a sign-off line. By adding a Signed-off-by line, you certify that you wrote the change or have the right to submit it, and you agree that it is published under this project's license (PolyForm Noncommercial 1.0.0). `git commit -s` adds the line to the commit message, with your Git name and email address:

```text
Signed-off-by: Your Name <you@example.com>
```

Send only your own work. If a part is not yours, name its source and its licence. Do not send copied UI assets, closed-source code, private plugin binaries, or material with an unclear licence.

## Conduct

Everyone who takes part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
