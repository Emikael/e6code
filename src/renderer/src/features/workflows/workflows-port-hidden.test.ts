import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { RoutineResultConnectionOption, ServerSummary } from "@openbot/contracts/ipc";
import { afterEach, describe, expect, it, vi } from "vitest";
import { desktopWorkflowHost } from "./workflows-port";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "chat-bridges": true };

const option = (platform: "discord" | "telegram" | "slack"): RoutineResultConnectionOption => ({
  connectionId: `${platform}-1`,
  platform,
  connectionName: platform,
  places: [{ id: "p1", name: "#general" }],
  placesFailed: false,
});

function install(calls: string[]) {
  vi.stubGlobal("window", {
    openbot: {
      routineResults: {
        options: async () => {
          calls.push("routineResults.options");
          return [option("discord"), option("telegram"), option("slack")];
        },
      },
      messaging: {
        getDiscordOverview: async () => {
          calls.push("messaging.getDiscordOverview");
          return { connections: [] };
        },
        listDiscordRoles: async () => ({ roles: [] }),
      },
      agent: { listChannels: async () => [] },
    },
  });
}

const local: () => ServerSummary | undefined = () => undefined;

describe("the workflow host's chat lists", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("offers no place, Discord server, Telegram chat or Slack workspace, and asks no service, while the chat bridges are hidden", async () => {
    const calls: string[] = [];
    install(calls);
    const host = desktopWorkflowHost("local", local, hidden);
    expect(await host.places()).toEqual([]);
    expect(await host.discordServers()).toEqual([]);
    expect(await host.telegramChats()).toEqual([]);
    expect(await host.slackWorkspaces()).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("lists them again when the entry is flipped", async () => {
    const calls: string[] = [];
    install(calls);
    const host = desktopWorkflowHost("local", local, none);
    expect((await host.places()).map((place) => place.platform).sort()).toEqual(["discord", "slack", "telegram"]);
    expect((await host.telegramChats()).map((chat) => chat.connectionId)).toEqual(["telegram-1"]);
    expect((await host.slackWorkspaces()).map((slack) => slack.connectionId)).toEqual(["slack-1"]);
    expect((await host.discordServers()).map((server) => server.connectionId)).toEqual(["discord-1"]);
    expect(calls).toContain("messaging.getDiscordOverview");
  });
});
