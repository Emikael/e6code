import type { WorkflowNode } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { graphOf, note, openWorkflows, trigger } from "./test-support/real-workflows";

const opened: Awaited<ReturnType<typeof openWorkflows>>[] = [];
afterEach(async () => {
  for (const item of opened.splice(0)) await item.close();
});

const generateMedia = vi.fn(() => Effect.succeed("never"));

async function open() {
  generateMedia.mockClear();
  const item = await openWorkflows({ generateMedia });
  opened.push(item);
  return item;
}

const picture = (id: string, model: string | undefined, extra: Record<string, string> = {}): WorkflowNode => ({
  id,
  kind: "image",
  at: { x: 0, y: 0 },
  fields: { ...(model === undefined ? {} : { model }), prompt: "a cat", ...extra },
});

const UNAVAILABLE = /credit/iu;

/** The text of the refusal that a write ended with, or an empty text when it was not refused. */
async function refusal<A>(write: Effect.Effect<A, { readonly cause: unknown }>): Promise<string> {
  const failure = await Effect.runPromise(Effect.flip(write).pipe(Effect.timeoutOption("2 seconds")));
  if (failure._tag === "None") return "";
  return failure.value.cause instanceof Error ? failure.value.cause.message : "";
}

describe("the workflow write path and credit steps", () => {
  it("refuses a new workflow with a credit step, and stores nothing", async () => {
    const { workflows } = await open();
    expect(
      await refusal(workflows.create({ title: "Pics", graph: graphOf(picture("pic", "openbot-seedream")) })),
    ).toMatch(UNAVAILABLE);
    expect(await Effect.runPromise(workflows.list())).toEqual([]);
  });

  it("refuses a save that adds or reconfigures one, and keeps the stored graph as it was", async () => {
    const { store, workflows } = await open();
    const stored = store.create(
      { title: "Old pics", graph: graphOf(trigger("t", "manual"), picture("pic", "openbot-seedream")) },
      new Date(),
    );
    const before = await Effect.runPromise(workflows.get(stored.summary.id));
    const base = { workflowId: before.summary.id, baseRevision: before.revision };
    for (const graph of [
      graphOf(...before.graph.nodes, picture("fresh", "openbot-veo")),
      graphOf(trigger("t", "manual"), picture("pic", "openbot-seedream", { prompt: "a dog" })),
    ]) {
      expect(await refusal(workflows.saveGraph({ ...base, graph }))).toMatch(UNAVAILABLE);
    }
    const after = await Effect.runPromise(workflows.get(before.summary.id));
    expect(after.revision).toBe(before.revision);
    expect(after.graph).toEqual(before.graph);
  });

  it("still saves other edits of a workflow that holds one, with the stored step unchanged, and lets it be removed", async () => {
    const { store, workflows } = await open();
    const stored = store.create(
      { title: "Old pics", graph: graphOf(trigger("t", "manual"), picture("pic", "openbot-seedream")) },
      new Date(),
    );
    const before = await Effect.runPromise(workflows.get(stored.summary.id));
    const kept = before.graph.nodes.find((node) => node.id === "pic");
    const saved = await Effect.runPromise(
      workflows.saveGraph({
        workflowId: before.summary.id,
        baseRevision: before.revision,
        graph: graphOf(...before.graph.nodes, note("n1")),
      }),
    );
    expect(saved.ok).toBe(true);
    const after = await Effect.runPromise(workflows.get(before.summary.id));
    expect(after.graph.nodes.find((node) => node.id === "pic")).toEqual(kept);
    const removed = await Effect.runPromise(
      workflows.saveGraph({
        workflowId: before.summary.id,
        baseRevision: after.revision,
        graph: graphOf(trigger("t", "manual"), note("n1")),
      }),
    );
    expect(removed.ok).toBe(true);
  });
});

