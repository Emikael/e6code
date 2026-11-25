import {
  WORKFLOW_CREDIT_MODEL_PREFIX,
  type WorkflowFields,
  type WorkflowGraph,
  type WorkflowNode,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";

/**
 * A credit step is an image or video step that is paid with OpenBot credits: its model is one of the credit models.
 * E6 Code 2 is never sold (LIC-1), so it has no credits and no such model is offered or run. The step itself stays in
 * a stored workflow, so that the workflow still opens; it is shown as unavailable and fails when it is run.
 */
export function isCreditStepNode(node: WorkflowNode): boolean {
  return node.kind === "image" && typeof node.fields.model === "string" && isCreditModelId(node.fields.model);
}

export function isCreditModelId(model: string): boolean {
  return model.startsWith(WORKFLOW_CREDIT_MODEL_PREFIX);
}

/**
 * Whether a step that was started is a credit step. What was recorded on the step when it began says what it was:
 * a step that was running when the node was switched to another service (or the other way) is still what it was. The
 * node only answers for a step that recorded no model.
 */
export function isCreditStepRecord(step: { settings: WorkflowFields | null }, node: WorkflowNode | undefined): boolean {
  const recorded = step.settings?.model;
  if (typeof recorded === "string") return isCreditModelId(recorded);
  return node !== undefined && isCreditStepNode(node);
}

function canonical(fields: WorkflowNode["fields"]): string {
  return JSON.stringify(Object.entries(fields).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
}

/**
 * No write may add a credit step that the stored graph does not hold, or change the configuration of one it holds.
 * Moving a stored credit step, removing it, switching it to another service's model, and every other edit stay
 * allowed, and stored definitions are never rewritten. Every writer (the canvas, the agent tool and the Team API)
 * goes through this check.
 */
export function creditStepWriteRefusal(stored: WorkflowGraph | null, next: WorkflowGraph): string | null {
  const held = new Map((stored?.nodes ?? []).filter(isCreditStepNode).map((node) => [node.id, canonical(node.fields)]));
  const refused = next.nodes.some((node) => {
    if (!isCreditStepNode(node)) return false;
    const before = held.get(node.id);
    return before === undefined || before !== canonical(node.fields);
  });
  return refused ? sourceText("error.workflow.creditStepUnavailable") : null;
}
