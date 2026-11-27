import type { EventRoutineOwner, SaveEventRoutineInput } from "@openbot/contracts/ipc-events";
import { WEBHOOK_ROUTES_LIMIT } from "@openbot/contracts/signal-protocol/webhook-route";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { openWebhookRoutines } from "./test-support/webhook-routines-harness";

type Harness = Awaited<ReturnType<typeof openWebhookRoutines>>;

const opened: Harness[] = [];
afterEach(async () => {
  for (const item of opened.splice(0)) await item.close();
});

async function open() {
  const item = await openWebhookRoutines();
  opened.push(item);
  return item;
}

const UNAVAILABLE = sourceText("error.backend.webhookUnavailable");

const brought = (owner: EventRoutineOwner, active = true) => ({
  owner,
  name: "Breaking news",
  instruction: "Write a short item.",
  active,
  timezone: "Europe/Warsaw",
  trigger: {
    kind: "webhook" as const,
    eventType: "news.breaking",
    filters: [{ pointer: "/priority", value: "high" }],
  },
  limitPolicy: "skip" as const,
  missedPolicy: "run-once" as const,
});

async function failure(effect: Effect.Effect<unknown, { readonly cause: unknown }>): Promise<string> {
  const { cause } = await Effect.runPromise(Effect.flip(effect));
  return cause instanceof Error ? cause.message : String(cause);
}

function relayCalls({ relay }: Harness) {
  return [relay.setEnabled, relay.refresh, relay.ensureHost, relay.registerRoute, relay.revokeRoute].flatMap(
    (spy) => spy.mock.calls,
  );
}

async function restore(harness: Harness, owner: EventRoutineOwner, active = true) {
  return (await Effect.runPromise(harness.host.restoreWebhookRoutine(brought(owner, active)))).routine;
}

describe.each(["agent", "channel"] as const)(
  "a webhook routine of a %s that a transfer brings, while online services are off",
  (kind) => {
    it("is kept with its instruction and every setting, with no address", async () => {
      const harness = await open();
      const owner = harness.owners[kind];
      const result = await Effect.runPromise(harness.host.restoreWebhookRoutine(brought(owner)));
      const { trigger, ...settings } = brought(owner);
      expect(result.inert).toBe(true);
      expect(result.secret).toBeNull();
      const kept = {
        ...settings,
        trigger: { kind: "webhook", url: null, eventType: trigger.eventType, filters: trigger.filters },
      };
      expect(result.routine).toMatchObject(kept);
      expect(await Effect.runPromise(harness.host.listRoutines({ owner }))).toEqual([expect.objectContaining(kept)]);
    });

    it("makes and stores no secret, and sends nothing to the relay", async () => {
      const harness = await open();
      const owner = harness.owners[kind];
      const routine = await restore(harness, owner);
      expect(harness.storedSecret(owner, routine.id)).toBe("");
      expect(harness.cipher.encrypt).not.toHaveBeenCalled();
      expect(relayCalls(harness)).toEqual([]);
    });

    it("gets no address from a later route sync, which registers nothing for it", async () => {
      const harness = await open();
      const owner = harness.owners[kind];
      const routine = await restore(harness, owner);
      await Effect.runPromise(harness.host.syncRoutes({ all: true }));
      expect(harness.relay.ensureHost).not.toHaveBeenCalled();
      expect(harness.relay.registerRoute).not.toHaveBeenCalled();
      expect(harness.relay.setEnabled.mock.calls).toEqual([[false]]);
      expect(harness.routines.get(owner, routine.id)?.trigger).toMatchObject({ url: null });
    });

    it("starts no run from a delivery signed with the empty key", async () => {
      const harness = await open();
      const owner = harness.owners[kind];
      const routine = await restore(harness, owner);
      const answer = await Effect.runPromise(harness.host.receive(harness.delivery(owner, routine.id, "")));
      expect(answer).toEqual({ status: 404 });
      expect(harness.runRequests).not.toHaveBeenCalled();
      expect(harness.cipher.decrypt).not.toHaveBeenCalled();
    });

    it("refuses a test event with today's message, and starts no run", async () => {
      const harness = await open();
      const owner = harness.owners[kind];
      const routine = await restore(harness, owner);
      expect(await failure(harness.host.sendTestEvent({ owner, id: routine.id }))).toBe(UNAVAILABLE);
      expect(harness.runRequests).not.toHaveBeenCalled();
      expect(harness.cipher.decrypt).not.toHaveBeenCalled();
    });

    it("can be paused, stays without a secret or an address, and deleting it sends nothing", async () => {
      const harness = await open();
      const owner = harness.owners[kind];
      const routine = await restore(harness, owner);
      const paused = await Effect.runPromise(harness.host.saveRoutine({ ...brought(owner, false), id: routine.id }));
      expect(paused.secret).toBeNull();
      expect(paused.routine).toMatchObject({ active: false, trigger: { url: null } });
      expect(harness.storedSecret(owner, routine.id)).toBe("");
      expect(harness.relay.registerRoute).not.toHaveBeenCalled();
      await Effect.runPromise(harness.host.deleteRoutine({ owner, id: routine.id }));
      await Effect.runPromise(harness.host.syncRoutes({ all: true }));
      expect(harness.routines.list(owner)).toEqual([]);
      expect(harness.routines.routes.pendingRevocations()).toEqual([]);
      expect(harness.relay.revokeRoute).not.toHaveBeenCalled();
      expect(harness.relay.registerRoute).not.toHaveBeenCalled();
      expect(harness.cipher.encrypt).not.toHaveBeenCalled();
    });

    it("cannot be turned into a working webhook: resuming and every secret change are refused", async () => {
      const harness = await open();
      const owner = harness.owners[kind];
      const routine = await restore(harness, owner, false);
      const ref = { owner, id: routine.id };
      expect(await failure(harness.host.saveRoutine({ ...brought(owner, true), id: routine.id }))).toBe(UNAVAILABLE);
      expect(await failure(harness.host.rotateSecret(ref))).toBe(UNAVAILABLE);
      expect(await failure(harness.host.setSecret({ ...ref, secret: "sender-secret-0123456789" }))).toBe(UNAVAILABLE);
      expect(await failure(harness.host.giveSecretToAgent(ref))).toBe(UNAVAILABLE);
      expect(harness.routines.get(owner, routine.id)).toMatchObject({ active: false, trigger: { url: null } });
      expect(harness.storedSecret(owner, routine.id)).toBe("");
      expect(harness.cipher.encrypt).not.toHaveBeenCalled();
      expect(harness.relay.registerRoute).not.toHaveBeenCalled();
    });
  },
);