async function stepsOf(item: Awaited<ReturnType<typeof open>>, runId: string) {
  await Effect.runPromise(item.workflows.sweep());
  return item.runs.steps(runId);
}

describe("a stored credit step that is run", () => {
  it("fails as unavailable, and nothing is generated", async () => {
    const item = await open();
    const stored = item.store.create(
      { title: "Old pics", graph: graphOf(trigger("t", "manual"), picture("pic", "openbot-seedream")) },
      new Date(),
    );
    const run = await Effect.runPromise(item.workflows.startRun({ workflowId: stored.summary.id, requestId: "req-1" }));
    const steps = await stepsOf(item, run.run.id);
    const ended = steps.find((step) => step.nodeId === "pic");
    expect(ended?.status).toBe("failed");
    expect(ended?.error).toMatch(UNAVAILABLE);
    expect(ended?.error).not.toMatch(/sign in/iu);
    expect(generateMedia).not.toHaveBeenCalled();
  });

  it("fails as unavailable when a restart finds it running, and is not resumed", async () => {
    const item = await open();
    const stored = item.store.create(
      { title: "Old pics", graph: graphOf(trigger("t", "manual"), picture("pic", "openbot-seedream")) },
      new Date(),
    );
    const graph = (await Effect.runPromise(item.workflows.get(stored.summary.id))).graph;
    const { run } = item.runs.startRun({
      workflowId: stored.summary.id,
      triggerNodeId: "t",
      fromNodeId: null,
      source: "manual",
      scheduledFor: null,
      idempotencyKey: "seeded",
      revision: 1,
      graph,
      payload: null,
    });
    const step = item.runs.addStep({
      workflowId: stored.summary.id,
      runId: run.id,
      nodeId: "pic",
      kind: "image",
      requestId: "seeded-step",
      agentId: null,
      status: "running",
      input: "",
    });
    const restarted = await item.restart();
    await Effect.runPromise(restarted.sweep());
    const after = item.runs.step(step.id);
    expect(after?.status).toBe("failed");
    expect(after?.error).toMatch(UNAVAILABLE);
    expect(generateMedia).not.toHaveBeenCalled();
  });
});

describe("a credit step that was running when the step changed", () => {
  it("is classified from the settings recorded on the step: a node switched to another service since still ends as unavailable", async () => {
    const item = await open();
    const stored = item.store.create(
      { title: "Old pics", graph: graphOf(trigger("t", "manual"), picture("pic", "sunra-flux")) },
      new Date(),
    );
    // A solo step: it has no run, so the current node is the only graph there is, and it names Sunra now.
    const step = item.runs.addStep({
      workflowId: stored.summary.id,
      runId: null,
      nodeId: "pic",
      kind: "image",
      requestId: "solo-step",
      agentId: null,
      status: "running",
      input: "",
      settings: { model: "openbot-seedream", prompt: "a cat" },
    });
    const restarted = await item.restart();
    await Effect.runPromise(restarted.sweep());
    const after = item.runs.step(step.id);
    expect(after?.status).toBe("failed");
    expect(after?.error).toMatch(UNAVAILABLE);
    expect(generateMedia).not.toHaveBeenCalled();
  });

  it("still ends as interrupted when the recorded step was of another service", async () => {
    const item = await open();
    const stored = item.store.create(
      { title: "Pics", graph: graphOf(trigger("t", "manual"), picture("pic", "openbot-seedream")) },
      new Date(),
    );
    const step = item.runs.addStep({
      workflowId: stored.summary.id,
      runId: null,
      nodeId: "pic",
      kind: "image",
      requestId: "solo-step-2",
      agentId: null,
      status: "running",
      input: "",
      settings: { model: "sunra-flux", prompt: "a cat" },
    });
    const restarted = await item.restart();
    await Effect.runPromise(restarted.sweep());
    const after = item.runs.step(step.id);
    expect(after?.status).toBe("failed");
    expect(after?.error).not.toMatch(UNAVAILABLE);
  });
});
