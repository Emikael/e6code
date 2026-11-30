import { HIDDEN_FEATURES, type HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { chatBridgeWriteRefusal } from "./workflow-bridge-policy";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "chat-bridges": true };

const node = (id: string, kind: "trigger" | "output", fields: WorkflowNode["fields"]): WorkflowNode => ({
  id,
  kind,
  at: { x: 0, y: 0 },
  fields,
});
const graph = (...nodes: WorkflowNode[]): WorkflowGraph => ({ nodes, edges: [], strokes: [] });
const trigger = (id: string, value: string, extra: WorkflowNode["fields"] = {}) =>
  node(id, "trigger", { trigger: value, ...extra });
const output = (id: string, value: string, extra: WorkflowNode["fields"] = {}) =>
  node(id, "output", { target: value, ...extra });

describe("a workflow write while the chat bridges are hidden", () => {
  for (const value of ["discord", "telegram", "slack"]) {
    it(`refuses a new ${value} trigger and a new ${value} output`, () => {
      expect(chatBridgeWriteRefusal(null, graph(trigger("t", value)), hidden)).toMatch(/not available in this build/u);
      expect(chatBridgeWriteRefusal(null, graph(output("o", value)), hidden)).toMatch(/not available in this build/u);
    });
  }

  it("refuses a new place output (target channel), and lets the OpenBot channel output and the other kinds through", () => {
    expect(chatBridgeWriteRefusal(null, graph(output("o", "channel")), hidden)).toMatch(/not available in this build/u);
    for (const ok of [
      output("a", "chat-channel", { channelId: "c" }),
      output("b", "notify"),
      output("c", "github"),
      trigger("d", "schedule"),
      trigger("e", "github"),
      trigger("f", "manual"),
      trigger("g", "message"),
    ])
      expect(chatBridgeWriteRefusal(null, graph(ok), hidden), String(ok.fields.target ?? ok.fields.trigger)).toBeNull();
  });

  it("refuses to turn a stored node into a bridge node, and to change the configuration of a stored bridge node", () => {
    expect(chatBridgeWriteRefusal(graph(trigger("t", "manual")), graph(trigger("t", "slack")), hidden)).not.toBeNull();
    const stored = graph(output("o", "discord", { connectionId: "c1", placeId: "p1" }));
    expect(
      chatBridgeWriteRefusal(stored, graph(output("o", "discord", { connectionId: "c1", placeId: "p2" })), hidden),
    ).not.toBeNull();
  });

  it("lets every other edit of a workflow that holds a stored bridge node through, and keeps the node as it is", () => {
    const stored = graph(
      trigger("t", "telegram", { event: "mention" }),
      output("o", "channel", { connectionId: "c1", placeId: "p1" }),
    );
    const next = graph(
      { ...trigger("t", "telegram", { event: "mention" }), at: { x: 40, y: 40 } },
      output("o", "channel", { connectionId: "c1", placeId: "p1" }),
      output("n", "notify"),
    );
    expect(chatBridgeWriteRefusal(stored, next, hidden)).toBeNull();
    expect(
      chatBridgeWriteRefusal(stored, graph(output("o", "channel", { connectionId: "c1", placeId: "p1" })), hidden),
    ).toBeNull();
  });

  it("refuses nothing when the entry is flipped", () => {
    expect(chatBridgeWriteRefusal(null, graph(trigger("t", "slack"), output("o", "channel")), none)).toBeNull();
  });
});

describe("a workflow write while the GitHub connector is hidden", () => {
  it("refuses a new GitHub trigger or output in this build, and lets a stored one be kept, moved or removed", () => {
    const next = graph(trigger("t", "github"), output("o", "github", { action: "issue.create" }));
    expect(chatBridgeWriteRefusal(null, graph(trigger("t", "github")))).toMatch(/not available in this build/u);
    expect(chatBridgeWriteRefusal(null, graph(output("o", "github")))).toMatch(/not available in this build/u);
    expect(chatBridgeWriteRefusal(next, next)).toBeNull();
    expect(chatBridgeWriteRefusal(next, graph())).toBeNull();
    expect(chatBridgeWriteRefusal(next, graph(trigger("t", "github"), output("o", "notify")))).toBeNull();
    expect(chatBridgeWriteRefusal(next, graph(output("o", "github", { action: "close" })))).not.toBeNull();
  });

  it("refuses nothing of GitHub when the entry is flipped", () => {
    const flipped = { ...HIDDEN_FEATURES, "github-connector": false };
    expect(chatBridgeWriteRefusal(null, graph(trigger("t", "github"), output("o", "github")), flipped)).toBeNull();
  });
});
