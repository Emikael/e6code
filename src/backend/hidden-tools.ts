import { HIDDEN_FEATURES, type HiddenFeatures, hiddenValues } from "@openbot/contracts/hidden-features";

/** A tool namespace that a hidden feature can take tools from. */
export type HiddenToolNamespace = "openbot" | "openbot_browser";

function namesIn(namespace: HiddenToolNamespace, table: HiddenFeatures): string[] {
  return hiddenValues(namespace === "openbot" ? "openbotTools" : "browserTools", table);
}

/** The tools of a namespace list that no hidden feature takes away. */
export function withoutHiddenTools<Tool extends { name: string }>(
  namespace: HiddenToolNamespace,
  tools: readonly Tool[],
  table: HiddenFeatures = HIDDEN_FEATURES,
): readonly Tool[] {
  const hidden = namesIn(namespace, table);
  return hidden.length === 0 ? tools : tools.filter((tool) => !hidden.includes(tool.name));
}

/**
 * The answer to a call of a tool that a hidden feature takes away, or null when the tool is not hidden. It is
 * checked by name wherever a call is dispatched, so a tool that is left out of the catalog is also refused when an
 * agent calls it directly.
 */
export function hiddenToolRefusal(
  namespace: HiddenToolNamespace,
  tool: string,
  table: HiddenFeatures = HIDDEN_FEATURES,
): string | null {
  const name = tool.trim();
  if (!namesIn(namespace, table).includes(name)) return null;
  return `The ${name} tool is not available in this build. Do not call it again; tell the user it is not available.`;
}

/**
 * Namespace lists with the hidden tools of `openbot` and `openbot_browser` taken out. It is applied to the lists that
 * go to a provider and to the local MCP bridge, so a tool that a fallback or a stale list still carries is not
 * offered or called either. Other namespaces pass through as they are.
 */
export function withoutHiddenNamespaceTools<Namespace extends { name: string; tools: readonly { name: string }[] }>(
  namespaces: readonly Namespace[],
  table: HiddenFeatures = HIDDEN_FEATURES,
): Namespace[] {
  return namespaces.map((namespace) =>
    namespace.name === "openbot" || namespace.name === "openbot_browser"
      ? { ...namespace, tools: withoutHiddenTools(namespace.name, namespace.tools, table) }
      : namespace,
  );
}
