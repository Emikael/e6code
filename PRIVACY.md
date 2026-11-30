# Privacy

This note is about the E6 Code 2 desktop app. It says what stays on your computer and what leaves it.

## What stays on your computer

- The workspaces of your agents, their shared files and the downloads of the embedded browser are in the folder `~/E6`, in `Agents`, `Shared` and `Downloads`.
- Your agents, conversations, message queues, memories and routines are in the database `openbot.db`, in the data folder of the app. On macOS, this folder is `~/Library/Application Support/E6 Code 2`.
- The logs of the app are in the same data folder. Crash reports of the app stay on your computer: the app does not upload them. By default, the app also stops the Bun runtime that it downloads from sending crash reports, but the settings of a local MCP server can turn sending on again for that server. Provider tools are third-party programs with their own crash reporting.
- The embedded browser keeps its cookies and site data in its own storage on your computer.
- E6 Code 2 does not read or change the folders of an installed OpenBot app.

## No account and no E6 service

- There is no E6 Code 2 account. The app has no E6 service to connect to, and its connections to OpenBot's services are off.
- Product analytics and error reports are off. The app has no address to send them to.
- App updates are off. The app does not check for, download or install new versions of E6 Code 2.

## Your AI provider

- An agent works through the provider tool that you choose, for example Codex, Claude or Grok. The tool runs on your computer. It sends your messages, your attachments, and what the agent reads or runs, to its provider.
- The terms and the privacy policy of that provider apply to this data. E6 Code 2 does not control what the provider keeps.
- To show your plan usage, the app asks for your usage and plan for provider tools that are on (all are on by default) and installed, also when no agent uses them. For Cursor, it does this whenever Cursor is on and a Cursor sign-in is on this computer, for example the sign-in of the Cursor editor. For Cursor and OpenCode, the app does this itself, with your own sign-in. For Cursor, it reads your token from the macOS Keychain or from Cursor's sign-in file, and asks `api2.cursor.sh`. For OpenCode, it uses the key that you saved in the app or the key in OpenCode's own files, and asks `opencode.ai`. The app sends the token or key only to that provider.

## Provider tool updates

- When the app starts, and then every hour, it asks the release sources of the 13 provider tools that it can manage for their newest versions. It also asks for tools that you turned off or never used. Each local server that the app starts on this computer does the same.
- The release sources are `registry.npmjs.org`, `api.github.com`, `raw.githubusercontent.com`, `x.ai`, `downloads.cursor.com`, `static.devin.ai`, `api.meta.ai` and `lookaside.facebook.com`.
- These requests send a fixed program name (`e6code2-runtime-installer`) and the names of the files for your operating system and processor type. Node.js, which sends the requests, also adds its default headers. Like every web request, they show your IP address. They send no E6 Code 2 version, install id, cookie, sign-in token, account data or conversation content.
- For a provider tool that is on and that the app downloaded before, the app downloads and installs a newer version by itself, without asking. Every tool is on until you turn it off. Downloads come from `github.com` (and the hosts that GitHub forwards to), `registry.npmjs.org`, `x.ai`, `downloads.cursor.com`, `static.devin.ai` and `lookaside.facebook.com`.
- When you installed a provider tool yourself, the app does not replace it. It shows an "update available" note, and "Update" downloads a separate copy for the app.
- The app also downloads Bun from `registry.npmjs.org`, without asking, to run MCP servers, such as apps from the Marketplace. Each release of E6 Code 2 pins one version of Bun, which the app checks against a known hash. The app does not update Bun between releases; a later release can change the version. The app downloads it at the first start, at a later start while an MCP server is on, or when an MCP server or a test of one needs it. When the app already has it, nothing is downloaded.
- Downloaded tools are kept in the app's own data folder (`~/Library/Application Support/E6 Code 2/provider-runtimes` on macOS), never in an OpenBot folder.
- At start, the app runs each provider tool that is on with `--version`, to find the copies that you installed yourself. What a tool does when it runs is up to that tool.
- To stop automatic downloads for a provider tool, turn the tool off. There is no setting yet that stops the hourly checks.
- Bun can send a short crash report to `bun.report` when it crashes, unless the environment variable `DO_NOT_TRACK` is `1`. The app sets it to `1` when it checks the version of its own Bun. By default, once its Bun is ready, the app also sets it to `1` for each local MCP server that it starts on this computer, and the settings of a server can change it. An MCP server that reads `DO_NOT_TRACK` may also turn off its own usage reporting. Some provider tools may be built with Bun. The app does not set the variable for provider tools, so they may send such reports.

## Other connections

- Pages that you or an agent open in the embedded browser, and MCP servers and apps that you add, connect to their own services.
- When a message shows a link, the app loads the icon of that site from the site. There is no setting to turn this off.
- Pictures in messages, and HTML pages that agents make, can also load content from the web.
- The app icons in the Marketplace are drawn on your computer. Opening the Marketplace does not load icons from the vendors.
- [`docs/e6/upstream-services.md`](docs/e6/upstream-services.md) lists every host that the code names, and the decision for each.

## Questions

Open an issue at `https://github.com/Emikael/e6code/issues`. For a security problem, follow [SECURITY.md](SECURITY.md).
