# T10 · English rewrites for review (ENG-344, stage 10b)

The English text that is not a plain "OpenBot" to "E6 Code" replacement. These sentences set the wording that the other 14 locales copy in 10d and 10e, so they are listed here, with the old and the new text, for a copy review before they are translated.

Rules applied: the product name becomes "E6 Code" (D1); the 10 places that show the app's own name read "E6 Code 2"; text about OpenBot's online services, accounts, website or team is neutral ("online services", "the team", "sign in"), never "E6 Code's online services" (D2); `@OpenBot` mentions become "the bot" (Q3); the vault and folder name in 1Password, Bitwarden and Proton Pass becomes "Shared with E6 Code", and only that name is looked up (Q2, the decision of the Manager: a vault named "Shared with OpenBot" is neither found nor used).

Every other English value (about 1,220) is the plain replacement, `OpenBot` to `E6 Code` (and `E6 Code 2` to `E6 Code` in the seven sentences from T7 and T9 that are not app-name places); the diff of `packages/i18n/src/messages/en` is the full list. Mobile keys that hold the same text as an app key have the same new text and are listed once.

147 entries.

## 1. The app’s own name (E6 Code 2), D1

| key | old | new |
|---|---|---|
| `menu.quit` | Quit OpenBot | Quit E6 Code 2 |
| `menu.quitConfirmTitle` | Quit OpenBot? | Quit E6 Code 2? |
| `menu.trayOpen` | Open OpenBot | Open E6 Code 2 |
| `menu.trayQuit` | Quit OpenBot | Quit E6 Code 2 |
| `menu.trayTooltip` | OpenBot | E6 Code 2 |
| `startup.failedTitle` | OpenBot couldn’t start | E6 Code 2 couldn’t start |
| `startup.recoveryWindowTitle` | OpenBot recovery | E6 Code 2 recovery |
| `window.localClientTitle` | OpenBot Local Client | E6 Code 2 Local Client |
| `window.localHostTitle` | OpenBot Local Host | E6 Code 2 Local Host |
| `window.rendererStoppedTitle` | OpenBot stopped working | E6 Code 2 stopped working |

## 2. Online services, account, website, team and addresses (D2)

