import { defineMessages } from "../../message";

export const messages = defineMessages("messaging", {
  "messaging.help.invalid_token":
    "Slack no longer accepts E6 Code in this workspace. It may have been uninstalled. Connect the workspace again.",
  "messaging.help.secret_storage_unavailable":
    "E6 Code cannot read the saved tokens on this computer. Disconnect the workspace, then connect it again.",
  "messaging.help.relay_unavailable":
    "E6 Code cannot receive Slack events on this computer. Sign in, give this computer a name in Server settings, and keep E6 Code open.",
  "messaging.help.not_linked": "This workspace is not linked to this server. Select Reconnect to link it.",
  "messaging.discordHelp.invalid_token":
    "Discord no longer accepts E6 Code in this Discord server. It may have been removed. Connect the Discord server again.",
  "messaging.discordHelp.secret_storage_unavailable":
    "E6 Code cannot read the saved tokens on this computer. Disconnect the Discord server, then connect it again.",
  "messaging.discordHelp.relay_unavailable":
    "E6 Code cannot receive Discord events on this computer. Sign in, give this computer a name in Server settings, and keep E6 Code open.",
  "messaging.discordHelp.not_linked":
    "This Discord server is not linked to this E6 Code server. Select Reconnect to link it.",
});
