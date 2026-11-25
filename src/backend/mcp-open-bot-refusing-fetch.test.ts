import { afterEach, describe, expect, it, vi } from "vitest";
import { openBotRefusingFetch } from "./mcp-oauth-provider";

/**
 * The silent probe of an MCP address (T8, D3): redirects are followed by hand, and a request or a redirect to one of
 * OpenBot's own sites is refused before it is sent. Everything else the app accepts for an MCP address still works.
 */

interface Sent {
  url: string;
  method: string | undefined;
  redirect: RequestRedirect | undefined;
  authorization: string | null;
  body: string | null;
}

function answers(...replies: (Response | Error)[]) {
  const sent: Sent[] = [];
  const next = [...replies];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    sent.push({
      url: input instanceof Request ? input.url : input.toString(),
      method: init?.method,
      redirect: init?.redirect,
      authorization: new Headers(init?.headers).get("authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    const reply = next.shift();
    if (reply === undefined) throw new Error("An unexpected request.");
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return sent;
}

const redirect = (status: number, location: string) => new Response(null, { status, headers: { location } });
const ok = () => new Response("{}", { status: 200 });

afterEach(() => vi.restoreAllMocks());

describe("the fetch of the silent MCP probe", () => {
  it.each([
    "https://openbot.run/mcp",
    "https://openbot.site/mcp",
    "https://mcp.openbot.run/x",
    "https://a.b.openbot.site./x",
    "https://MCP.OpenBot.Run/x",
  ])("sends nothing to an OpenBot host that it is asked for: %s", async (url) => {
    const sent = answers(ok());
    await expect(openBotRefusingFetch()(url, { method: "POST" })).rejects.toThrow();
    expect(sent).toEqual([]);
  });

  it.each([301, 302, 303, 307, 308])("sends nothing to an OpenBot host that a redirect names (%i)", async (status) => {
    const sent = answers(redirect(status, "https://mcp.openbot.run/mcp"), ok());
    await expect(
      openBotRefusingFetch()("https://vendor.example/mcp", { method: "POST", body: "{}" }),
    ).rejects.toThrow();
    expect(sent.map((request) => request.url)).toEqual(["https://vendor.example/mcp"]);
    expect(sent[0]?.redirect).toBe("manual");
  });

  it("refuses an OpenBot host that is reached after another hop", async () => {
    const sent = answers(redirect(302, "https://other.example/mcp"), redirect(302, "https://openbot.site/mcp"), ok());
    await expect(openBotRefusingFetch()("https://vendor.example/mcp")).rejects.toThrow();
    expect(sent.map((request) => request.url)).toEqual(["https://vendor.example/mcp", "https://other.example/mcp"]);
  });

  it("answers a normal address as it is", async () => {
    const sent = answers(ok());
    const response = await openBotRefusingFetch()("https://vendor.example/mcp", { method: "POST", body: "{}" });
    expect(response.status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("answers an address on this computer or a private network over http, as before", async () => {
    const sent = answers(ok(), ok());
    await openBotRefusingFetch()("http://127.0.0.1:3000/mcp");
    await openBotRefusingFetch()("http://192.168.1.20:3000/mcp");
    expect(sent.map((request) => request.url)).toEqual(["http://127.0.0.1:3000/mcp", "http://192.168.1.20:3000/mcp"]);
  });

  it("follows a redirect to another place, keeping the method on 307 and dropping the credential across origins", async () => {
    const sent = answers(redirect(307, "https://moved.example/mcp"), ok());
    const response = await openBotRefusingFetch()("https://vendor.example/mcp", {
      method: "POST",
      body: "{}",
      headers: { authorization: "Bearer secret", "x-trace": "1" },
    });
    expect(response.status).toBe(200);
    expect(sent.map((request) => [request.url, request.method, request.body, request.authorization])).toEqual([
      ["https://vendor.example/mcp", "POST", "{}", "Bearer secret"],
      ["https://moved.example/mcp", "POST", "{}", null],
    ]);
  });

  it("keeps the credential on a redirect within the same origin, and turns a 302 into a GET", async () => {
    const sent = answers(redirect(302, "/v2/mcp"), ok());
    await openBotRefusingFetch()("https://vendor.example/mcp", {
      method: "POST",
      body: "{}",
      headers: { authorization: "Bearer secret" },
    });
    expect(sent.map((request) => [request.url, request.method, request.body, request.authorization])).toEqual([
      ["https://vendor.example/mcp", "POST", "{}", "Bearer secret"],
      ["https://vendor.example/v2/mcp", "GET", null, "Bearer secret"],
    ]);
  });

  it("stops after too many redirects", async () => {
    const sent = answers(...Array.from({ length: 10 }, () => redirect(302, "https://vendor.example/loop")));
    await expect(openBotRefusingFetch()("https://vendor.example/mcp")).rejects.toThrow();
    expect(sent.length).toBeLessThanOrEqual(6);
  });

  it("leaves the redirect to a caller that asks for manual handling, and still checks every address it is given", async () => {
    const sent = answers(redirect(302, "https://mcp.openbot.run/mcp"));
    const response = await openBotRefusingFetch()("https://vendor.example/mcp", { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(sent).toHaveLength(1);
    await expect(openBotRefusingFetch()("https://mcp.openbot.run/mcp", { redirect: "manual" })).rejects.toThrow();
    expect(sent).toHaveLength(1);
  });
});