| key | old | new |
|---|---|---|
| `account.login.connectingTitle` | Connecting to OpenBot | Connecting |
| `account.login.signInTitle` | Sign in to OpenBot | Sign in |
| `app.link.unavailable.body` | This build works on this computer only. Invitations, shared agents and marketplace listings need OpenBot’s online services, which it does not use. | This build works on this computer only. Invitations, shared agents and marketplace listings need online services, which it does not use. |
| `app.rail.website` | OpenBot website | Website |
| `chat.feedbackSent.body` | The OpenBot team will read it and take care of it 💜 | The team will read it and take care of it 💜 |
| `chat.feedbackSent.removeMoved` | OpenBot cannot remove this report. It moved to another place on GitHub. Ask the OpenBot team to remove it. | E6 Code cannot remove this report. It moved to another place on GitHub. Ask the team to remove it. |
| `chat.feedbackSent.removeSignedOut` | Sign in to OpenBot to remove it. | Sign in to remove it. |
| `connector.github.noRepositories` | The OpenBot GitHub App is not installed on a repository yet. | The GitHub App is not installed on a repository yet. |
| `connector.github.repositoriesDescription` | Agents can use only the repositories where the OpenBot GitHub App is installed. | Agents can use only the repositories where the GitHub App is installed. |
| `error.auth.signInFirst` | Sign in to OpenBot first. | Sign in first. |
| `error.backend.webhookUnavailable` | A webhook routine is not available in this build: it needs OpenBot’s online services, which this build does not use. You can still pause or delete it. | A webhook routine is not available in this build: it needs online services, which this build does not use. You can still pause or delete it. |
| `error.remote.connectionServiceUnreachable` | This computer cannot reach the OpenBot connection service. Check its internet connection. OpenBot connects again automatically. | This computer cannot reach the connection service. Check its internet connection. E6 Code connects again automatically. |
| `error.remote.directoryTimeout` | The OpenBot service did not answer in time. Try again. | The service did not answer in time. Try again. |
| `error.remote.directoryUnreachable` | OpenBot could not reach the OpenBot service. Check your connection. | E6 Code could not reach the service. Check your connection. |
| `error.remote.hostNotRegistered` | This host is no longer registered with the OpenBot service. | This host is no longer registered with the service. |
| `error.remote.inviteOtherService` | This invitation belongs to another OpenBot service. | This invitation belongs to another service. |
| `error.remote.remoteNotConfigured` | Remote connections are not set up on this OpenBot service. | Remote connections are not set up on this service. |
| `error.remote.serviceRequestFailed` | The OpenBot service request failed. | The service request failed. |
| `error.team.accountNotMember` | This OpenBot account is not a member of the team. | This account is not a member of the team. |
| `error.team.hostedSitesUnregistered` | This server is not registered with OpenBot, so it has no sites. | This server is not registered with the online services, so it has no sites. |
| `error.team.inviteRequiresAccount` | This invitation requires a verified OpenBot account. | This invitation requires a verified account. |
| `error.team.ownerEmailRequired` | Sign in with the OpenBot email that created this host. | Sign in with the email that created this host. |
| `error.team.ownerNotLinked` | This host is not linked to an OpenBot owner account. | This host is not linked to an owner account. |
| `error.team.signInRequired` | OpenBot sign-in is required. | Sign-in is required. |
| `error.update.signatureNotConfirmed` | OpenBot could not verify the update. Try again. If this error continues, download OpenBot from openbot.run/download. | E6 Code could not verify the update. Try again. If this error continues, install the latest release again. |
| `error.workflow.githubNoAccess` | The OpenBot GitHub App cannot see this repository or item. Open GitHub and give it access. | The GitHub App cannot see this repository or item. Open GitHub and give it access. |
| `error.workflow.githubNoWrite` | The OpenBot GitHub App cannot change this repository. Open GitHub and give it access. | The GitHub App cannot change this repository. Open GitHub and give it access. |
| `error.workflow.webhookUnavailable` | A webhook trigger is not available in this build: it needs OpenBot’s online services, which this build does not use. Use a schedule or a manual trigger. | A webhook trigger is not available in this build: it needs online services, which this build does not use. Use a schedule or a manual trigger. |
| `marketplace.skills.source.publicLong` | Reviewed by OpenBot | Reviewed |
| `marketplace.skills.source.verifiedLong` | Verified by OpenBot | Verified |
| `mobile.auth.signIn.subtitle` | Connect to OpenBot on your computer. | Connect to E6 Code on your computer. |
| `mobile.chat.approval.report.send` | Send to the OpenBot team | Send to the team |
| `mobile.link.pairing.accountService` | This link connects to the account service at {origin}, not to the OpenBot account service. | This link connects to the account service at {origin}, not to the one this app normally uses. |
| `mobile.link.plugin.description` | View this plugin on the OpenBot website. | View this plugin on the website. |
| `mobile.liveActivity.appName` | OpenBot | E6 Code |
| `mobile.server.connectors.github.noRepositories` | The OpenBot GitHub App is not installed on a repository yet. | The GitHub App is not installed on a repository yet. |
| `mobile.server.connectors.github.repositoriesFooter` | Agents can use only the repositories where the OpenBot GitHub App is installed. | Agents can use only the repositories where the GitHub App is installed. |
| `mobile.server.ownerTransfer.incomingBody` | {name} wants to make you the owner of {server}. You get full control of the server, and its agents, chats, routines, and saved sign-ins stay on it. {name} loses access. Anyone who can still sign in to the computer that runs the server can use your OpenBot account. Change its passwords and SSH keys. | {name} wants to make you the owner of {server}. You get full control of the server, and its agents, chats, routines, and saved sign-ins stay on it. {name} loses access. Anyone who can still sign in to the computer that runs the server can use your account. Change its passwords and SSH keys. |
| `mobile.server.update.path.manual` | This installation cannot replace itself. Ask the host administrator to install the compatible release from github.com/nightly-labs/openbot/releases. Keep the existing OpenBot data. | This installation cannot replace itself. Ask the host administrator to install the compatible release. Keep the existing E6 Code data. |
| `mobile.settings.notifications.previewFooter` | Shows the start of a reply, a question, or the action to approve. Apple and the OpenBot account service cannot read it. | Shows the start of a reply, a question, or the action to approve. Apple and the account service cannot read it. |
| `mobile.settings.notifications.previewFooterAndroid` | Shows the start of a reply, a question, or the action to approve. Google and the OpenBot account service cannot read it. | Shows the start of a reply, a question, or the action to approve. Google and the account service cannot read it. |
| `mobile.settings.notifications.sound.openbot` | OpenBot | E6 Code |
| `mobile.settings.profile.share.fileName` | openbot-activity.png | e6-code-activity.png |
| `mobile.settings.shortcuts.card.locked.action` | Open OpenBot | Open E6 Code |
| `mobile.settings.shortcuts.card.setUp.action` | Open OpenBot | Open E6 Code |
| `mobile.share.extension.openApp` | Open OpenBot | Open E6 Code |
| `onboarding.setup.invitationPlaceholder` | Paste an https://openbot.run/join invitation link | Paste an invitation link |
| `prompt.approval.report.send` | Send to the OpenBot team | Send to the team |
| `server.install.agentPrompt` | Install OpenBot on this Linux server and sign it in to my OpenBot account.⏎ Run this command as root. It asks no questions and takes a few minutes:⏎ ⏎ {command}⏎ ⏎ It ends with the line "OpenBot is connected to your account." and exit code 0.⏎ The command works once, for 15 minutes. Do not save it anywhere. | Install E6 Code on this Linux server and sign it in to my account.⏎ Run this command as root. It asks no questions and takes a few minutes:⏎ ⏎ {command}⏎ ⏎ It ends with a line that says the server is connected to your account, and exit code 0.⏎ The command works once, for 15 minutes. Do not save it anywhere. |
| `server.ownerTransfer.incomingMachine` | Anyone who can still sign in to the computer that runs the server can use your OpenBot account. Change its passwords and SSH keys. | Anyone who can still sign in to the computer that runs the server can use your account. Change its passwords and SSH keys. |
| `server.settings.hostedSitesDescription` | The static sites that agents on this server published to openbot.site. | The static sites that agents on this server published. |
| `server.update.path.manual` | This installation cannot replace itself. Ask the host administrator to install the compatible release from github.com/nightly-labs/openbot/releases. Keep the existing OpenBot data. | This installation cannot replace itself. Ask the host administrator to install the compatible release. Keep the existing E6 Code data. |
| `settings.keepRemoteSessions.description` | Keep the connection to your joined servers between launches. OpenBot starts about a second faster. When you quit OpenBot, the OpenBot service does not close the connection. | Keep the connection to your joined servers between launches. E6 Code starts about a second faster. When you quit E6 Code, the service does not close the connection. |
| `settings.profile.email.description` | Used to sign in to OpenBot. | Used to sign in. |
| `settings.profile.share.fileName` | openbot-activity.png | e6-code-activity.png |
| `status.agent.feedbackSending` | Sending your feedback to the OpenBot team… | Sending your feedback to the team… |
| `status.agent.feedbackSent` | Sent to the OpenBot team: {title} | Sent to the team: {title} |
| `webClient.error.incompatible` | This server is not compatible with OpenBot web. Update the server and reload this page. | This server is not compatible with the web app. Update the server and reload this page. |

