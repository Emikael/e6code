# Unreleased notes

Each pull request writes its release notes in its own file here, so two pull requests never change
the same lines of `CHANGELOG.md`. Name the file after the branch, with `-` for `/`:
`changelog.d/fix-web-empty-bubbles.md`.

Put each change that a user can see in one of these groups: `### Added`, `### Changed`,
`### Deprecated`, `### Removed`, `### Fixed` or `### Security`.

- Write one `- ` item for each change, for a user and not for a developer. Say what changed. For a
  fix, say what happened before.
- Write a step that the user must do after the upgrade as a bold sentence that ends with a full stop,
  for example `**Sign in again after you upgrade.**`. Do not use bold for other sentences.
- `scripts/check-release-notes.ts` refuses an unknown group, a group with no items, an item with no
  text or outside a group, and a placeholder such as `TODO`.

A file can have more than one group:

```md
### Fixed

- Show the full server name in the mobile server list. Before, the name stopped after 20
  characters.
```

`bun run release:patch`, `release:minor` and `release:major` move the items of every file into the
new version section of `CHANGELOG.md`, in the order that the pull requests merged, and delete the
files. The pre-commit hook and the Changelog workflow check each file. A pull request with no change
that a user can see gets the `no-changelog` label.

The notes of the iPhone app go in [`apps/mobile/changelog.d/`](../apps/mobile/changelog.d/README.md).
