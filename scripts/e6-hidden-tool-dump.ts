import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Effect } from "effect";
import { asClientTransport } from "../src/backend/test-support/mcp-client-transport";

/**
 * T14 (HIDE-1): what an agent can see and call of the tools that are hidden. The proof runs the real tool catalog,
 * the real `tool_search` and `tool_describe`, the real local MCP bridge with an MCP client, and the real tool router,
 * and compares them with the lists below. Those lists are this file's own literals: they are not read from the policy
 * table, so a table that forgets a tool shows up as a failure here.
 */
export const HIDDEN_TOOLS = {
  openbot: [
    // hosted sites
    "list_sites",
    "publish_site",
    "replace_site",
    "delete_site",
    // the CRM
    "crm_find",
    "crm_customer",
    "crm_payments",
    "crm_propose",
    // the chat bridges
    "messaging_remember",
    "messaging_forget_memory",
    "messaging_history",
    "messaging_list_places",
    "messaging_post",
  ],
  openbot_browser: ["fill_card", "request_link_payment"],
} as const;

/** Tools that stay: the proof also requires them, so an empty or unreadable capture cannot pass. */
export const STAYING_TOOLS = {
  openbot: ["list_agents", "send_message", "channel_history", "list_workflows", "create_routine"],
  openbot_browser: ["list_vault_items", "save_vault_item", "request_vault_item", "delete_vault_item", "list_logins"],
} as const;

/** The tools that the local MCP bridge lists (the openbot namespace; the browser tools are found with tool_search). */
const STAYING_ON_BRIDGE = STAYING_TOOLS.openbot.map((tool) => `openbot.${tool}`);

/** The vault tools whose `kind` can name a card. */
export const CARD_KIND_TOOLS = ["save_vault_item", "request_vault_item"] as const;

/** The kinds that the card-argument proof sends: the card is refused, the login is not. */
export const KINDS_TRIED = ["card", "login"] as const;

const ROUTES = ["direct", "tool_call"] as const;

/** One refusal that the proof must read: where, which tool, which route and which arguments. */
const tuple = (namespace: string, tool: string, via: string, args: string) => `${namespace}.${tool} ${via} ${args}`;

/** Every refusal that the proof must read exactly once, built from this file's literals and not from what was read. */
export function expectedRefusals(): string[] {
  const expected: string[] = [];
  for (const namespace of ["openbot", "openbot_browser"] as const)
    for (const tool of HIDDEN_TOOLS[namespace])
      for (const via of ROUTES) expected.push(tuple(namespace, tool, via, "{}"));
  return expected;
}

/** Every card-argument answer that the proof must read exactly once. */
export function expectedCardArguments(): string[] {
  const expected: string[] = [];
  for (const tool of CARD_KIND_TOOLS)
    for (const via of ROUTES)
      for (const kind of KINDS_TRIED) expected.push(tuple("openbot_browser", tool, via, JSON.stringify({ kind })));
  return expected;
}

/** Natural-language searches that would find a hidden tool if it were in the catalog. */
const SEARCHES = [
  "publish a site",
  "list my hosted sites",
  "crm customers",
  "propose a crm change",
  "crm payments",
  "post a message to slack",
  "list places of a connected chat",
  "messaging history",
  "fill card checkout",
  "pay with link",
  "request link payment",
];

const REFUSED = /not available in this build/iu;

export interface RefusalRecord {
  readonly namespace: string;
  readonly tool: string;
  readonly via: "direct" | "tool_call";
  readonly args: string;
  readonly text: string;
  /** What the router touched before it answered: it must be nothing. */
  readonly used: readonly string[];
}

export interface HiddenToolProof {
  /** The tools that the provider is given, as "namespace.tool". */
  readonly provided: readonly string[];
  /** What an MCP client reads from `tools/list` of the real local bridge. */
  readonly bridge: readonly string[];
  /** Every tool name that any search returned. */
  readonly searched: readonly string[];
  /** The `tool_describe` answer for each hidden name: found or the failure. */
  readonly described: Readonly<Record<string, "found" | "unknown">>;
  readonly refusals: readonly RefusalRecord[];
  /** What the router answered for a card kind to `save_vault_item` or `request_vault_item`, and for another kind. */
  readonly cardArguments: readonly RefusalRecord[];
}

