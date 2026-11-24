import type { WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { webhookWriteRefusal } from "./workflow-webhook-policy";

function node(id: string, trigger: string, extra: Record<string, string> = {}, at = { x: 0, y: 0 }): WorkflowNode {
  return { id, kind: "trigger", at, fields: { trigger, ...extra } };
}

const note = (id: string): WorkflowNode => ({ id, kind: "note", at: { x: 5, y: 5 }, fields: { text: id } });

function graph(...nodes: WorkflowNode[]): WorkflowGraph {
  return { nodes, edges: [], strokes: [] };
}

const REFUSED = /not available in this build/iu;
const hook = () => node("hook", "webhook", { event: "demo.created" });

describe("the webhook write policy while central services are off", () => {
  it("refuses a new workflow whose graph holds a webhook trigger", () => {
    expect(webhookWriteRefusal(null, graph(hook()), false)).toMatch(REFUSED);
  });

  it("refuses a webhook trigger that the stored graph does not hold, as a new node, a duplicate or a paste", () => {
    const stored = graph(hook());
    expect(webhookWriteRefusal(stored, graph(hook(), node("added", "webhook")), false)).toMatch(REFUSED);
    expect(webhookWriteRefusal(stored, graph(hook(), { ...hook(), id: "copy-of-hook" }), false)).toMatch(REFUSED);
  });

  it("refuses to turn a stored non-webhook trigger into a webhook trigger", () => {
    expect(webhookWriteRefusal(graph(node("t", "manual")), graph(node("t", "webhook")), false)).toMatch(REFUSED);
  });

  it("refuses to change the configuration of a stored webhook trigger with the same id", () => {
    const changed = { ...hook(), fields: { trigger: "webhook", event: "demo.deleted" } };
    expect(webhookWriteRefusal(graph(hook()), graph(changed), false)).toMatch(REFUSED);
    const dropped = { ...hook(), fields: { trigger: "webhook" } };
    expect(webhookWriteRefusal(graph(hook()), graph(dropped), false)).toMatch(REFUSED);
  });

  it("allows an unrelated edit, and a stored webhook trigger kept exactly as it is, whatever its key order", () => {
    const reordered = { ...hook(), fields: { event: "demo.created", trigger: "webhook" } };
    expect(webhookWriteRefusal(graph(hook()), graph(reordered, note("n1")), false)).toBeNull();
  });

  it("allows moving a stored webhook trigger and removing it", () => {
    const moved = { ...hook(), at: { x: 90, y: 40 } };
    expect(webhookWriteRefusal(graph(hook(), note("n1")), graph(moved, note("n1")), false)).toBeNull();
    expect(webhookWriteRefusal(graph(hook(), note("n1")), graph(note("n1")), false)).toBeNull();
  });

  it("allows turning a stored webhook trigger into another kind of trigger", () => {
    expect(webhookWriteRefusal(graph(hook()), graph(node("hook", "manual")), false)).toBeNull();
  });

  it("allows schedule and manual triggers anywhere", () => {
    expect(webhookWriteRefusal(null, graph(node("s", "schedule"), node("m", "manual")), false)).toBeNull();
  });
});

describe("the webhook write policy while central services are available", () => {
  it("refuses nothing", () => {
    expect(webhookWriteRefusal(null, graph(hook()), true)).toBeNull();
    expect(webhookWriteRefusal(graph(hook()), graph({ ...hook(), fields: { trigger: "webhook" } }), true)).toBeNull();
  });
});
