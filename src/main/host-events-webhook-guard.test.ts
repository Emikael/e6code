import type { SaveEventRoutineInput } from "@openbot/contracts/ipc-events";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { HostEventsService } from "./host-events-service";
import { webhookRoutineRefusal, webhookSecretRefusal } from "./host-events-webhook-guard";

const REFUSED = /not available in this build/iu;
const stored = (active: boolean) => ({ trigger: { kind: "webhook" as const }, active });

describe("the webhook routine write rule while central services are off", () => {
  it("refuses to resume a paused webhook routine, whatever else the save changes", () => {
    expect(webhookRoutineRefusal(stored(false), { trigger: { kind: "webhook" }, active: true }, false)).toMatch(
      REFUSED,
    );
  });

  it("allows pausing, and saving a routine that stays paused or stays active as it was", () => {
    expect(webhookRoutineRefusal(stored(true), { trigger: { kind: "webhook" }, active: false }, false)).toBeNull();
    expect(webhookRoutineRefusal(stored(false), { trigger: { kind: "webhook" }, active: false }, false)).toBeNull();
    expect(webhookRoutineRefusal(stored(true), { trigger: { kind: "webhook" }, active: true }, false)).toBeNull();
  });

  it("refuses a new webhook routine and the conversion of a schedule routine into one, paused or not", () => {
    expect(webhookRoutineRefusal(null, { trigger: { kind: "webhook" }, active: false }, false)).toMatch(REFUSED);
    expect(webhookRoutineRefusal(null, { trigger: { kind: "webhook" }, active: true }, false)).toMatch(REFUSED);
    const schedule = { trigger: { kind: "schedule" as const }, active: true };
    expect(webhookRoutineRefusal(schedule, { trigger: { kind: "webhook" }, active: true }, false)).toMatch(REFUSED);
  });

  it("never touches a schedule routine, and refuses nothing when central services are available", () => {
    expect(webhookRoutineRefusal(null, { trigger: { kind: "schedule" }, active: true }, false)).toBeNull();
    expect(webhookRoutineRefusal(stored(false), { trigger: { kind: "webhook" }, active: true }, true)).toBeNull();
  });
});

describe("HostEventsService.saveRoutine while central services are off", () => {
  function service(existing: { trigger: { kind: "webhook" | "schedule" }; active: boolean } | null) {
    const save = vi.fn();
    const routines = Object.create({
      ownerExists: () => true,
      get: () => existing,
      save,
      routes: Object.create({ list: () => [] }),
    });
    const options: ConstructorParameters<typeof HostEventsService>[0] = Object.create({
      routines,
      accountPrincipal: () => null,
      cipher: Object.create({}),
      relay: Object.create({ connected: () => false }),
    });
    return { host: new HostEventsService(options), save };
  }

  async function refusal(effect: ReturnType<HostEventsService["saveRoutine"]>): Promise<string> {
    const failure = await Effect.runPromise(Effect.flip(effect));
    const cause = failure.cause;
    return cause instanceof Error ? cause.message : String(cause);
  }

  const input = (active: boolean): SaveEventRoutineInput => ({
    id: "r1",
    owner: { kind: "agent", id: "agent-1" },
    name: "Hook",
    instruction: "Do it",
    active,
    timezone: "UTC",
    trigger: { kind: "webhook", eventType: null, filters: [] },
  });

  it("refuses to resume a paused webhook routine before writing anything", async () => {
    const { host, save } = service({ trigger: { kind: "webhook" }, active: false });
    expect(await refusal(host.saveRoutine(input(true)))).toMatch(REFUSED);
    expect(save).not.toHaveBeenCalled();
  });

  it("refuses to create a webhook routine before writing anything", async () => {
    const { host, save } = service(null);
    const { id: _existing, ...created } = input(false);
    expect(await refusal(host.saveRoutine(created))).toMatch(REFUSED);
    expect(save).not.toHaveBeenCalled();
  });

  it("lets a pause reach the store", async () => {
    const { host, save } = service({ trigger: { kind: "webhook" }, active: true });
    await Effect.runPromise(host.saveRoutine(input(false))).catch(() => undefined);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("webhook secrets while central services are off", () => {
  it("refuses every secret write, and nothing while they are on", () => {
    expect(webhookSecretRefusal(false)).toMatch(REFUSED);
    expect(webhookSecretRefusal(true)).toBeNull();
  });

  function secretService() {
    const spies = {
      routeRotate: vi.fn(),
      workflowRotate: vi.fn(),
      hasWorkflowRoute: vi.fn(() => true),
      list: vi.fn(() => []),
      getRoutine: vi.fn(() => ({ trigger: { kind: "webhook" }, active: false })),
      keySave: vi.fn(),
      encrypt: vi.fn(() => "ciphertext"),
      changed: vi.fn(),
    };
    const routes = Object.create({
      rotateSecret: spies.routeRotate,
      rotateWorkflowSecret: spies.workflowRotate,
      hasWorkflowRoute: spies.hasWorkflowRoute,
      list: spies.list,
    });
    const routines = Object.create({ ownerExists: () => true, get: spies.getRoutine, routes });
    const options: ConstructorParameters<typeof HostEventsService>[0] = Object.create({
      routines,
      accountPrincipal: () => null,
      cipher: Object.create({ encrypt: spies.encrypt }),
      relay: Object.create({ connected: () => false }),
      agentKeys: Object.create({ save: spies.keySave, has: () => false }),
      workflows: Object.create({ changed: spies.changed }),
    });
    return { host: new HostEventsService(options), spies };
  }

  const owner = { kind: "agent" as const, id: "agent-1" };
  const ref = { owner, id: "r1" };

  async function refusal<A, E>(effect: Effect.Effect<A, E>): Promise<string> {
    const failure = await Effect.runPromise(Effect.flip(effect));
    const cause = typeof failure === "object" && failure !== null && "cause" in failure ? failure.cause : failure;
    return cause instanceof Error ? cause.message : String(cause);
  }

  it("refuses to rotate, set or hand over a routine's secret, and stores nothing", async () => {
    const { host, spies } = secretService();
    expect(await refusal(host.rotateSecret(ref))).toMatch(REFUSED);
    expect(await refusal(host.giveSecretToAgent(ref))).toMatch(REFUSED);
    expect(await refusal(host.setSecret({ ...ref, secret: "a".repeat(40) }))).toMatch(REFUSED);
    expect(spies.routeRotate).not.toHaveBeenCalled();
    expect(spies.keySave).not.toHaveBeenCalled();
    expect(spies.encrypt).not.toHaveBeenCalled();
  });

  it("refuses to create or rotate a workflow trigger's secret, and stores nothing", async () => {
    const { host, spies } = secretService();
    expect(await refusal(host.rotateWorkflowSecret({ workflowId: "w1", nodeId: "hook" }))).toMatch(REFUSED);
    expect(spies.workflowRotate).not.toHaveBeenCalled();
    expect(spies.encrypt).not.toHaveBeenCalled();
    expect(spies.changed).not.toHaveBeenCalled();
  });
});
