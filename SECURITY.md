# Security policy

## Report a vulnerability

Do not open a public issue.

Report the problem privately on GitHub:

1. Open `https://github.com/Emikael/e6code/security/advisories/new`. Or, on the repository page, select **Security**, then **Report a vulnerability**.
2. Describe the problem. Only you and the maintainers can see the report.

Include:

- the version or the commit that you tested
- what an attacker can do, and how
- the steps to reproduce it, or a proof of concept
- whether data was possibly exposed
- a fix, if you know one

Remove credentials, tokens, personal data, conversations and private files that the report does not need.

Give the maintainers a reasonable time to fix the problem before you publish it.

## Supported versions

There is no released version of E6 Code 2 yet. Fixes go to the `<default branch>` branch.

## Security model

E6 Code 2 runs on your computer, and it is not a sandbox. A new agent has full access by default: it can read and change files, run commands, use the network and control the embedded browser. You can limit an agent to its workspace. This behaviour alone is not a vulnerability.

These boundaries must hold. Please report a way around one of them:

- A web page in the embedded browser cannot reach Node.js, the preload bridge, managed attachments or privileged IPC.
- The app accepts IPC calls only from its own windows.
- A managed attachment cannot leave its storage folder.
- Logs, diagnostics and exports do not show secrets.
- The servers that the app starts on your computer listen only on `127.0.0.1`.
- The app sends no request to an OpenBot service, and it does not read the folders of an installed OpenBot app.
- The app refuses a hidden tool, also when an agent calls it by its name.

## Not in scope

- What an AI provider does with the data that an agent sends to it. See [PRIVACY.md](PRIVACY.md).
- Problems in a provider tool, an MCP server or a website. Report them to their vendor.