const names = (namespace: keyof typeof HIDDEN_TOOLS) => HIDDEN_TOOLS[namespace].map((tool) => `${namespace}.${tool}`);
export const ALL_HIDDEN_NAMES = [...names("openbot"), ...names("openbot_browser")];

function standIn(path: string, used: string[]): () => undefined {
  const target = () => undefined;
  return new Proxy(target, {
    get: (_t, key) => (key === "then" || typeof key === "symbol" ? undefined : standIn(`${path}.${String(key)}`, used)),
    apply: () => {
      used.push(path);
      return undefined;
    },
  });
}

export async function runHiddenToolProof(provider: "claude" | "codex" = "claude"): Promise<HiddenToolProof> {
  const catalog = await import("../src/backend/agent/tool-catalog");
  const { LocalMcpBridge } = await import("../src/backend/local-mcp-bridge");
  const { OpenBotToolRouter } = await import("../src/backend/agent/openbot-tool-router");
  const { runCauseEffect } = await import("../src/backend/effect-boundary");

  const { isDynamicToolNamespace } = await import("../src/backend/acp-client");
  // What the provider client does with the given list: the catalog tools are added to it, and each entry is checked.
  const visible: unknown[] = catalog.visibleDynamicTools(provider);
  const namespaces = catalog.withCatalogTools(visible.filter(isDynamicToolNamespace), provider);
  const provided = namespaces.flatMap((namespace) => namespace.tools.map((tool) => `${namespace.name}.${tool.name}`));

  const bridge = new LocalMcpBridge();
  const session = await runCauseEffect(
    bridge.createSession(
      "proof-thread",
      namespaces,
      () => "proof-turn",
      () => Effect.succeed({ success: true, contentItems: [{ type: "inputText" as const, text: "ran" }] }),
    ),
  );
  const server = session.servers[0];
  if (!server) throw new Error("The local MCP bridge gave no server.");
  const client = new Client({ name: "hidden-tool-proof", version: "1.0.0" });
  await client.connect(
    asClientTransport(
      new StreamableHTTPClientTransport(new URL(server.url), {
        requestInit: {
          headers: { Authorization: server.headers.find((header) => header.name === "Authorization")?.value ?? "" },
        },
      }),
    ),
  );
  const listed = (await client.listTools()).tools.map((tool) => tool.name);
  await client.close();
  session.close();
  await runCauseEffect(bridge.close());

  const call = (tool: string, argumentsOf: object) => ({
    threadId: "proof-thread",
    turnId: "proof-turn",
    callId: "proof-call",
    namespace: "openbot",
    tool,
    arguments: argumentsOf,
  });
  const searched = new Set<string>();
  for (const query of [...SEARCHES, ...ALL_HIDDEN_NAMES.map((name) => name.split(".")[1] ?? name)]) {
    const result = JSON.stringify(catalog.discoverTools(call("tool_search", { query }), provider));
    for (const name of ALL_HIDDEN_NAMES) if (result.includes(`"${name}"`)) searched.add(name);
    for (const name of [
      ...names("openbot"),
      ...names("openbot_browser"),
      ...catalog.BUILTIN_TOOL_CATALOG.map((entry) => entry.name),
    ])
      if (result.includes(`"${name}"`)) searched.add(name);
  }
  const described: Record<string, "found" | "unknown"> = {};
  for (const name of ALL_HIDDEN_NAMES) {
    try {
      catalog.discoverTools(call("tool_describe", { name }), provider);
      described[name] = "found";
    } catch {
      described[name] = "unknown";
    }
  }

  const route = async (
    namespace: string,
    tool: string,
    via: "direct" | "tool_call",
    argumentsOf: object,
  ): Promise<RefusalRecord> => {
    const used: string[] = [];
    const options: ConstructorParameters<typeof OpenBotToolRouter>[0] = Object.create(
      new Proxy({}, { get: (_t, key) => (typeof key === "symbol" ? undefined : standIn(String(key), used)) }),
    );
    const answers: unknown[] = [];
    const answering = {
      running: true,
      provider,
      respond: (_id: number, value: unknown) => answers.push(value),
      respondError: () => undefined,
    };
    const request = {
      id: 1,
      method: "item/tool/call",
      params:
        via === "direct"
          ? { ...call(tool, argumentsOf), namespace }
          : { ...call("tool_call", { name: `${namespace}.${tool}`, arguments: argumentsOf }) },
    };
    await Effect.runPromise(
      new OpenBotToolRouter(options).handle(Object.create(answering), Object.create(request)).pipe(Effect.ignore),
    );
    return {
      namespace,
      tool,
      via,
      args: JSON.stringify(argumentsOf),
      text: JSON.stringify(answers[0] ?? null),
      used: used.filter((path) => !/^(?:conversation|hooks|codexSubagentParent)/u.test(path)),
    };
  };

  const refusals: RefusalRecord[] = [];
  for (const namespace of ["openbot", "openbot_browser"] as const)
    for (const tool of HIDDEN_TOOLS[namespace])
      for (const via of ROUTES) refusals.push(await route(namespace, tool, via, {}));
  const cardArguments: RefusalRecord[] = [];
  for (const tool of CARD_KIND_TOOLS)
    for (const via of ROUTES)
      for (const kind of KINDS_TRIED) cardArguments.push(await route("openbot_browser", tool, via, { kind }));

  return { provided, bridge: listed, searched: [...searched], described, refusals, cardArguments };
}

