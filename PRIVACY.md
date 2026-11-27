<!-- DRAFT for T12 (ENG-346). The maintainer must approve this text before it is committed. Each claim has an HTML comment with its source, as file:line on e6-next at 4987a886. "Maintainer statement" marks a sentence that no code line can prove. Delete these comments only after the approval. -->

# Privacy

This note is about the E6 Code 2 desktop app. It says what stays on your computer and what leaves it.

## What stays on your computer

- The workspaces of your agents, their shared files and the downloads of the embedded browser are in the folder `~/E6`, in `Agents`, `Shared` and `Downloads`. <!-- source: packages/contracts/src/app-folders.ts:1; src/backend/workspace-paths.ts:53-55; src/backend/agent-store.ts:192-195 -->
- Your agents, conversations, message queues, memories and routines are in the database `openbot.db`, in the data folder of the app. On macOS, this folder is `~/Library/Application Support/E6 Code 2`. <!-- source: src/backend/database/database-core.ts:48 (openbot.db in the data folder); src/backend/migrations/0008-baseline.ts:42,51,65,138,197 (tables projection_agents, projection_agent_memories, projection_agent_routines, projection_thread_messages, projection_queue_state); src/main/index.ts:333 (Electron's default data folder, named from package.json:3 productName) -->
- The logs of the app are in the same data folder. Crash reports stay on your computer: the app does not upload them. <!-- source: src/main/index.ts:335 (logs); src/main/index.ts:387 (crashReporter.start({ uploadToServer: false })) -->
- The embedded browser keeps its cookies and site data in its own storage on your computer. <!-- source: src/backend/browser-host.ts:620 (persistent browser session) -->
- E6 Code 2 does not read or change the folders of an installed OpenBot app. <!-- source: src/backend/app-home-folder.ts:9-15; src/main/index.ts:328-336 -->

## No account and no E6 service

- There is no E6 Code 2 account. The app has no E6 service to connect to, and its connections to OpenBot's services are off. <!-- source: src/main/central-services-policy.ts:1 (CENTRAL_SERVICES_AVAILABLE = false). One OpenBot address is left in the code: the Linux host release check, src/main/host-release-service.ts:129, which updates turn off (src/main/update-policy.ts:1; docs/e6/upstream-services.md:131). Evidence: the release gate run at 4ef980cc (development build, new profile) contacted no OpenBot host; its hosts were only local addresses and provider tool hosts (Shared/e6/tasks/t11-evidence/11g-release-gate-4ef980cc/phase1/report.json and phase2/report.json, requestLog.hosts). -->
- Product analytics and error reports are off. The app has no address to send them to. <!-- source: packages/telemetry/src/policy.ts:6 (ANALYTICS_AVAILABLE = false); docs/e6/upstream-services.md:149 -->
- App updates are off. The app does not check for, download or install new versions of E6 Code 2. <!-- source: src/main/update-policy.ts:1 (UPDATES_AVAILABLE = false); docs/e6/upstream-services.md:145 -->

## Your AI provider

- An agent works through the provider tool that you choose, for example Codex, Claude or Grok. The tool runs on your computer. It sends your messages, your attachments, and what the agent reads or runs, to its provider. <!-- source: packages/contracts/src/agent-providers.ts:556-570 (the provider tools that the app manages); docs/e6/upstream-services.md:214 (model providers, kept as third-party vendors). Maintainer statement: what the tool sends is decided by the provider's own tool, not by E6 Code 2 code. -->
- The terms and the privacy policy of that provider apply to this data. E6 Code 2 does not control what the provider keeps. <!-- Maintainer statement, no code source. -->

## Provider tool updates

**Pending Security review.** <!-- PENDING SECURITY REVIEW: this whole section. -->

- When the app starts, and then every hour, it asks the release sources of the provider tools for their latest versions. It asks for all 13 tools that it can manage, also for tools that you do not use. The release sources include `registry.npmjs.org`, `api.github.com`, `x.ai`, `raw.githubusercontent.com`, `static.devin.ai`, `api.meta.ai` and `lookaside.facebook.com`. <!-- source: src/main/provider-runtime-manager.ts:95 (UPDATE_CHECK_INTERVAL_MS, 1 hour), :394-401 (first check at once, then the interval), :407-411 (every provider); src/main/application-services.ts:2697-2703 (started at launch); packages/contracts/src/agent-providers.ts:556-570 (13 tools); src/main/provider-runtime-releases.ts:63,119,123,164,206,237,257,277,307,341,351 (the requests); native-runtime.lock.json:48,107,171,372,484,564 (registry and distribution addresses). Evidence: the same hosts are in the release gate run's requestLog.hosts (Shared/e6/tasks/t11-evidence/11g-release-gate-4ef980cc/phase1/report.json). -->
- When a newer version is out, the app can download it on its own, for a provider tool that the app manages and that you turned on. <!-- source: src/main/provider-runtime-manager.ts:459-480 (#startAutomaticUpdates, #updatesAutomatically) -->
- These requests ask for version information and tool files. They send no conversation content. The hosts see your IP address. <!-- source: src/main/provider-runtime-releases.ts:495-505 (a GET request to a fixed address, with fixed headers and no body) -->

## Other connections

- Pages that you or an agent open in the embedded browser, and MCP servers and apps that you add, connect to their own services. <!-- source: docs/e6/upstream-services.md:218 -->
- When a message shows a link, the app loads the icon of that site from the site. <!-- source: packages/ui/src/features/conversation/RichMessageText.tsx:335-336, :530-531 (faviconUrl: the site's /favicon.ico) -->
- The app icons in the Marketplace are drawn on your computer. Opening the Marketplace does not load icons from the vendors. <!-- source: packages/ui/src/features/marketplace/local-icon.ts:32 (localIconUrl); docs/e6/upstream-services.md:175 -->
- [`docs/e6/upstream-services.md`](docs/e6/upstream-services.md) lists every host that the code names, and the decision for each.

## Questions

Open an issue at `<E6 repository URL>/issues`. For a security problem, follow [SECURITY.md](SECURITY.md).
