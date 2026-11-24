import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { CENTRAL_ONLY_TOOL_NAMES } from "../central-tools";
import { OpenBotToolRouter } from "./openbot-tool-router";

type Call = { path: string };

/** A value that stands in for any dependency: every property is another stand-in, and calling one is recorded. */
function standIn(path: string, calls: Call[]): () => undefined {
  const target = () => undefined;
  const handler: ProxyHandler<typeof target> = {
    get: (_target, key) =>
      key === "then" || typeof key === "symbol" ? undefined : standIn(`${path}.${String(key)}`, calls),
    apply: () => {
      calls.push({ path });
      return undefined;
    },
  };
  return new Proxy(target, handler);
}

function router(calls: Call[]): OpenBotToolRouter {
  const options: ConstructorParameters<typeof OpenBotToolRouter>[0] = Object.create(
    new Proxy({}, { get: (_target, key) => (typeof key === "symbol" ? undefined : standIn(String(key), calls)) }),
  );
  return new OpenBotToolRouter(options);
}

const VALID_ARGUMENTS = {
  list_sites: {},
  publish_site: { name: "Demo", source: "/tmp/demo", description: "A demo", confirm: true },
  replace_site: { site: "demo", source: "/tmp/demo" },
  delete_site: { site: "demo" },
  send_feedback: { kind: "bug", title: "A bug", text: "It broke." },
  withdraw_feedback: { issue: 1 },
  create_server_install_command: { name: "demoserver", sshAddress: "root@203.0.113.1" },
  create_webhook_routine: { name: "Hook", instruction: "Do it", eventType: "demo" },
  update_webhook_routine: { routineId: "r1", name: "Hook" },
};

function argumentsFor(tool: string): object {
  return Object.entries(VALID_ARGUMENTS).find(([name]) => name === tool)?.[1] ?? {};
}

describe("the router with central services off", () => {
  for (const tool of CENTRAL_ONLY_TOOL_NAMES) {
    it(`answers ${tool}, called with valid arguments, with "not available" before it uses any dependency`, async () => {
      const calls: Call[] = [];
      const respond = vi.fn();
      const client = { running: true, provider: "claude", respond, respondError: vi.fn() };
      const request = {
        id: 7,
        method: "item/tool/call",
        params: {
          threadId: "thread-1",
          turnId: "turn-1",
          callId: "call-1",
          namespace: "openbot",
          tool,
          arguments: argumentsFor(tool),
        },
      };
      await Effect.runPromise(router(calls).handle(Object.create(client), Object.create(request)));
      expect(respond).toHaveBeenCalledTimes(1);
      const [id, result] = respond.mock.calls[0] ?? [];
      expect(id).toBe(7);
      expect(result).toMatchObject({ success: false });
      expect(JSON.stringify(result)).toMatch(/not available/iu);
      const used = calls
        .map((call) => call.path)
        .filter((path) => !/^(?:conversation|hooks|codexSubagentParent)/u.test(path));
      expect(used).toEqual([]);
      expect(calls.filter((call) => /hostedSites|attention|feedback|serverClaims|routines/u.test(call.path))).toEqual(
        [],
      );
    });
  }

  const spellings = [
    ["the name field", (tool: string) => ({ name: `openbot.${tool}` })],
    ["the tool alias", (tool: string) => ({ tool: `openbot.${tool}` })],
    ["a padded name", (tool: string) => ({ name: `  openbot.${tool} \n` })],
    ["a padded tool alias", (tool: string) => ({ tool: `\topenbot.${tool}  ` })],
    ["the double-underscore form", (tool: string) => ({ name: `openbot__${tool}` })],
    ["an mcp-prefixed form", (tool: string) => ({ name: `mcp__openbot__${tool}` })],
  ] as const;

  for (const tool of CENTRAL_ONLY_TOOL_NAMES) {
    for (const [label, spell] of spellings) {
      it(`answers ${tool} through openbot.tool_call with ${label} the same way`, async () => {
        const calls: Call[] = [];
        const respond = vi.fn();
        const client = { running: true, provider: "claude", respond, respondError: vi.fn() };
        const request = {
          id: 8,
          method: "item/tool/call",
          params: {
            threadId: "thread-1",
            turnId: "turn-1",
            callId: "call-2",
            namespace: "openbot",
            tool: "tool_call",
            arguments: { ...spell(tool), arguments: argumentsFor(tool) },
          },
        };
        await Effect.runPromise(router(calls).handle(Object.create(client), Object.create(request)));
        expect(respond).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(respond.mock.calls[0]?.[1])).toMatch(/not available/iu);
        expect(calls.filter((call) => /hostedSites|attention|feedback|serverClaims|routines/u.test(call.path))).toEqual(
          [],
        );
      });
    }
  }
});
