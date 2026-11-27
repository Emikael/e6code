import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCauseEffect } from "./effect-boundary";
import { type DynamicToolNamespace, LocalMcpBridge, type LocalMcpSession } from "./local-mcp-bridge";
import { asClientTransport } from "./test-support/mcp-client-transport";

const SITE_TOOLS = ["list_sites", "publish_site", "replace_site", "delete_site"];
const CRM_TOOLS = ["crm_find", "crm_customer", "crm_payments", "crm_propose"];
const tool = (name: string): DynamicToolNamespace["tools"][number] => ({
  type: "function",
  name,
  description: name,
  inputSchema: { type: "object", properties: {} },
});
/** A stale or fallback list: it still carries the four site tools next to ones that stay. */
const stale: DynamicToolNamespace = {
  type: "namespace",
  name: "openbot",
  tools: [...SITE_TOOLS, ...CRM_TOOLS, "list_agents", "send_message"].map(tool),
};

describe("the local MCP bridge and the tools that a hidden feature takes away", () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
  });

  async function connect(): Promise<{ client: Client; called: string[]; session: LocalMcpSession }> {
    const bridge = new LocalMcpBridge();
    const called: string[] = [];
    const session = await runCauseEffect(
      bridge.createSession(
        "thread-1",
        [stale],
        () => "turn-1",
        (call) => {
          called.push(call.tool);
          return Effect.succeed({ success: true, contentItems: [{ type: "inputText" as const, text: "ran" }] });
        },
      ),
    );
    const server = session.servers[0];
    if (!server) throw new Error("The session has no server.");
    const authorization = server.headers.find((header) => header.name === "Authorization")?.value ?? "";
    const client = new Client({ name: "hidden-features-test", version: "1.0.0" });
    await client.connect(
      asClientTransport(
        new StreamableHTTPClientTransport(new URL(server.url), {
          requestInit: { headers: { Authorization: authorization } },
        }),
      ),
    );
    closers.push(async () => {
      await client.close();
      session.close();
      await runCauseEffect(bridge.close());
    });
    return { client, called, session };
  }

  it("does not list a hidden tool (tools/list), and lists the others", async () => {
    const { client } = await connect();
    const names = (await client.listTools()).tools.map((entry) => entry.name);
    expect(names).toEqual(["list_agents", "send_message"]);
  });

  it("answers a stale tools/call of a hidden tool as an unknown tool, and never calls the router", async () => {
    const { client, called } = await connect();
    for (const name of [...SITE_TOOLS, ...CRM_TOOLS]) {
      const result = await client
        .callTool({ name, arguments: {} })
        .catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
      expect(typeof result === "string" ? result : JSON.stringify(result), name).toMatch(/Unknown openbot tool/u);
    }
    expect(called).toEqual([]);
    const ok = await client.callTool({ name: "list_agents", arguments: {} });
    expect(JSON.stringify(ok)).toContain("ran");
    expect(called).toEqual(["list_agents"]);
  });

  it("offers the hidden tools again when the feature is switched off in the table", async () => {
    vi.resetModules();
    vi.doMock("@openbot/contracts/hidden-features", async (original) => {
      const real = await original<typeof import("@openbot/contracts/hidden-features")>();
      return { ...real, HIDDEN_FEATURES: { ...real.HIDDEN_FEATURES, "hosted-sites": false, crm: false } };
    });
    const bridge = await import("./local-mcp-bridge");
    const instance = new bridge.LocalMcpBridge();
    const session = await runCauseEffect(
      instance.createSession(
        "thread-2",
        [stale],
        () => "turn-2",
        () => Effect.succeed({ success: true, contentItems: [] }),
      ),
    );
    const server = session.servers[0];
    if (!server) throw new Error("The session has no server.");
    const client = new Client({ name: "hidden-features-test", version: "1.0.0" });
    await client.connect(
      asClientTransport(
        new StreamableHTTPClientTransport(new URL(server.url), {
          requestInit: {
            headers: { Authorization: server.headers.find((header) => header.name === "Authorization")?.value ?? "" },
          },
        }),
      ),
    );
    const names = (await client.listTools()).tools.map((entry) => entry.name);
    await client.close();
    session.close();
    await runCauseEffect(instance.close());
    vi.doUnmock("@openbot/contracts/hidden-features");
    vi.resetModules();
    expect(names).toEqual([...SITE_TOOLS, ...CRM_TOOLS, "list_agents", "send_message"]);
  });
});
