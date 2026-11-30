import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { ROUTINE_RESULTS_CAPABILITY } from "@openbot/contracts/team-protocol/routine-results-v1";
import { describe, expect, it } from "vitest";
import { webWorkflowHost } from "./web-workflows";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "chat-bridges": true };

function host(hiddenFeatures: HiddenFeatures, sent: string[]) {
  return webWorkflowHost({
    hiddenFeatures,
    request: () => (_method, path, decode) => {
      sent.push(path);
      return Promise.resolve(decode({ connections: [] }));
    },
    capabilities: () => [ROUTINE_RESULTS_CAPABILITY, "workflows-chats-v1"],
    admin: () => true,
    hostName: () => "host",
    onHostEvent: () => () => undefined,
    onReconnect: () => () => undefined,
    githubConnector: Object.create({}),
    attachmentMedia: undefined,
    previewMedia: undefined,
    download: async () => ({ base64: "" }),
    saveFile: () => undefined,
  });
}

describe("the web workflow host's chat lists", () => {
  it("offers no place, Telegram chat or Slack workspace, and sends no request, while the chat bridges are hidden", async () => {
    const sent: string[] = [];
    const workflows = host(hidden, sent);
    expect(await workflows.places()).toEqual([]);
    expect(await workflows.telegramChats()).toEqual([]);
    expect(await workflows.slackWorkspaces()).toEqual([]);
    expect(await workflows.discordServers()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("asks the host for the places again when the entry is flipped", async () => {
    const sent: string[] = [];
    await host(none, sent).places();
    expect(sent).toHaveLength(1);
  });
});
