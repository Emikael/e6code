import type { WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { creditStepWriteRefusal, isCreditStepNode } from "./workflow-credit-policy";

const REFUSED = /credit/iu;

const image = (id: string, model: string | undefined, extra: Record<string, string> = {}): WorkflowNode => ({
  id,
  kind: "image",
  at: { x: 0, y: 0 },
  fields: { ...(model === undefined ? {} : { model }), ...extra },
});
const note = (id: string): WorkflowNode => ({ id, kind: "note", at: { x: 5, y: 5 }, fields: { text: id } });
const graph = (...nodes: WorkflowNode[]): WorkflowGraph => ({ nodes, edges: [], strokes: [] });
const credit = () => image("pic", "openbot-seedream", { prompt: "a cat" });

describe("which steps are credit steps", () => {
  it("are image steps whose model is one of the credit models", () => {
    expect(isCreditStepNode(credit())).toBe(true);
    expect(isCreditStepNode(image("a", "sunra-flux"))).toBe(false);
    expect(isCreditStepNode(image("a", "higgsfield-soul"))).toBe(false);
    expect(isCreditStepNode(image("a", undefined))).toBe(false);
    expect(isCreditStepNode(note("openbot-x"))).toBe(false);
  });
});

describe("a write that holds credit steps", () => {
  it("refuses a new workflow whose graph holds one", () => {
    expect(creditStepWriteRefusal(null, graph(credit()))).toMatch(REFUSED);
  });

  it("refuses to add, duplicate or reconfigure one, and to turn another step into one", () => {
    const stored = graph(credit());
    expect(creditStepWriteRefusal(stored, graph(credit(), image("added", "openbot-veo")))).toMatch(REFUSED);
    expect(creditStepWriteRefusal(stored, graph(credit(), { ...credit(), id: "copy" }))).toMatch(REFUSED);
    expect(creditStepWriteRefusal(stored, graph(image("pic", "openbot-seedream", { prompt: "a dog" })))).toMatch(
      REFUSED,
    );
    expect(creditStepWriteRefusal(graph(image("pic", "sunra-flux")), graph(credit()))).toMatch(REFUSED);
    expect(creditStepWriteRefusal(graph(image("pic", undefined)), graph(credit()))).toMatch(REFUSED);
  });

  it("allows every other edit of a workflow that holds one, and keeps the stored step as it was", () => {
    const stored = graph(credit(), note("n1"));
    const moved = { ...credit(), at: { x: 90, y: 90 } };
    expect(creditStepWriteRefusal(stored, graph(moved, note("n1")))).toBeNull();
    expect(creditStepWriteRefusal(stored, graph(credit(), note("n1"), note("n2")))).toBeNull();
    expect(creditStepWriteRefusal(stored, graph(credit()))).toBeNull();
  });

  it("allows removing one, and turning it into a step of a service that is not paid with credits", () => {
    const stored = graph(credit());
    expect(creditStepWriteRefusal(stored, graph(note("n1")))).toBeNull();
    expect(creditStepWriteRefusal(stored, graph(image("pic", "sunra-flux", { prompt: "a cat" })))).toBeNull();
    expect(creditStepWriteRefusal(stored, graph(image("pic", undefined, { prompt: "a cat" })))).toBeNull();
  });

  it("allows graphs that hold none", () => {
    expect(creditStepWriteRefusal(null, graph(image("a", "sunra-flux"), note("n")))).toBeNull();
  });
});