/**
 * Each expected tuple must be read exactly once. A missing one, a duplicate and an unexpected extra each fail and are
 * named, so a record copied over another one cannot keep the count right and pass.
 */
function exactlyOnce(label: string, observed: readonly string[], expected: readonly string[]): string[] {
  const failures: string[] = [];
  const counts = new Map<string, number>();
  for (const key of observed) counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const key of expected) {
    const seen = counts.get(key) ?? 0;
    if (seen === 0) failures.push(`${label}: ${key} is missing.`);
    else if (seen > 1) failures.push(`${label}: ${key} was read ${seen} times, expected once (more than once).`);
  }
  for (const key of counts.keys()) if (!expected.includes(key)) failures.push(`${label}: ${key} is unexpected.`);
  return failures;
}

/** The failures of a proof against this file's literals, as sentences. An empty list is a pass. */
export function hiddenToolFailures(proof: HiddenToolProof): string[] {
  const failures: string[] = [];
  const shown = [
    ...STAYING_TOOLS.openbot.map((tool) => `openbot.${tool}`),
    ...STAYING_TOOLS.openbot_browser.map((tool) => `openbot_browser.${tool}`),
  ];
  const mustSee = (label: string, list: readonly string[], flat: boolean, stays: readonly string[]) => {
    if (list.length === 0) failures.push(`${label} is empty or unreadable.`);
    for (const name of ALL_HIDDEN_NAMES)
      if (list.includes(flat ? (name.split(".")[1] ?? name) : name)) failures.push(`${label} lists ${name}.`);
    for (const name of stays)
      if (!list.includes(flat ? (name.split(".")[1] ?? name) : name))
        failures.push(`${label} lacks the tool ${name} that stays.`);
  };
  mustSee("The provider's tool list", proof.provided, false, shown);
  mustSee("The MCP bridge tool list", proof.bridge, true, STAYING_ON_BRIDGE);
  for (const name of proof.searched) if (ALL_HIDDEN_NAMES.includes(name)) failures.push(`A search returned ${name}.`);
  for (const name of ALL_HIDDEN_NAMES)
    if (proof.described[name] !== "unknown") failures.push(`tool_describe knows ${name}.`);
  failures.push(
    ...exactlyOnce(
      "Refusals",
      proof.refusals.map((record) => tuple(record.namespace, record.tool, record.via, record.args)),
      expectedRefusals(),
    ),
  );
  for (const record of proof.refusals) {
    const label = `${record.namespace}.${record.tool} ${record.via}`;
    if (!REFUSED.test(record.text)) failures.push(`${label} was not refused: ${record.text.slice(0, 120)}`);
    if (record.used.length > 0) failures.push(`${label} touched ${record.used.join(", ")} before it was refused.`);
  }
  failures.push(
    ...exactlyOnce(
      "Card argument answers",
      proof.cardArguments.map((record) => tuple(record.namespace, record.tool, record.via, record.args)),
      expectedCardArguments(),
    ),
  );
  for (const record of proof.cardArguments) {
    const label = `${record.tool} ${record.via} ${record.args}`;
    const card = record.args.includes('"card"');
    if (card && !REFUSED.test(record.text)) failures.push(`${label} was not refused.`);
    if (card && record.used.length > 0)
      failures.push(`${label} touched ${record.used.join(", ")} before it was refused.`);
    if (!card && REFUSED.test(record.text)) failures.push(`${label} was refused, but the kind is not a card.`);
  }
  return failures;
}
