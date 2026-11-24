import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { canAdministerServer, type TeamMemberSummary, type WorkflowGraph } from "@openbot/contracts/ipc";
import { WORKFLOWS_CAPABILITY, WORKFLOWS_ROUTES } from "@openbot/contracts/team-protocol/workflows-v1";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { graphOf, note, openWorkflows, trigger, withFields } from "../../backend/workflows/test-support/real-workflows";
import type { TeamApiWorkflows } from "./dependencies";
import { HttpError } from "./http-error";
import type { TeamApiRequestContext } from "./request-context";
import { routeWorkflows } from "./route-workflows";

const opened: Awaited<ReturnType<typeof openWorkflows>>[] = [];
afterEach(async () => {
  for (const item of opened.splice(0)) await item.close();
});

const owner: TeamMemberSummary = Object.create({ id: "owner", name: "Owner", role: "owner" });

function contextFor(path: string, body: object): TeamApiRequestContext {
  const request = new IncomingMessage(new Socket());
  request.url = path;
  request.method = "POST";
  request.push(Buffer.from(JSON.stringify(body)));
  request.push(null);
  const answers: { status: number; value: object | null }[] = [];
  const context: TeamApiRequestContext = Object.create({
    request,
    method: "POST",
    url: new URL(`http://127.0.0.1${path}`),
    capabilities: new Set([WORKFLOWS_CAPABILITY]),
    member: owner,
    agentLevel: () => "manage",
    json: (status: number, value: object | null) => {
      answers.push({ status, value });
      return "handled";
    },
  });
  return Object.assign(context, { answers });
}

/** The real service, seen as the Team API sees it; the webhook secret call is never made here. */
function teamApi(item: Awaited<ReturnType<typeof openWorkflows>>): TeamApiWorkflows {
  return Object.assign(Object.create(item.workflows), { rotateWorkflowSecret: () => Effect.die("not used") });
}

async function save(graph: WorkflowGraph, workflowId: string, baseRevision: number) {
  const context = contextFor(WORKFLOWS_ROUTES.saveGraph, { workflowId, baseRevision, graph });
  return {
    context,
    outcome: routeWorkflows(context, opened[0] ? teamApi(opened[0]) : undefined, { listAgents: () => [] }, new Set()),
  };
}

describe("the Team API workflow routes while central services are off", () => {
  it("refuses a saved graph that adds a webhook trigger with a 400 'not available', and keeps the stored graph", async () => {
    const item = await openWorkflows();
    opened.push(item);
    expect(canAdministerServer(owner.role)).toBe(true);
    const id = item.seedHooked();
    const stored = await Effect.runPromise(item.workflows.get(id));
    const { outcome } = await save(graphOf(...stored.graph.nodes, trigger("fresh", "webhook")), id, stored.revision);
    await expect(outcome).rejects.toSatisfy(
      (error) =>
        error instanceof HttpError && error.status === 400 && /not available in this build/iu.test(error.message),
    );
    const after = await Effect.runPromise(item.workflows.get(id));
    expect(after.revision).toBe(stored.revision);
    expect(after.graph).toEqual(stored.graph);
  });

  it("answers an unrelated edit of a workflow that holds a webhook trigger, with the stored trigger kept as it is", async () => {
    const item = await openWorkflows();
    opened.push(item);
    const id = item.seedHooked();
    const stored = await Effect.runPromise(item.workflows.get(id));
    const moved = withFields(stored.graph.nodes[0], { at: { x: 30, y: 30 } });
    const { outcome } = await save(graphOf(moved, note("n1")), id, stored.revision);
    await expect(outcome).resolves.toBe("handled");
    const after = await Effect.runPromise(item.workflows.get(id));
    expect(after.graph.nodes.find((node) => node.id === "hook")?.fields).toEqual({ trigger: "webhook", text: "demo" });
  });

  it("refuses a new workflow created with a webhook trigger", async () => {
    const item = await openWorkflows();
    opened.push(item);
    const context = contextFor(WORKFLOWS_ROUTES.create, { title: "Hook", graph: graphOf(trigger("t", "webhook")) });
    await expect(routeWorkflows(context, teamApi(item), { listAgents: () => [] }, new Set())).rejects.toSatisfy(
      (error) => error instanceof HttpError && error.status === 400,
    );
    expect(await Effect.runPromise(item.workflows.list())).toEqual([]);
  });
});
