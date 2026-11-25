import { HIDDEN_FEATURES, type HiddenFeatures, hiddenValues } from "@openbot/contracts/hidden-features";
import type { WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";

function canonical(fields: WorkflowNode["fields"]): string {
  return JSON.stringify(Object.entries(fields).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
}

/**
 * HIDE-1: while the chat bridges are hidden, no write may add a trigger or output node for Discord, Telegram, Slack
 * or a place of a connected chat app that the stored graph does not hold, or change the configuration of one it holds.
 * Moving a stored node, removing it, turning it into another kind and every other edit stay allowed, and stored
 * definitions are never rewritten. Every writer (the canvas, the agent tool and the Team API) goes through this check.
 */
export function chatBridgeWriteRefusal(
  stored: WorkflowGraph | null,
  next: WorkflowGraph,
  table: HiddenFeatures = HIDDEN_FEATURES,
): string | null {
  const triggers = hiddenValues("workflowTriggers", table);
  const outputs = hiddenValues("workflowOutputs", table);
  if (triggers.length === 0 && outputs.length === 0) return null;
  const isBridge = (node: WorkflowNode) =>
    (node.kind === "trigger" && triggers.includes(String(node.fields.trigger))) ||
    (node.kind === "output" && outputs.includes(String(node.fields.target)));
  const held = new Map((stored?.nodes ?? []).filter(isBridge).map((node) => [node.id, canonical(node.fields)]));
  const refused = next.nodes.some((node) => {
    if (!isBridge(node)) return false;
    const before = held.get(node.id);
    return before === undefined || before !== canonical(node.fields);
  });
  return refused ? sourceText("error.app.featureHidden") : null;
}
