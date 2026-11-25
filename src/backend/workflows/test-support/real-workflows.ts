import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { runCauseEffect } from "../../effect-boundary";
import { OpenBotDatabase } from "../../openbot-database";
import { WorkflowGitHubStore } from "../workflow-github-store";
import { WorkflowRunStore } from "../workflow-run-store";
import { WorkflowStore } from "../workflow-store";
import { createWorkflows, type WorkflowsDependencies } from "../workflows";

export const trigger = (id: string, kind: string, extra: Record<string, string> = {}): WorkflowNode => ({
  id,
  kind: "trigger",
  at: { x: 0, y: 0 },
  fields: { trigger: kind, ...extra },
});
export const note = (id: string): WorkflowNode => ({ id, kind: "note", at: { x: 10, y: 10 }, fields: { text: id } });
export const graphOf = (...nodes: WorkflowNode[]): WorkflowGraph => ({ nodes, edges: [], strokes: [] });

export function withFields(base: WorkflowNode | undefined, change: Partial<WorkflowNode>): WorkflowNode {
  if (!base) throw new Error("The stored workflow has no first node.");
  return { ...base, ...change };
}

/** The real Workflows service over a real database in a temporary folder; the rest of its dependencies do nothing. */
export async function openWorkflows(extra: Partial<WorkflowsDependencies> = {}) {
  const root = await mkdtemp(join(tmpdir(), "openbot-workflows-"));
  const database = new OpenBotDatabase(root);
  await runCauseEffect(database.initialize());
  const store = new WorkflowStore({ database });
  const runs = new WorkflowRunStore({ database });
  const dependencies: WorkflowsDependencies = Object.create({
    store,
    runs,
    github: new WorkflowGitHubStore({ database }),
    githubApp: () => null,
    timezone: () => "UTC",
    changed: () => undefined,
    rearm: () => undefined,
    notify: () => undefined,
    connectionOn: () => false,
    ...extra,
  });
  const workflows = await Effect.runPromise(createWorkflows(dependencies));
  return {
    store,
    runs,
    workflows,
    /** The same stores under a second Workflows service, as after the app was restarted. */
    restart: () => Effect.runPromise(createWorkflows(dependencies)),
    /** Writes a webhook trigger straight into the store, as an older build would have saved it. */
    seedHooked: () =>
      store.create({ title: "Old hook flow", graph: graphOf(trigger("hook", "webhook", { text: "demo" })) }, new Date())
        .summary.id,
    close: async () => {
      database.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}