## 3. Bot mentions (`@OpenBot`, Q3)

| key | old | new |
|---|---|---|
| `connector.discord.agentStepDescription` | This new agent answers everything that people send to @OpenBot in {workspace}. | This new agent answers everything that people send to the bot in {workspace}. |
| `connector.discord.description` | People mention @OpenBot in a channel of a Discord server. The Discord Orchestrator asks the right agent and answers. | People mention the bot in a channel of a Discord server. The Discord Orchestrator asks the right agent and answers. |
| `connector.discord.disconnectAllSummary` | Every server disconnects. People can no longer reach your agents through @OpenBot. | Every server disconnects. People can no longer reach your agents through the bot. |
| `connector.discord.disconnectEffect` | People in {workspace} can no longer reach your agents through @OpenBot. | People in {workspace} can no longer reach your agents through the bot. |
| `connector.discord.doneDescription` | Mention @OpenBot in a channel. Reply to OpenBot to continue. | Mention the bot in a channel. Reply to it to continue. |
| `connector.discord.workspaceDescription` | Mention @OpenBot in a channel. Reply to OpenBot to continue. | Mention the bot in a channel. Reply to it to continue. |
| `connector.slack.agentStepDescription` | This new agent answers everything that people send to @OpenBot in {workspace}. | This new agent answers everything that people send to the bot in {workspace}. |
| `connector.slack.description` | People mention @OpenBot in Slack or send it a direct message. The Slack Orchestrator asks the right agent and answers. | People mention the bot in Slack or send it a direct message. The Slack Orchestrator asks the right agent and answers. |
| `connector.slack.disconnectAllSummary` | Every workspace disconnects. People can no longer reach your agents through @OpenBot. | Every workspace disconnects. People can no longer reach your agents through the bot. |
| `connector.slack.disconnectEffect` | People in {workspace} can no longer reach your agents through @OpenBot. | People in {workspace} can no longer reach your agents through the bot. |
| `connector.slack.doneDescription` | Mention @OpenBot in any public channel, or send it a direct message. | Mention the bot in any public channel, or send it a direct message. |
| `connector.slack.inviteNote` | OpenBot joins every public channel by itself, and each new one. For a private channel, invite it: /invite @OpenBot. | E6 Code joins every public channel by itself, and each new one. For a private channel, invite the bot to it. |
| `connector.slack.workspaceDescription` | People mention @OpenBot or send it a direct message. | People mention the bot or send it a direct message. |
| `mobile.server.connectors.discord.agentPromptBody` | This new agent answers everything that people send to @OpenBot in {workspace}. | This new agent answers everything that people send to the bot in {workspace}. |
| `mobile.server.connectors.discord.description` | People mention @OpenBot in a channel of a Discord server. The Discord Orchestrator asks the right agent and answers. | People mention the bot in a channel of a Discord server. The Discord Orchestrator asks the right agent and answers. |
| `mobile.server.connectors.discord.workspaceDescription` | Mention @OpenBot in a channel. Reply to OpenBot to continue. | Mention the bot in a channel. Reply to it to continue. |
| `mobile.server.connectors.slack.agentPromptBody` | This new agent answers everything that people send to @OpenBot in {workspace}. | This new agent answers everything that people send to the bot in {workspace}. |
| `mobile.server.connectors.slack.description` | People mention @OpenBot in Slack or send it a direct message. The Slack Orchestrator asks the right agent and answers. | People mention the bot in Slack or send it a direct message. The Slack Orchestrator asks the right agent and answers. |
| `mobile.server.connectors.slack.note` | OpenBot joins every public channel by itself, and each new one. For a private channel, invite it: /invite @OpenBot. | E6 Code joins every public channel by itself, and each new one. For a private channel, invite the bot to it. |
| `mobile.server.connectors.slack.workspaceDescription` | People mention @OpenBot or send it a direct message. | People mention the bot or send it a direct message. |

