import { defineMessages } from "../../../message";

export const messages = defineMessages("error.messaging", {
  "error.messaging.notConnected": "This Slack workspace is not connected.",
  "error.messaging.unsupported": "This computer cannot connect to Slack.",
  "error.messaging.relayUnavailable":
    "E6 Code cannot receive Slack events on this computer. Sign in, give this computer a name, and try again.",
  "error.messaging.discordNotConnected": "This Discord server is not connected.",
  "error.messaging.discordUnsupported": "This computer cannot connect to Discord.",
  "error.messaging.discordRelayUnavailable":
    "E6 Code cannot receive Discord events on this computer. Sign in, give this computer a name, and try again.",
  "error.messaging.discordRolesUnsupported": "E6 Code cannot list Discord roles yet. Try again later.",
  "error.messaging.telegramNotConnected": "This Telegram chat is not connected.",
  "error.messaging.telegramUnsupported": "This computer cannot connect to Telegram.",
  "error.messaging.telegramRelayUnavailable":
    "E6 Code cannot reach Telegram on this computer. Sign in, give this computer a name, and try again.",
  "error.messaging.telegramRelayUnreachable":
    "E6 Code cannot connect to its service from this computer. Check the internet connection, VPN, proxy, or firewall, and try again.",
  "error.messaging.telegramServiceUnavailable": "E6 Code cannot connect Telegram now. Try again later.",
  "error.messaging.whatsappNotConnected": "This WhatsApp number is not connected.",
  "error.messaging.whatsappUnsupported": "This computer cannot connect to WhatsApp.",
  "error.messaging.whatsappTooManySenders": "A WhatsApp number can allow up to 200 contacts and groups.",
  "error.messaging.whatsappNumberNotFound":
    "This number has no WhatsApp account. Type it with its country code, such as +44 7700 900123.",
  "error.messaging.whatsappRequestEnded": "This request ended. Ask the person to write again for a new code.",
  "error.messaging.memoryLimit": "A connected workspace can have up to {limit} memories. Delete one first.",
});
