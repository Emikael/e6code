import type { WorkflowDetail, WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { handleWorkflowTool, type WorkflowTools } from "./workflow-tools";

const OFF = { centralServicesAvailable: false };
const ON = { centralServicesAvailable: true };

function trigger(id: string, kind: string): WorkflowNode {
  return { id, kind: "trigger", at: { x: 0, y: 0 }, fields: { trigger: kind } };
}

function graphOf(...nodes: WorkflowNode[]): WorkflowGraph {
  return { nodes, edges: [], strokes: [] };
}

function detailOf(graph: WorkflowGraph): WorkflowDetail {
  return {
    summary: {
      id: "w1",
      title: "Demo",
      steps: graph.nodes.length,
      updatedAt: "2026-11-24T10:00:00.000Z",
      lastRun: null,
    },
    graph,
    revision: 3,
    triggers: [],
  };
}

function store(graph: WorkflowGraph) {
  const saveGraph = vi.fn((input: { graph: WorkflowGraph }) =>
    Effect.succeed({ ok: true as const, revision: 4, graph: input.graph }),
  );
  const create = vi.fn(() => Effect.succeed({ ...detailOf(graphOf()), revision: 1 }));
  const rename = vi.fn(() => Effect.succeed(undefined));
  const tools: WorkflowTools = Object.create({
    get: () => Effect.succeed(detailOf(graph)),
    saveGraph,
    create,
    rename,
  });
  return { tools, saveGraph, create };
}

async function edit(
  args: unknown,
  graph: WorkflowGraph,
  options: { centralServicesAvailable: boolean },
): Promise<{ failure: string | null; saved: ReturnType<typeof store>; savedGraph: WorkflowGraph | null }> {
  const saved = store(graph);
  const outcome = await Effect.runPromise(
    handleWorkflowTool(
      "edit_workflow",
      args,
      saved.tools,
      "agent-1",
      "call-1",
      new Set(["agent-1"]),
      () => Effect.succeed(true),
      options,
    ).pipe(
      Effect.catch((error) =>
        Effect.succeed({ success: false, contentItems: [{ type: "inputText", text: String(error) }] }),
      ),
    ),
  );
  const text = JSON.stringify(outcome);
  const call = saved.saveGraph.mock.calls[0]?.[0];
  return { failure: outcome?.success === false ? text : null, saved, savedGraph: call?.graph ?? null };
}

describe("edit_workflow while central services are off", () => {
  it("refuses a new workflow that starts with a webhook trigger, and creates nothing", async () => {
    const result = await edit(
      { title: "Hook flow", ops: [{ op: "add", kind: "trigger", fields: { trigger: "webhook" } }] },
      graphOf(),
      OFF,
    );
    expect(result.failure).toMatch(/not available in this build/iu);
    expect(result.saved.create).not.toHaveBeenCalled();
  });

  it("refuses to add a webhook trigger to a workflow, and saves nothing", async () => {
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "add", kind: "trigger", fields: { trigger: "webhook" } }] },
      graphOf(trigger("t1", "manual")),
      OFF,
    );
    expect(result.failure).toMatch(/not available in this build/iu);
    expect(result.saved.saveGraph).not.toHaveBeenCalled();
  });

  it("refuses to turn an existing trigger into a webhook trigger, and saves nothing", async () => {
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "update", node: "t1", fields: { trigger: "webhook" } }] },
      graphOf(trigger("t1", "manual")),
      OFF,
    );
    expect(result.failure).toMatch(/not available in this build/iu);
    expect(result.saved.saveGraph).not.toHaveBeenCalled();
  });

  it("refuses to change the configuration of a stored webhook trigger, with the same rule as the shared write path", async () => {
    const stored = { ...trigger("hook", "webhook"), fields: { trigger: "webhook", text: "demo" } };
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "update", node: "hook", fields: { text: "other" } }] },
      graphOf(stored),
      OFF,
    );
    expect(result.failure).toMatch(/not available in this build/iu);
    expect(result.saved.saveGraph).not.toHaveBeenCalled();
  });

  it("still allows a schedule or manual trigger", async () => {
    const result = await edit(
      { title: "Timed", ops: [{ op: "add", kind: "trigger", fields: { trigger: "schedule" } }] },
      graphOf(),
      OFF,
    );
    expect(result.failure).toBeNull();
    expect(result.saved.create).toHaveBeenCalledTimes(1);
  });

  it("allows other edits to a workflow that already holds a webhook trigger, and keeps that trigger exactly as stored", async () => {
    const stored = { ...trigger("hook", "webhook"), fields: { trigger: "webhook", event: "demo" } };
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "add", kind: "output", fields: { target: "notify" }, from: "hook" }] },
      graphOf(stored),
      OFF,
    );
    expect(result.failure).toBeNull();
    expect(result.saved.saveGraph).toHaveBeenCalledTimes(1);
    expect(result.savedGraph?.nodes.find((node) => node.id === "hook")).toEqual(stored);
    expect(result.savedGraph?.nodes).toHaveLength(2);
  });

  it("allows moving or renaming around an existing webhook trigger without rewriting it", async () => {
    const stored = trigger("hook", "webhook");
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "move", node: "hook", at: { x: 40, y: 40 } }] },
      graphOf(stored),
      OFF,
    );
    expect(result.failure).toBeNull();
    expect(result.savedGraph?.nodes.find((node) => node.id === "hook")?.fields).toEqual(stored.fields);
  });
});