## 4. Vault and folder names in password managers (Q2)

| key | old | new |
|---|---|---|
| `connector.bitwarden.folderName` | Shared with OpenBot | Shared with E6 Code |
| `connector.bitwarden.scope` | All agents on this computer can use matching logins in Shared with OpenBot. OpenBot uses exact HTTPS origins. It does not use items that require a master password prompt or a custom URI match rule. | All agents on this computer can use matching logins in Shared with E6 Code. E6 Code uses exact HTTPS origins. It does not use items that require a master password prompt or a custom URI match rule. |
| `connector.bitwarden.scopeHost` | All agents on {host} can use matching logins in Shared with OpenBot. OpenBot uses exact HTTPS origins. It does not use items that require a master password prompt or a custom URI match rule. | All agents on {host} can use matching logins in Shared with E6 Code. E6 Code uses exact HTTPS origins. It does not use items that require a master password prompt or a custom URI match rule. |
| `connector.bitwarden.setup` | Install the Bitwarden CLI and sign in with bw login. Create a folder named Shared with OpenBot and put only the logins that agents may use in it. Run bw unlock --raw and paste the session key below. Do not paste your master password. | Install the Bitwarden CLI and sign in with bw login. Create a folder named Shared with E6 Code and put only the logins that agents may use in it. Run bw unlock --raw and paste the session key below. Do not paste your master password. |
| `connector.bitwarden.setupHost` | {host} signs in with its own Bitwarden CLI. In your vault, create a folder named Shared with OpenBot and put only the logins that agents may use in it. In the web vault, open Settings › Security › Keys and view your API key. Enter the server address, client_id, client_secret and your master password below. | {host} signs in with its own Bitwarden CLI. In your vault, create a folder named Shared with E6 Code and put only the logins that agents may use in it. In the web vault, open Settings › Security › Keys and view your API key. Enter the server address, client_id, client_secret and your master password below. |
| `connector.onePassword.howItWorks` | Connecting sets up a “Shared with OpenBot” vault in your 1Password account and a service account that can read only that vault. OpenBot fills saved logins in its browser on this computer, so only the items you move into that vault are ever shared. Agents never see a password. | Connecting sets up a “Shared with E6 Code” vault in your 1Password account and a service account that can read only that vault. E6 Code fills saved logins in its browser on this computer, so only the items you move into that vault are ever shared. Agents never see a password. |
| `connector.onePassword.stepVaultDescription` | OpenBot creates the vault “Shared with OpenBot” and a service account that can only read it. 1Password asks you to approve. | E6 Code creates the vault “Shared with E6 Code” and a service account that can only read it. 1Password asks you to approve. |
| `connector.protonPass.vaultName` | Shared with OpenBot | Shared with E6 Code |
| `error.connector.bitwardenFailed` | Could not read Bitwarden. Install the bw CLI, sign in, unlock it, and create one folder named Shared with OpenBot. Connect with a new session key. | Could not read Bitwarden. Install the bw CLI, sign in, unlock it, and create one folder named Shared with E6 Code. Connect with a new session key. |
| `error.connector.bitwardenFolderMissing` | Bitwarden must have exactly one folder named Shared with OpenBot. Create it or remove the extra one, then connect again. | Bitwarden must have exactly one folder named Shared with E6 Code. Create it or remove the extra one, then connect again. |
| `error.connector.bitwardenHostFailed` | Could not open Bitwarden on this server. Check the server address, the API key and the master password, and make sure that one folder is named Shared with OpenBot. Then connect again. | Could not open Bitwarden on this server. Check the server address, the API key and the master password, and make sure that one folder is named Shared with E6 Code. Then connect again. |
| `error.connector.protonPassSetupFailed` | Could not make the vault Shared with OpenBot or its access key in Proton Pass. Connect again. | Could not make the vault Shared with E6 Code or its access key in Proton Pass. Connect again. |
| `mobile.server.connectors.bitwarden.folderName` | Shared with OpenBot | Shared with E6 Code |
| `mobile.server.connectors.bitwarden.howItWorks` | {host} signs in with its own Bitwarden CLI. In your vault, create a folder named Shared with OpenBot and put only the logins that agents may use in it. In the web vault, open Settings › Security › Keys and view your API key. | {host} signs in with its own Bitwarden CLI. In your vault, create a folder named Shared with E6 Code and put only the logins that agents may use in it. In the web vault, open Settings › Security › Keys and view your API key. |

