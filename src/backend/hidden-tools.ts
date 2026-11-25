import { HIDDEN_FEATURES, type HiddenFeatures, hiddenValues, isHidden } from "@openbot/contracts/hidden-features";
import { z } from "zod";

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

/** The tools whose `kind` argument can name a payment card. */
const CARD_KIND_TOOLS: readonly string[] = ["save_vault_item", "request_vault_item"];

/**
 * The refusal of a call that asks a visible tool for something a hidden feature takes away: a Vault item of kind
 * `card`. It is checked where the call is dispatched, before any approval or prompt is shown.
 */
export function hiddenArgumentRefusal(
  namespace: HiddenToolNamespace,
  tool: string,
  args: unknown,
  table: HiddenFeatures = HIDDEN_FEATURES,
): string | null {
  if (namespace !== "openbot_browser" || !isHidden("vault-cards", table)) return null;
  if (!CARD_KIND_TOOLS.includes(tool.trim())) return null;
  if (typeof args !== "object" || args === null || !("kind" in args) || args.kind !== "card") return null;
  return `A card is not available in this build. Do not ask for one again; tell the user it is not available.`;
}

/** The arguments that only a payment card uses, per tool whose other arguments stay. */
const CARD_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  save_vault_item: ["nameOnCard", "expMonth", "expYear", "billingContactId"],
  request_vault_item: ["nameOnCard", "expMonth", "expYear"],
};

/**
 * The schema that an agent is shown for a browser tool: while the Vault cards are hidden, the card arguments and the
 * `card` choice of `kind` are not in it. The parser of the tool keeps its full schema; a call that names a card is
 * refused before it gets there (see `hiddenArgumentRefusal`).
 */
export function visibleSchema(tool: string, shape: z.ZodRawShape, table: HiddenFeatures = HIDDEN_FEATURES): z.ZodType {
  const dropped = isHidden("vault-cards", table) ? CARD_ARGUMENTS[tool] : undefined;
  if (dropped === undefined) return z.strictObject(shape);
  const kept = Object.entries(shape)
    .filter(([name]) => !dropped.includes(name))
    .map(([name, field]): [string, z.core.$ZodType] => {
      if (name !== "kind" || !(field instanceof z.ZodEnum)) return [name, field];
      const [first, ...rest] = field.options.filter(
        (option): option is string => typeof option === "string" && option !== "card",
      );
      return [name, first === undefined ? field : z.enum([first, ...rest])];
    });
  return z.strictObject(Object.fromEntries(kept));
}
