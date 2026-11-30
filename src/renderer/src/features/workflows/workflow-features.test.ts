import { WORKFLOW_FEATURES_V1 } from "@openbot/ui/features/workflows/workflow-model";
import { describe, expect, it } from "vitest";
import { triggersWithoutWebhook, withoutHiddenWorkflowChoices } from "./workflow-features";

describe("triggersWithoutWebhook", () => {
  it("removes the webhook trigger, which needs a URL from OpenBot's online services, and keeps schedule and manual", () => {
    expect(triggersWithoutWebhook(WORKFLOW_FEATURES_V1.triggers, true)).toEqual(["manual", "schedule"]);
  });

  it("keeps the connector triggers, which belong to the chat-bridge task", () => {
    expect(triggersWithoutWebhook(["manual", "schedule", "webhook", "github", "slack"], true)).toEqual([
      "manual",
      "schedule",
      "github",
      "slack",
    ]);
  });

  it("changes nothing when central services are on", () => {
    expect(triggersWithoutWebhook(WORKFLOW_FEATURES_V1.triggers, false)).toEqual(WORKFLOW_FEATURES_V1.triggers);
  });
});

describe("withoutHiddenWorkflowChoices", () => {
  const none = {
    crm: false,
    "chat-bridges": false,
    "hosted-sites": false,
    "image-generation": false,
    "vault-cards": false,
    "github-connector": false,
  };
  const choices = {
    triggers: ["manual", "schedule", "webhook", "github", "discord", "telegram", "slack"] as const,
    outputs: ["notify", "channel", "chat-channel", "github", "discord", "telegram", "slack"] as const,
  };

  it("takes the three chat triggers and the four chat outputs out while the chat bridges are hidden, and keeps the rest in order", () => {
    const shown = withoutHiddenWorkflowChoices(choices, { ...none, "chat-bridges": true });
    expect(shown.triggers).toEqual(["manual", "schedule", "webhook", "github"]);
    expect(shown.outputs).toEqual(["notify", "chat-channel", "github"]);
  });

  it("changes nothing when the entry is flipped", () => {
    expect(withoutHiddenWorkflowChoices(choices, none)).toEqual(choices);
  });
});
