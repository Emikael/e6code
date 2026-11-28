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

## What's new translations

The desktop app's What's new notes are in
`src/renderer/src/features/updates/whats-new-releases.json`, in English. Each other app language has
`src/renderer/src/features/updates/whats-new/<locale>.json` in the same shape.
`bun scripts/whats-new-translations.ts` checks these files:

- Each file is a JSON list of releases. A release has a `version` (`x.y.z`), a `date`
  (`YYYY-MM-DD`), `notices` and `groups`. A group has a `type` (`added`, `changed` or `fixed`) and
  `items`. No notice or item is empty.
- A release in a translation is also in the English file, appears one time, and has the same date.
- It has the same number of notices, the same group types in the same order, and the same number of
  items in each group.
- A translation can leave out a release. With a version,
  `bun scripts/whats-new-translations.ts <version>` also requires each translation to have that
  release, if the English file has it. `bun run release:preflight` does this check for the version
  in `package.json`.
