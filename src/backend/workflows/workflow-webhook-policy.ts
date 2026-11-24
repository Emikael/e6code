import type { WorkflowGraph, WorkflowNode } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { CENTRAL_SERVICES_AVAILABLE } from "../../main/central-services-policy";

function isWebhookTrigger(node: WorkflowNode): boolean {
  return node.kind === "trigger" && node.fields.trigger === "webhook";
}

function canonical(fields: WorkflowNode["fields"]): string {
  return JSON.stringify(Object.entries(fields).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
}

/**
 * A webhook trigger needs a URL that OpenBot's online services provide. While they are off, no write may add a webhook
 * trigger node that the stored graph does not hold, or change the configuration of one it holds. Moving a stored
 * webhook trigger, removing it, turning it into another kind, and every other edit stay allowed, and stored
 * definitions are never rewritten. Every writer (the canvas, the agent tool and the Team API) goes through this check.
 */
export function webhookWriteRefusal(
  stored: WorkflowGraph | null,
  next: WorkflowGraph,
  available: boolean = CENTRAL_SERVICES_AVAILABLE,
): string | null {
  if (available) return null;
  const held = new Map((stored?.nodes ?? []).filter(isWebhookTrigger).map((node) => [node.id, canonical(node.fields)]));
  const refused = next.nodes.some((node) => {
    if (!isWebhookTrigger(node)) return false;
    const before = held.get(node.id);
    return before === undefined || before !== canonical(node.fields);
  });
  return refused ? sourceText("error.workflow.webhookUnavailable") : null;
}
