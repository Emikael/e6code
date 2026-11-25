import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { E6_HOME_URL } from "@openbot/contracts/e6-links";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runCauseEffect } from "./effect-boundary";
import { McpOAuth, type McpOAuthRecord, mcpOAuthRecordSchema } from "./mcp-oauth-provider";
import { testMcpServer } from "./mcp-probe";

/**
 * MCP sign-in is loopback only (T8, D3): the app's own client registration, with a redirect address on this computer.
 * There is no hosted client metadata document and no relay page, and the app's own bundled registration for a server
 * that could only use the relay is gone.
 */

const REDIRECT_URL = "http://127.0.0.1:28417/mcp-auth";
const ACCESS_TOKEN = "loopback-access-token";
const REGISTERED_CLIENT = "loopback-registered-client";
const LEGACY_HOSTED_DOCUMENT = `https://${["openbot", "run"].join(".")}/oauth/mcp-client.json`;
const RELAY_ONLY_RESOURCE = "https://mcp.facebook.com/ads";

const registrationBody = z.record(z.string(), z.unknown());
type RegistrationBody = z.infer<typeof registrationBody>;

const rpcRequest = z.object({ id: z.union([z.number(), z.string()]).optional(), method: z.string() });

interface Fake {
  url: string;
  registrations: RegistrationBody[];
  pages: URL[];
  close: () => Promise<void>;
}

async function read(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function json(response: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, { "content-type": "application/json", ...headers });
  response.end(JSON.stringify(value));
}

