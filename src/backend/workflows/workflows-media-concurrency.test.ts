import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openWorkflows, trigger } from "./test-support/real-workflows";

const opened: Awaited<ReturnType<typeof openWorkflows>>[] = [];
afterEach(async () => {
  for (const item of opened.splice(0)) await item.close();
});

const picture = (id: string, model: string): WorkflowNode => ({
  id,
  kind: "image",
  at: { x: 0, y: 0 },
  fields: { model, prompt: `make ${id}` },
});

function fanOut(model: string, count: number): WorkflowGraph {
  const nodes = Array.from({ length: count }, (_, index) => picture(`pic${index}`, model));
  const edges: WorkflowEdge[] = nodes.map((node) => ({ id: `e-${node.id}`, from: "t", to: node.id, type: "text" }));
  return { nodes: [trigger("t", "manual"), ...nodes], edges, strokes: [] };
}

/** Runs one workflow whose steps all wait for a gate, and reports the most that were being made at the same time. */
async function mostAtOnce(model: string, provider: string, count: number, expected: number): Promise<number> {
  let making = 0;
  let most = 0;
  let open: () => void = () => undefined;
  const gate = new Promise<void>((done) => {
    open = done;
  });
  const item = await openWorkflows({
    generateMedia: () =>
      Effect.promise(async () => {
        making += 1;
        most = Math.max(most, making);
        await gate;
        making -= 1;
        return "made";
      }),
    mediaCatalog: () =>
      Effect.succeed({
        models: provider === "codex" ? [] : [catalogEntry(model, provider)],
      }),
  });
  opened.push(item);
  const stored = item.store.create({ title: "Many pictures", graph: fanOut(model, count) }, new Date());
  await Effect.runPromise(item.workflows.startRun({ workflowId: stored.summary.id, requestId: `run-${model}` }));
  await vi.waitFor(() => expect(most).toBeGreaterThanOrEqual(Math.min(count, expected)));
  // More sweeps must not start more than the limit lets through.
  for (let again = 0; again < 3; again += 1) await Effect.runPromise(item.workflows.sweep());
  const reached = most;
  open();
  await Effect.runPromise(item.workflows.sweep());
  return reached;
}

function catalogEntry(id: string, provider: string) {
  return {
    id,
    provider: provider === "higgsfield" ? ("higgsfield" as const) : ("sunra" as const),
    providerModel: id.split("-").slice(1).join("-"),
    name: id,
    maker: "Maker",
    kinds: ["image" as const],
    aspects: ["1:1" as const],
    durations: [],
    resolutions: ["1K"],
    transparent: false,
  };
}

describe("how many pictures a workflow makes at once", () => {
  it("lets four steps of Sunra run together, as before", async () => {
    expect(await mostAtOnce("sunra-flux", "sunra", 6, 4)).toBe(4);
  });

  it("lets four steps of Higgsfield run together, as before", async () => {
    expect(await mostAtOnce("higgsfield-soul", "higgsfield", 6, 4)).toBe(4);
  });

  it("keeps two at once for the subscription providers that are not these services", async () => {
    expect(await mostAtOnce("gpt-image", "codex", 5, 2)).toBe(2);
  });
});
