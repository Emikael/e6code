import { HIDDEN_FEATURES, type HiddenFeatures, hiddenValues } from "@openbot/contracts/hidden-features";

export function triggersWithoutWebhook<Trigger extends string>(triggers: readonly Trigger[], off: boolean): Trigger[] {
  return triggers.filter((trigger) => !(off && trigger === "webhook"));
}

/**
 * HIDE-1: the triggers and outputs that a hidden feature takes away (the chat apps) are not offered. Stored workflows
 * that use them keep their nodes; only the editor stops offering them.
 */
export function withoutHiddenWorkflowChoices<Trigger extends string, Output extends string>(
  choices: { triggers: readonly Trigger[]; outputs: readonly Output[] },
  table: HiddenFeatures = HIDDEN_FEATURES,
): { triggers: Trigger[]; outputs: Output[] } {
  const triggers = hiddenValues("workflowTriggers", table);
  const outputs = hiddenValues("workflowOutputs", table);
  return {
    triggers: choices.triggers.filter((trigger) => !triggers.includes(trigger)),
    outputs: choices.outputs.filter((output) => !outputs.includes(output)),
  };
}
