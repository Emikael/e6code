## Linked issue

Write `Closes #123`. A new feature, a change to how something works or looks, a new dependency, or a change to migrations, IPC contracts, security boundaries or CI needs an issue that a maintainer agreed to first. See "Before you start" in `CONTRIBUTING.md`.

## What changed for the user

## How you checked it

- [ ] I ran only the checks for what I changed, one at a time. See "Checks" in `CONTRIBUTING.md`.
- [ ] I named the surfaces that this change touches. See "Surfaces to check" in `AGENTS.md`.
- [ ] The release notes are in `changelog.d/<branch name>.md`, or a user sees no change and the pull request has the `no-changelog` label.
- [ ] The change has no credentials, private data, generated output, or real user files.

## Risks

Note changes to permissions, IPC, the file system, stored data, the browser, or network access. A change near a rule that protects users needs a short threat note. Write "None" when there is no risk.

## Screenshots, model and harness

For a change that you can see, add screenshots from before and after, and name the model and the harness. Remove this section when it does not apply.

## Approvability

Remove this section unless the change adds `biome-ignore`, `@ts-expect-error` or `@ts-ignore`, turns a rule off, widens a boundary to `any` or `unknown`, or uses an assertion to pass a checker. Otherwise give the reason for each one.