describe("what the transfer path does not open while online services are off", () => {
  it("still refuses a new webhook routine, and a schedule routine turned into one, with today's message", async () => {
    const harness = await open();
    const owner = harness.owners.agent;
    expect(await failure(harness.host.saveRoutine(brought(owner)))).toBe(UNAVAILABLE);
    expect(await failure(harness.host.saveRoutine(brought(owner, false)))).toBe(UNAVAILABLE);
    expect(harness.routines.list(owner)).toEqual([]);
    const { routine } = await Effect.runPromise(
      harness.host.saveRoutine({
        ...brought(owner),
        trigger: { kind: "schedule", schedule: { kind: "daily", time: "09:00" } },
      }),
    );
    expect(await failure(harness.host.saveRoutine({ ...brought(owner), id: routine.id }))).toBe(UNAVAILABLE);
    expect(harness.routines.get(owner, routine.id)?.trigger.kind).toBe("schedule");
  });

  it("only ever adds a routine: an id that comes with the input changes no stored routine", async () => {
    const harness = await open();
    const owner = harness.owners.agent;
    const { routine: stored } = await Effect.runPromise(
      harness.host.saveRoutine({
        ...brought(owner),
        name: "Daily",
        trigger: { kind: "schedule", schedule: { kind: "daily", time: "09:00" } },
      }),
    );
    const withId: SaveEventRoutineInput & { trigger: ReturnType<typeof brought>["trigger"] } = {
      ...brought(owner),
      id: stored.id,
    };
    const { routine } = await Effect.runPromise(harness.host.restoreWebhookRoutine(withId));
    expect(routine.id).not.toBe(stored.id);
    expect(harness.routines.get(owner, stored.id)).toMatchObject({ name: "Daily", trigger: { kind: "schedule" } });
  });

  it("needs an owner that exists", async () => {
    const harness = await open();
    const missing = { kind: "agent" as const, id: "nobody" };
    expect(await failure(harness.host.restoreWebhookRoutine(brought(missing)))).toBe(
      sourceText("error.storage.agentMissing"),
    );
  });

  it("keeps a copy on a host whose live routes are at the limit", async () => {
    const harness = await open();
    harness.storeLiveRoutes(harness.owners.channel, WEBHOOK_ROUTES_LIMIT);
    expect(harness.routines.routes.list()).toHaveLength(WEBHOOK_ROUTES_LIMIT);
    const copy = await restore(harness, harness.owners.agent);
    expect(harness.routines.get(harness.owners.agent, copy.id)).toMatchObject({ instruction: "Write a short item." });
    expect(harness.storedSecret(harness.owners.agent, copy.id)).toBe("");
  });

  it("counts no copy against the limit, however many were kept before", async () => {
    const harness = await open();
    for (let index = 0; index < WEBHOOK_ROUTES_LIMIT; index += 1) await restore(harness, harness.owners.channel);
    const one = await restore(harness, harness.owners.agent);
    expect(harness.routines.routes.list()).toHaveLength(WEBHOOK_ROUTES_LIMIT + 1);
    expect(harness.routines.get(harness.owners.agent, one.id)).not.toBeNull();
  });

  it("leaves a stored webhook route that has a secret in the route sync", async () => {
    const harness = await open();
    const owner = harness.owners.agent;
    const kept = await restore(harness, owner);
    const older = harness.routines.save(owner, undefined, {
      ...brought(owner),
      name: "Older webhook",
      trigger: { ...brought(owner).trigger, secretCiphertext: "c3RvcmVk" },
    });
    await Effect.runPromise(harness.host.syncRoutes({ all: true }));
    const olderRoute = older.trigger.kind === "webhook" ? older.trigger.routeId : "";
    expect(harness.relay.registerRoute.mock.calls).toEqual([[olderRoute]]);
    expect(harness.routines.get(owner, older.id)?.trigger).toMatchObject({ url: expect.stringContaining(olderRoute) });
    expect(harness.routines.get(owner, kept.id)?.trigger).toMatchObject({ url: null });
  });
});
