# Support

You get help for E6 Code 2 on GitHub, in the issues of this repository.

- **A bug.** Open an issue with the bug form: `https://github.com/Emikael/e6code/issues/new/choose`. Search the existing issues first.
- **An idea or a feature request.** Open an issue with the feature form.
- **A question.** Open an issue and say that it is a question.
- **A security problem.** Do not open an issue. Follow [SECURITY.md](SECURITY.md).

E6 Code 2 is a fork of OpenBot. Report problems with E6 Code 2 here, not to OpenBot.

## Before you report a bug

1. Check that your provider tool works in a terminal, for example `codex --version` or `claude --version`.
2. Check that you are signed in to your provider in that tool, for example with `codex login` or `claude auth login`. Then restart E6 Code 2.
3. If you build from source, run `bun run codex:doctor` for Codex.

## What to put in a bug report

- the E6 Code 2 commit that you use (`git rev-parse --short HEAD`)
- your operating system and its version
- the provider, and the version of its tool
- the exact steps
- what you expected, and what happened

## What not to post

Do not post credentials, private files, conversations, the folders `~/.codex` or `~/.claude`, the data folder of the app, or logs that you did not read first. Share only the part of a log that shows the problem, and remove secrets and personal data from it.
