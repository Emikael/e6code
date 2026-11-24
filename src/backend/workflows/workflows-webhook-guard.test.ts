import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { graphOf, note, openWorkflows, trigger, withFields } from "./test-support/real-workflows";

const opened: Awaited<ReturnType<typeof openWorkflows>>[] = [];
afterEach(async () => {
  for (const item of opened.splice(0)) await item.close();
});

async function open() {
  const item = await openWorkflows();
  opened.push(item);
  return item;
}

describe("the workflow write path while central services are off", () => {
  it("refuses a new workflow with a webhook trigger, and stores nothing", async () => {
    const { workflows } = await open();
    await expect(
      Effect.runPromise(workflows.create({ title: "Hook", graph: graphOf(trigger("t", "webhook")) })),
    ).rejects.toThrow();
    expect(await Effect.runPromise(workflows.list())).toEqual([]);
  });

  it("refuses a save that adds, duplicates or reconfigures a webhook trigger, and keeps the stored graph as it was", async () => {
    const { seedHooked, workflows } = await open();
    {
      const id = seedHooked();
      const stored = await Effect.runPromise(workflows.get(id));
      const base = { workflowId: id, baseRevision: stored.revision };
      const copy = withFields(stored.graph.nodes[0], { id: "pasted" });
      const reconfigured = withFields(stored.graph.nodes[0], { fields: { trigger: "webhook", text: "other" } });
      for (const graph of [
        graphOf(...stored.graph.nodes, trigger("fresh", "webhook")),
        graphOf(...stored.graph.nodes, copy),
        graphOf(reconfigured),
      ]) {
        await expect(Effect.runPromise(workflows.saveGraph({ ...base, graph }))).rejects.toThrow();
      }
      const after = await Effect.runPromise(workflows.get(id));
      expect(after.revision).toBe(stored.revision);
      expect(after.graph).toEqual(stored.graph);
    }
  });

  it("allows other edits to a workflow that holds a webhook trigger, keeping that trigger as stored, and removing it", async () => {
    const { seedHooked, workflows } = await open();
    {
      const id = seedHooked();
      const stored = await Effect.runPromise(workflows.get(id));
      const moved = withFields(stored.graph.nodes[0], { at: { x: 50, y: 60 } });
      const saved = await Effect.runPromise(
        workflows.saveGraph({ workflowId: id, baseRevision: stored.revision, graph: graphOf(moved, note("n1")) }),
      );
      expect(saved.ok).toBe(true);
      const after = await Effect.runPromise(workflows.get(id));
      expect(after.graph.nodes.find((node) => node.id === "hook")?.fields).toEqual({
        trigger: "webhook",
        text: "demo",
      });
      const removed = await Effect.runPromise(
        workflows.saveGraph({ workflowId: id, baseRevision: after.revision, graph: graphOf(note("n1")) }),
      );
      expect(removed.ok).toBe(true);
    }
  });

  it("still lets an archive import copy a workflow that holds a webhook trigger", async () => {
    const { workflows } = await open();
    {
      const detail = await Effect.runPromise(
        workflows.createCopy({ title: "Imported", graph: graphOf(trigger("hook", "webhook", { text: "demo" })) }),
      );
      expect(detail.graph.nodes[0]?.fields.trigger).toBe("webhook");
    }
  });
});
