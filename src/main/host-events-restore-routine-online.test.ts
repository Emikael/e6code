import type { EventRoutineOwner } from "@openbot/contracts/ipc-events";
import { WEBHOOK_ROUTES_LIMIT } from "@openbot/contracts/signal-protocol/webhook-route";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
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

describe("the limit on live webhook routes, while online services are on", () => {
  const opened: Awaited<ReturnType<typeof openWebhookRoutines>>[] = [];
  afterEach(async () => {
    for (const item of opened.splice(0)) await item.close();
  });
  async function open() {
    const item = await openWebhookRoutines();
    opened.push(item);
    return item;
  }
  const LIMIT = sourceText("error.backend.webhookRouteLimit", { limit: WEBHOOK_ROUTES_LIMIT });
  const wanted = {
    name: "One more",
    instruction: "Do it.",
    active: true,
    timezone: "UTC",
    trigger: { kind: "webhook" as const, eventType: null, filters: [] },
  };
  async function failure(effect: Effect.Effect<unknown, { readonly cause: unknown }>): Promise<string> {
    const { cause } = await Effect.runPromise(Effect.flip(effect));
    return cause instanceof Error ? cause.message : String(cause);
  }
  /** A copy as a transfer kept it while online services were off. */
  function storedCopy(
    harness: Awaited<ReturnType<typeof openWebhookRoutines>>,
    owner: EventRoutineOwner = harness.owners.agent,
  ) {
    return harness.routines.save(owner, undefined, {
      ...wanted,
      name: "Kept copy",
      trigger: { ...wanted.trigger, secretCiphertext: "" },
    });
  }

  it("refuses each way for a route to get its first secret over the limit", async () => {
    const harness = await open();
    const owner = harness.owners.agent;
    harness.storeLiveRoutes(harness.owners.channel, WEBHOOK_ROUTES_LIMIT);
    const copy = storedCopy(harness);
    const ref = { owner, id: copy.id };
    const { routine: scheduled } = await Effect.runPromise(
      harness.host.saveRoutine({
        ...wanted,
        owner,
        name: "Daily",
        trigger: { kind: "schedule", schedule: { kind: "daily", time: "09:00" } },
      }),
    );
    expect(await failure(harness.host.saveRoutine({ ...wanted, owner }))).toBe(LIMIT);
    expect(await failure(harness.host.restoreWebhookRoutine({ ...wanted, owner }))).toBe(LIMIT);
    expect(await failure(harness.host.saveRoutine({ ...wanted, owner, name: "Daily", id: scheduled.id }))).toBe(LIMIT);
    expect(await failure(harness.host.rotateSecret(ref))).toBe(LIMIT);
    expect(await failure(harness.host.setSecret({ ...ref, secret: "sender-secret-0123456789" }))).toBe(LIMIT);
    expect(await failure(harness.host.giveSecretToAgent(ref))).toBe(LIMIT);
    expect(await failure(harness.host.rotateWorkflowSecret({ workflowId: "flow", nodeId: "hook" }))).toBe(LIMIT);
    expect(harness.storedSecret(owner, copy.id)).toBe("");
    expect(harness.routines.get(owner, scheduled.id)?.trigger.kind).toBe("schedule");
    expect(harness.cipher.encrypt).not.toHaveBeenCalled();
  });

  it("counts only routes that have a secret, so kept copies leave all the room", async () => {
    const harness = await open();
    const copies = Array.from({ length: WEBHOOK_ROUTES_LIMIT }, () => storedCopy(harness, harness.owners.channel));
    await Effect.runPromise(harness.host.saveRoutine({ ...wanted, owner: harness.owners.agent }));
    const first = copies[0]?.id ?? "";
    await Effect.runPromise(harness.host.rotateSecret({ owner: harness.owners.channel, id: first }));
    expect(harness.storedSecret(harness.owners.channel, first)).not.toBe("");
    // A workflow route passes the limit too, and stops only because this workflow is not there.
    expect(await failure(harness.host.rotateWorkflowSecret({ workflowId: "flow", nodeId: "hook" }))).toBe(
      sourceText("error.workflow.webhookMissing"),
    );
  });

  it("lets a route that has a secret change it while the host is at the limit", async () => {
    const harness = await open();
    const owner = harness.owners.channel;
    harness.storeLiveRoutes(owner, WEBHOOK_ROUTES_LIMIT);
    const [live] = harness.routines.list(owner);
    const before = harness.storedSecret(owner, live?.id ?? "");
    await Effect.runPromise(harness.host.rotateSecret({ owner, id: live?.id ?? "" }));
    expect(harness.storedSecret(owner, live?.id ?? "")).not.toBe(before);
  });
});
