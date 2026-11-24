import { WORKFLOW_FEATURES_V1 } from "@openbot/ui/features/workflows/workflow-model";
import { describe, expect, it } from "vitest";
import { triggersWithoutWebhook } from "./workflow-features";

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
