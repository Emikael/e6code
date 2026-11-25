import { E6_HELP_URL } from "@openbot/contracts/e6-links";
import { type ExternalDestination, GROK_BOT_EXPORT_URL } from "@openbot/contracts/ipc";
import { DOWNLOAD_URL } from "./download-url";
import { MAC_PERMISSION_URLS } from "./mac-permission-urls";

/** The address of each destination the window can open. Help and setup help are E6's home page until T12. */
export const EXTERNAL_DESTINATION_URLS: Record<ExternalDestination, string> = {
  "agent-setup": E6_HELP_URL,
  "opencode-install": "https://opencode.ai/docs/",
  "opencode-auth": "https://opencode.ai/auth",
  "claude-install": "https://code.claude.com/docs",
  "hermes-install": "https://hermes-agent.nousresearch.com/docs/getting-started/installation",
  guides: E6_HELP_URL,
  "grok-bot-export": GROK_BOT_EXPORT_URL,
  download: DOWNLOAD_URL,
  "mac-screen-recording": MAC_PERMISSION_URLS["screen-recording"],
};
