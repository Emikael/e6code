import type { WorkflowNode } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { graphOf, note, openWorkflows, trigger } from "./test-support/real-workflows";

const opened: Awaited<ReturnType<typeof openWorkflows>>[] = [];
afterEach(async () => {
  for (const item of opened.splice(0)) await item.close();
});

async function open() {
  const item = await openWorkflows();
  opened.push(item);
  return item;
}

const output = (target: string): WorkflowNode => ({
  id: "out",
  kind: "output",
  at: { x: 20, y: 20 },
  fields: { target },
});

const CHAT_STEPS: readonly (readonly [string, WorkflowNode])[] = [
  ...["discord", "telegram", "slack"].map((app) => [`a ${app} trigger`, trigger("hidden", app)] as const),
  ...["discord", "telegram", "slack", "channel"].map((target) => [`a ${target} output`, output(target)] as const),
];

const REFUSED = { cause: { code: "refused", message: sourceText("error.app.featureHidden") } };

describe("the workflow write path while the chat bridges are hidden", () => {
  it.each(CHAT_STEPS)("refuses a new workflow with %s, and stores nothing", async (_name, step) => {
    const { workflows } = await open();
    const failure = await Effect.runPromise(Effect.flip(workflows.create({ title: "Chat", graph: graphOf(step) })));
    expect(failure).toMatchObject(REFUSED);
    expect(await Effect.runPromise(workflows.list())).toEqual([]);
  });

  it.each(CHAT_STEPS)("refuses a save that adds %s, and keeps the stored graph", async (_name, step) => {
    const { workflows } = await open();
    const created = await Effect.runPromise(workflows.create({ title: "Notes", graph: graphOf(note("n1")) }));
    const base = { workflowId: created.summary.id, baseRevision: created.revision };
    const failure = await Effect.runPromise(
      Effect.flip(workflows.saveGraph({ ...base, graph: graphOf(note("n1"), step) })),
    );
    expect(failure).toMatchObject(REFUSED);
    const after = await Effect.runPromise(workflows.get(created.summary.id));
    expect(after.revision).toBe(created.revision);
    expect(after.graph).toEqual(created.graph);
  });
});
