import { type HiddenFeatures, isHidden } from "@openbot/contracts/hidden-features";

export interface ChatBridgesStartup<Services> {
  /** The one HIDE-1 table of this run. */
  hiddenFeatures: HiddenFeatures;
  /**
   * Opens everything that the chat bridges own and starts it: the token file, the WhatsApp runtime, the
   * Slack/Discord/Telegram drivers, the history prune loop and the platform holders of the Signal ingress. The
   * Signal ingress itself is not part of this: it also serves the GitHub and webhook relays and is built apart.
   */
  start(): Promise<Services>;
}

/**
 * Starts the chat bridges, or does not. While they are hidden nothing is opened, read, written or started: no
 * messaging token file, no WhatsApp session directory, no prune loop, no ingress holder, no development callback
 * server. The stored rows and files stay exactly as they are.
 */
export async function startChatBridges<Services>(startup: ChatBridgesStartup<Services>): Promise<Services | null> {
  if (isHidden("chat-bridges", startup.hiddenFeatures)) return null;
  return startup.start();
}