describe("edit_workflow while central services are available", () => {
  it("still lets an agent add a webhook trigger", async () => {
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "add", kind: "trigger", fields: { trigger: "webhook" } }] },
      graphOf(trigger("t1", "manual")),
      ON,
    );
    expect(result.failure).toBeNull();
    expect(result.saved.saveGraph).toHaveBeenCalledTimes(1);
  });
});

describe("edit_workflow and credit steps", () => {
  const picture = (id: string, model: string, extra: Record<string, string> = {}): WorkflowNode => ({
    id,
    kind: "image",
    at: { x: 0, y: 0 },
    fields: { model, prompt: "a cat", ...extra },
  });

  it.each([OFF, ON])(
    "refuses a new workflow that starts with a credit step, and creates nothing (%o)",
    async (options) => {
      const result = await edit(
        { title: "Pics", ops: [{ op: "add", kind: "image", fields: { model: "openbot-seedream", prompt: "a cat" } }] },
        graphOf(),
        options,
      );
      expect(result.failure).toMatch(/credit/iu);
      expect(result.saved.create).not.toHaveBeenCalled();
    },
  );

  it.each([OFF, ON])("refuses to add a credit step to a workflow, and saves nothing (%o)", async (options) => {
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "add", kind: "image", fields: { model: "openbot-veo", prompt: "x" } }] },
      graphOf(trigger("t1", "manual")),
      options,
    );
    expect(result.failure).toMatch(/credit/iu);
    expect(result.saved.saveGraph).not.toHaveBeenCalled();
  });

  it("refuses to switch a step to a credit model", async () => {
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "update", node: "pic", fields: { model: "openbot-veo" } }] },
      graphOf(picture("pic", "sunra-flux")),
      OFF,
    );
    expect(result.failure).toMatch(/credit/iu);
    expect(result.saved.saveGraph).not.toHaveBeenCalled();
  });

  it("allows other edits to a workflow that already holds a credit step, keeping it exactly as stored", async () => {
    const stored = picture("pic", "openbot-seedream");
    const result = await edit(
      { workflowId: "w1", ops: [{ op: "add", kind: "output", fields: { target: "notify" }, from: "pic" }] },
      graphOf(stored),
      OFF,
    );
    expect(result.failure).toBeNull();
    expect(result.savedGraph?.nodes.find((node) => node.id === "pic")).toEqual(stored);
  });

  it("allows moving a stored credit step, switching it to another service, and removing it", async () => {
    const stored = picture("pic", "openbot-seedream");
    const moved = await edit(
      { workflowId: "w1", ops: [{ op: "move", node: "pic", at: { x: 40, y: 40 } }] },
      graphOf(stored),
      OFF,
    );
    expect(moved.failure).toBeNull();
    const switched = await edit(
      { workflowId: "w1", ops: [{ op: "update", node: "pic", fields: { model: "sunra-flux" } }] },
      graphOf(stored),
      OFF,
    );
    expect(switched.failure).toBeNull();
    const removed = await edit({ workflowId: "w1", ops: [{ op: "remove", node: "pic" }] }, graphOf(stored), OFF);
    expect(removed.failure).toBeNull();
  });
});