async function fakeServer(options: { registration: boolean; refuse?: boolean }): Promise<Fake> {
  const registrations: RegistrationBody[] = [];
  const pages: URL[] = [];
  let base = "";
  const server: Server = createServer((request, response) => {
    void (async () => {
      const path = new URL(request.url ?? "/", base).pathname;
      if (request.method === "GET" && path === "/.well-known/oauth-protected-resource/mcp")
        return json(response, 200, { resource: `${base}/mcp`, authorization_servers: [base] });
      if (request.method === "GET" && path === "/.well-known/oauth-authorization-server")
        return json(response, 200, {
          issuer: base,
          authorization_endpoint: `${base}/authorize`,
          token_endpoint: `${base}/token`,
          ...(options.registration ? { registration_endpoint: `${base}/register` } : {}),
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          token_endpoint_auth_methods_supported: ["none"],
          client_id_metadata_document_supported: true,
        });
      if (request.method === "POST" && path === "/register") {
        const body = registrationBody.parse(JSON.parse(await read(request)));
        registrations.push(body);
        if (options.refuse)
          return json(response, 403, { error: "access_denied", error_description: "Registration is disabled" });
        const asked = z.object({ redirect_uris: z.array(z.string()) }).parse(body);
        return json(response, 201, {
          client_id: REGISTERED_CLIENT,
          token_endpoint_auth_method: "none",
          redirect_uris: asked.redirect_uris,
        });
      }
      if (request.method === "POST" && path === "/token") {
        const form = new URLSearchParams(await read(request));
        if (form.get("code") !== "grant") return json(response, 400, { error: "invalid_grant" });
        return json(response, 200, {
          access_token: ACCESS_TOKEN,
          refresh_token: "loopback-refresh-token",
          token_type: "Bearer",
          expires_in: 3600,
        });
      }
      if (path !== "/mcp") return json(response, 404, { error: "not found" });
      if (request.headers.authorization !== `Bearer ${ACCESS_TOKEN}`)
        return json(
          response,
          401,
          { error: "unauthorized" },
          { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` },
        );
      const message = rpcRequest.parse(JSON.parse(await read(request)));
      if (message.id === undefined) {
        response.writeHead(202).end();
        return;
      }
      if (message.method === "initialize")
        return json(response, 200, {
          jsonrpc: "2.0",
          id: message.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "loopback", version: "1" },
          },
        });
      if (message.method === "tools/list")
        return json(response, 200, {
          jsonrpc: "2.0",
          id: message.id,
          result: { tools: [{ name: "speak", description: "speak", inputSchema: { type: "object" } }] },
        });
      return json(response, 200, { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "unknown" } });
    })().catch((error: unknown) => {
      response.writeHead(500).end(String(error));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (address === null || typeof address !== "object") throw new Error("The fake server has no port.");
  base = `http://127.0.0.1:${address.port}`;
  return Object.assign(
    { registrations, pages },
    {
      url: `${base}/mcp`,
      close: () => new Promise<void>((done) => server.close(() => done())),
    },
  );
}

function config(url: string): McpServerConfig {
  return {
    id: "loopback",
    name: "loopback",
    transport: "http",
    enabled: true,
    command: "",
    args: [],
    env: [],
    envPassthrough: [],
    workingDirectory: "",
    url,
    headers: [],
  };
}

const open: McpOAuth[] = [];
const lookups: string[] = [];

function oauthOn(server: Fake | null, records = new Map<string, McpOAuthRecord>()): McpOAuth {
  const oauth: McpOAuth = new McpOAuth({
    storage: {
      read: (resource) => records.get(resource) ?? null,
      write: (resource, record) =>
        Effect.sync(() => void records.set(resource, mcpOAuthRecordSchema.parse(JSON.parse(JSON.stringify(record))))),
      clear: (resource) => Effect.sync(() => void records.delete(resource)),
    },
    openExternal: async (page) => {
      const url = new URL(page);
      server?.pages.push(url);
      const state = url.searchParams.get("state");
      if (state) setTimeout(() => oauth.receiveAuthorizationCode(state, "grant"), 20);
    },
    lookup: (host) =>
      Effect.sync(() => {
        lookups.push(host);
        return ["127.0.0.1"];
      }),
    redirectUrl: REDIRECT_URL,
    signInTimeoutMs: 10_000,
  });
  open.push(oauth);
  return oauth;
}

function probe(oauth: McpOAuth, url: string): Promise<{ toolCount: number; error: string | null }> {
  const authority = {
    accessToken: (resource: string) => oauth.accessToken(resource),
    signIn: (resource: string) => oauth.signIn(resource),
  };
  return runCauseEffect(testMcpServer(config(url), 10_000, undefined, authority, "here"));
}

afterEach(async () => {
  lookups.length = 0;
  for (const oauth of open.splice(0)) await runCauseEffect(oauth.close());
});

describe("MCP sign-in with the app's own registration and a loopback redirect", () => {
  it("registers once with this computer's address and nothing that names an OpenBot site, then signs in", async () => {
    const server = await fakeServer({ registration: true });
    try {
      const outcome = await probe(oauthOn(server), server.url);
      expect(outcome).toEqual({ toolCount: 1, error: null });
      expect(server.registrations).toHaveLength(1);
      const text = JSON.stringify(server.registrations[0]);
      expect(text).toContain(REDIRECT_URL);
      expect(text).not.toMatch(/openbot\.(?:run|site)/iu);
      expect(server.registrations[0]).not.toHaveProperty("logo_uri");
      const clientUri = z.object({ client_uri: z.string().optional() }).parse(server.registrations[0]).client_uri;
      expect(clientUri === undefined || clientUri === E6_HOME_URL).toBe(true);
      expect(server.pages.map((page) => page.searchParams.get("client_id"))).toEqual([REGISTERED_CLIENT]);
      expect(server.pages.map((page) => page.searchParams.get("redirect_uri"))).toEqual([REDIRECT_URL]);
    } finally {
      await server.close();
    }
  });

  it("does not use a hosted client metadata document when the server has no registration endpoint", async () => {
    const server = await fakeServer({ registration: false });
    try {
      const outcome = await probe(oauthOn(server), server.url);
      expect(outcome.error).not.toBeNull();
      expect(server.pages).toEqual([]);
      expect(server.registrations).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it("does not fall back to a hosted client metadata document when the server refuses to register the app", async () => {
    const server = await fakeServer({ registration: true, refuse: true });
    try {
      const outcome = await probe(oauthOn(server), server.url);
      expect(outcome.error).not.toBeNull();
      expect(server.pages).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it("drops a client saved by an earlier build that was a hosted metadata document, and registers its own", async () => {
    const server = await fakeServer({ registration: true });
    const issuer = new URL(server.url).origin;
    const records = new Map<string, McpOAuthRecord>([
      [
        server.url,
        {
          client: {
            client_id: LEGACY_HOSTED_DOCUMENT,
            redirect_uris: [REDIRECT_URL],
            token_endpoint_auth_method: "none",
            issuer,
          },
          discovery: { authorizationServerUrl: issuer },
        },
      ],
    ]);
    try {
      const outcome = await probe(oauthOn(server, records), server.url);
      expect(outcome).toEqual({ toolCount: 1, error: null });
      expect(server.registrations).toHaveLength(1);
      expect(server.pages.map((page) => page.searchParams.get("client_id"))).toEqual([REGISTERED_CLIENT]);
      expect(records.get(server.url)?.client?.client_id).toBe(REGISTERED_CLIENT);
    } finally {
      await server.close();
    }
  });
});

describe("a server that could only sign in through the relay", () => {
  it("is not available in this build: no sign-in is offered, and starting one fails before any request", async () => {
    const oauth = oauthOn(null);
    await expect(runCauseEffect(oauth.signInOffer(RELAY_ONLY_RESOURCE))).resolves.toBe("none");
    const attempt = oauth.signIn(RELAY_ONLY_RESOURCE);
    expect(attempt).not.toBeNull();
    await expect(runCauseEffect(attempt?.begin() ?? Effect.succeed(false))).rejects.toThrow(
      /not available in this build/iu,
    );
    expect(lookups).toEqual([]);
  });

  it("names this computer for an app registration made for it, never the relay page", () => {
    const oauth = oauthOn(null);
    expect(oauth.signInAppRedirectUrl(RELAY_ONLY_RESOURCE)).toBe(REDIRECT_URL);
    expect(oauth.signInAppRedirectUrl("https://example.test/mcp")).toBe(REDIRECT_URL);
  });

  it("is the only thing the build removes: the module no longer exports a relay address", async () => {
    const module = await import("./mcp-oauth-provider");
    expect(Object.keys(module)).not.toContain("MCP_OAUTH_RELAY_URL");
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
