import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { openWebhookRoutines } from "./test-support/webhook-routines-harness";

// The setting is a constant that nothing passes in, so the module is the only seam; other tests of it do the same.
vi.mock("./central-services-policy", () => ({ CENTRAL_SERVICES_AVAILABLE: true }));

describe("a webhook routine that a transfer brings, while online services are on", () => {
  it("is saved as a new one, with its own secret and an address", async () => {
    const harness = await openWebhookRoutines();
    try {
      const owner = harness.owners.agent;
      const result = await Effect.runPromise(
        harness.host.restoreWebhookRoutine({
          owner,
          name: "Breaking news",
          instruction: "Write a short item.",
          active: true,
          timezone: "UTC",
          trigger: { kind: "webhook", eventType: "news.breaking", filters: [] },
        }),
      );
      expect(result.inert).toBe(false);
      expect(result.secret).toMatch(/^whsec_/u);
      expect(result.routine.trigger).toMatchObject({ url: expect.stringContaining("/v1/webhooks/") });
      expect(harness.storedSecret(owner, result.routine.id)).not.toBe("");
      expect(harness.relay.registerRoute).toHaveBeenCalledTimes(1);
    } finally {
      await harness.close();
    }
  });
});
