# Changelog

This file records the changes to E6 Code 2 that a user can see. Notes for the next release are in [`changelog.d/`](changelog.d/README.md).

This changelog starts with E6 Code 2. Its first version is made from OpenBot commit `a31e9a368`, and its notes list the differences from that version of OpenBot. The history of OpenBot before the fork is in the commit that imported OpenBot (`git show bfe96ba0:CHANGELOG.md`).

## [Unreleased]

### Changed

- The app is called E6 Code 2. It has a new logo and new agent avatars.
- E6 Code 2 can run beside E6 Code 1 and OpenBot on the same computer. It has its own app name, its own link scheme (`e6code2://`) and its own data folder (`~/E6`). It does not read or change the data of OpenBot.
- You do not sign in. At the first start, you choose a language and give your name, then you set up a provider.
- The Help menu has one entry, Guides, which opens the E6 Code website.
- The Marketplace shows only Apps. The icons of the apps are drawn on your computer, so opening the Marketplace does not load icons from the vendors.
- When you sign in to an MCP server, the sign-in comes back straight to the app on your computer, with no hosted page between them. A server that needs a hosted page shows that it is not available in this version.
- The vault or folder that E6 Code 2 makes in 1Password, Bitwarden or Proton Pass is called "Shared with E6 Code". E6 Code 2 does not use a vault called "Shared with OpenBot".

### Removed

- Accounts and the features that need online services: hosted servers, joining a server, invitations, team members, remote access, the phone app, the Agents and Skills tabs of the Marketplace, and routine webhooks.
- All paid features: plans, billing, credits, referrals, licences and their pages.
- App updates. E6 Code 2 does not check for new versions of itself. Provider tools still update.
- Product analytics and error reports.
- Feedback to the developers, the What's new dialog, and the links to the OpenBot website, community and social accounts.
- These features are hidden in this version, and their stored data stays: the CRM, the Slack, Discord, Telegram and WhatsApp bridges, hosted sites, payment cards in the Vault, and the built-in image tool of Codex agents.
