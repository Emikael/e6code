import type { WorkflowDetail, WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { toast } from "@openbot/ui";
import { render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkflowsController } from "./workflows-controller";
import type { WorkflowHost } from "./workflows-port";

const hook = (id: string): WorkflowNode => ({
  id,
  kind: "trigger",
  at: { x: 0, y: 0 },
  fields: { trigger: "webhook" },
});
const note = (id: string, text: string): WorkflowNode => ({ id, kind: "note", at: { x: 10, y: 10 }, fields: { text } });
const graphOf = (...nodes: WorkflowNode[]): WorkflowGraph => ({ nodes, edges: [], strokes: [] });

const DETAIL: WorkflowDetail = {
  summary: { id: "w1", title: "Demo", steps: 1, updatedAt: "2026-11-24T10:00:00.000Z", lastRun: null },
  graph: graphOf(hook("hook")),
  revision: 3,
  triggers: [],
};

function stubHost(saved: WorkflowGraph[], refuse: (graph: WorkflowGraph) => boolean): WorkflowHost {
  const saveGraph = vi.fn(
    async (input: { graph: WorkflowGraph; baseRevision: number }): Promise<{ ok: true; revision: number }> => {
      if (refuse(input.graph)) throw new Error("A webhook trigger is not available in this build.");
      saved.push(input.graph);
      return { ok: true, revision: input.baseRevision + 1 };
    },
  );
  return Object.create({
    workflows: Object.create({
      list: async () => [DETAIL.summary],
      get: async () => DETAIL,
      runs: async () => ({ runs: [], soloSteps: [], nextBefore: null }),
      versions: async () => [],
      saveGraph,
    }),
    onChanged: () => () => undefined,
    places: async () => [],
    channels: async () => [],
    discordServers: async () => [],
    telegramChats: async () => [],
    slackWorkspaces: async () => [],
    agentLevels: async () => null,
    githubSupported: () => false,
    foldersSupported: () => true,
    folders: async () => ({ folders: [], placements: {} }),
    onFoldersChanged: () => () => undefined,
    githubConnector: Object.create({
      onChanged: () => () => undefined,
      status: async () => ({ available: false, state: "disconnected" }),
      repositories: async () => [],
    }),
    hostName: () => undefined,
  });
}

afterEach(() => vi.useRealTimers());

async function opened(host: WorkflowHost) {
  let canvas: ReturnType<typeof createWorkflowsController> | undefined;
  function Probe() {
    canvas = createWorkflowsController(host, undefined, { workflowId: () => "w1", taken: () => undefined });
    return null;
  }
  render(() => <Probe />);
  flush();
  await vi.waitFor(() => expect(canvas?.detail()?.summary.id).toBe("w1"));
  if (!canvas) throw new Error("The controller was not created.");
  return canvas;
}

describe("the workflow canvas when a save is refused", () => {
  it("shows the normal save error for a duplicated webhook node and keeps the other unsaved edits for the next save", async () => {
    const saved: WorkflowGraph[] = [];
    const error = vi.spyOn(toast, "error").mockImplementation(() => "");
    const host = stubHost(saved, (graph) => graph.nodes.some((node) => node.id === "dup"));
    const controller = await opened(host);
    vi.useFakeTimers();

    const withDuplicate = graphOf(hook("hook"), hook("dup"), note("n1", "my note"));
    controller.props.onGraphChange(withDuplicate);
    await vi.advanceTimersByTimeAsync(500);
    expect(error).toHaveBeenCalledTimes(1);
    expect(saved).toEqual([]);

    const moreEdits = graphOf(hook("hook"), hook("dup"), note("n1", "my note, edited again"));
    controller.props.onGraphChange(moreEdits);
    await vi.advanceTimersByTimeAsync(500);
    expect(error).toHaveBeenCalledTimes(2);
    expect(saved).toEqual([]);

    const withoutDuplicate = graphOf(hook("hook"), note("n1", "my note, edited again"));
    controller.props.onGraphChange(withoutDuplicate);
    await vi.advanceTimersByTimeAsync(500);
    expect(saved).toEqual([withoutDuplicate]);
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });
});