## 5. Website pages (`sitePage.*`, used only by the website)

| key | old | new |
|---|---|---|
| `sitePage.billing.pageTitle` | OpenBot billing | Billing |
| `sitePage.connect.failure.takenDiscord` | Another OpenBot server already answers this Discord server. Disconnect it on that server, then try again. | Another server already answers this Discord server. Disconnect it on that server, then try again. |
| `sitePage.connect.failure.takenSlack` | Another OpenBot server already answers this Slack workspace. Disconnect it on that server, then try again. | Another server already answers this Slack workspace. Disconnect it on that server, then try again. |
| `sitePage.contact.description` | Send the OpenBot team a message about a custom setup, a partnership or the press. A person reads each message. | Send the team a message about a custom setup, a partnership or the press. A person reads each message. |
| `sitePage.contact.intro` | Tell us what you need. A person on the OpenBot team reads each message. | Tell us what you need. A person on the team reads each message. |
| `sitePage.contact.title` | Contact the OpenBot team | Contact the team |
| `sitePage.credits.title` | OpenBot credit costs | Credit costs |
| `sitePage.join.email` | If the invitation came by email, sign in to OpenBot with that email address. | If the invitation came by email, sign in with that email address. |
| `sitePage.join.title` | Join an OpenBot server | Join a server |
| `sitePage.landing.teams.description` | We run OpenBot on managed servers and set it up around your team and tools. | We run the app on managed servers and set it up around your team and tools. |
| `sitePage.landing.teams.integrations.description` | We connect OpenBot to your systems, APIs and workflows. | We connect the app to your systems, APIs and workflows. |
| `sitePage.landing.teams.title` | OpenBot for Teams | Teams |
| `sitePage.marketplace.agentImageAlt` | {name}, an OpenBot agent by {creator} | {name}, an agent by {creator} |
| `sitePage.marketplace.agentTitle` | {name} — OpenBot agent | {name} — agent |
| `sitePage.marketplace.agents.description` | Agents that people made in OpenBot. Add one to OpenBot with its skills and routines. | Agents that people made. Add one to E6 Code with its skills and routines. |
| `sitePage.marketplace.agents.title` | Agents — OpenBot Marketplace | Agents — Marketplace |
| `sitePage.marketplace.apps.description` | Apps and tools that an OpenBot agent can use. Open an app in OpenBot, and decide there what it connects to. | Apps and tools that an agent can use. Open an app in E6 Code, and decide there what it connects to. |
| `sitePage.marketplace.apps.title` | Apps — OpenBot Marketplace | Apps — Marketplace |
| `sitePage.marketplace.missing.body` | The creator removed it, OpenBot did not approve it, or the link is wrong. | The creator removed it, it was not approved, or the link is wrong. |
| `sitePage.marketplace.skillImageAlt` | {name}, an OpenBot skill by {creator} | {name}, a skill by {creator} |
| `sitePage.marketplace.skillTitle` | {name} — OpenBot skill | {name} — skill |
| `sitePage.marketplace.skills.description` | Skills that an OpenBot agent can use. Add one to OpenBot. | Skills that an agent can use. Add one to E6 Code. |
| `sitePage.marketplace.skills.title` | Skills — OpenBot Marketplace | Skills — Marketplace |
| `sitePage.marketplace.source.reviewed` | Reviewed by OpenBot | Reviewed |
| `sitePage.marketplace.source.verified` | Verified by OpenBot | Verified |
| `sitePage.marketplace.trust.agentPending` | Shared by its creator before OpenBot reviewed it. It can act on your behalf once added. | Shared by its creator before it was reviewed. It can act on your behalf once added. |
| `sitePage.marketplace.trust.agentReviewed` | Made by another OpenBot user. OpenBot reviewed it before it went live. It can act on your behalf once added. | Made by another user. It was reviewed before it went live. It can act on your behalf once added. |
| `sitePage.marketplace.trust.skillReviewed` | Made by another OpenBot user. OpenBot reviewed it before it went live. | Made by another user. It was reviewed before it went live. |
| `sitePage.marketplace.verifiedName` | , verified by OpenBot | , verified |
| `sitePage.pricing.description` | Hosted servers and a license for teams. OpenBot is free for personal use on your own computer. | Hosted servers and a license for teams. The app is free for personal use on your own computer. |
| `sitePage.pricing.title` | OpenBot pricing | Pricing |
| `sitePage.referral.invited` | You have an invite to OpenBot | You have an invitation |
| `sitePage.referral.invitedBy` | {name} invited you to OpenBot | {name} invited you |
| `sitePage.report.intro` | Send a report about harmful or unlawful content on an openbot.site address. | Send a report about harmful or unlawful content on a hosted site address. |
| `sitePage.report.pageTitle` | Report a hosted site — OpenBot | Report a hosted site |
| `sitePage.site.home` | OpenBot home | Home |
| `sitePage.teams.benefits.alwaysOn.description` | Run OpenBot on managed infrastructure and give your team a shared environment where people, agents and automations work together. | Run the app on managed infrastructure and give your team a shared environment where people, agents and automations work together. |
| `sitePage.teams.benefits.anywhere.description` | Connect to your OpenBot environment remotely and continue working from supported desktop or mobile devices. | Connect to your environment remotely and continue working from supported desktop or mobile devices. |
| `sitePage.teams.custom.heading` | OpenBot, adapted to your business | Adapted to your business |
| `sitePage.teams.custom.intro` | Getting a server is only the beginning. If your company needs a complete solution, we can help design and implement OpenBot around your actual processes. | Getting a server is only the beginning. If your company needs a complete solution, we can help design and implement it around your actual processes. |
| `sitePage.teams.description` | Run OpenBot on managed infrastructure or let us design a custom deployment around your team, workflows and existing systems. | Run the app on managed infrastructure or let us design a custom deployment around your team, workflows and existing systems. |
| `sitePage.teams.imageAlt` | Big plans. Better together. Two OpenBot agents joined by a paper bridge | Big plans. Better together. Two agents joined by a paper bridge |
| `sitePage.teams.setups.local.description` | Best for individual users who want to run OpenBot directly on their own infrastructure. | Best for individual users who want to run the app directly on their own infrastructure. |
| `sitePage.teams.setups.managed.description` | Keep OpenBot available without relying on a personal computer. We provide and maintain the server, so you can focus on your agents and workflows. | Keep the app available without relying on a personal computer. We provide and maintain the server, so you can focus on your agents and workflows. |
| `sitePage.teams.title` | OpenBot for Teams | Teams |
