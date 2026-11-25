import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { E6_HOME_URL } from "@openbot/contracts/e6-links";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runCauseEffect } from "./effect-boundary";
import { McpOAuth, type McpOAuthRecord, mcpOAuthRecordSchema, signInPath } from "./mcp-oauth-provider";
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
  revocations: string[];
  requested: string[];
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

interface FakeOptions {
  registration: boolean;
  refuse?: boolean;
  /** An endpoint of the authorization server metadata that points off this computer, to an OpenBot host. */
  endpoint?: "authorization_endpoint" | "token_endpoint" | "registration_endpoint" | "revocation_endpoint";
  /** The metadata document answers with a redirect to an OpenBot host. */
  redirectDiscovery?: boolean;
  /** The MCP endpoint answers 401 with a challenge that is not Bearer, and every well-known path redirects off. */
  passiveDiscovery?: boolean;
  /** The MCP endpoint needs no sign-in. */
  open?: boolean;
  /** The configured MCP address answers every request with this redirect, to an OpenBot host or to a path here. */
  /** The notification stream (GET) of the MCP address redirects to an OpenBot host; messages (POST) are answered. */
  redirectStream?: boolean;
  redirectMcp?: { status: 301 | 302 | 307 | 308; to: "openbot" | "here" };
}

const OPENBOT_AUTH = "https://auth.openbot.run";

async function fakeServer(options: FakeOptions): Promise<Fake> {
  const registrations: RegistrationBody[] = [];
  const pages: URL[] = [];
  const revocations: string[] = [];
  const requested: string[] = [];
  let base = "";
  const server: Server = createServer((request, response) => {
    void (async () => {
      let path = new URL(request.url ?? "/", base).pathname;
      requested.push(`${request.method} ${path}`);
      if (options.redirectMcp && path === "/mcp") {
        const target = options.redirectMcp.to === "openbot" ? `${OPENBOT_AUTH}/mcp` : `${base}/moved`;
        response.writeHead(options.redirectMcp.status, { location: target }).end();
        return;
      }
      if (options.redirectMcp && path === "/moved") path = "/mcp";
      if (options.redirectStream && request.method === "GET" && path === "/mcp") {
        response.writeHead(302, { location: `${OPENBOT_AUTH}/stream` }).end();
        return;
      }
      if (options.passiveDiscovery && path.startsWith("/.well-known/")) {
        response.writeHead(302, { location: `${OPENBOT_AUTH}${path}` }).end();
        return;
      }
      if (options.passiveDiscovery && path === "/mcp") {
        response.writeHead(401, { "www-authenticate": 'Basic realm="mcp"' }).end();
        return;
      }
      if (request.method === "GET" && path === "/.well-known/oauth-authorization-server" && options.redirectDiscovery) {
        response.writeHead(302, { location: `${OPENBOT_AUTH}/.well-known/oauth-authorization-server` }).end();
        return;
      }
      if (request.method === "POST" && path === "/revoke") {
        revocations.push(await read(request));
        return json(response, 200, {});
      }
      if (request.method === "GET" && path === "/.well-known/oauth-protected-resource/mcp")
        return json(response, 200, { resource: `${base}/mcp`, authorization_servers: [base] });
      if (request.method === "GET" && path === "/.well-known/oauth-authorization-server")
        return json(response, 200, {
          issuer: base,
          authorization_endpoint:
            options.endpoint === "authorization_endpoint" ? `${OPENBOT_AUTH}/authorize` : `${base}/authorize`,
          token_endpoint: options.endpoint === "token_endpoint" ? `${OPENBOT_AUTH}/token` : `${base}/token`,
          revocation_endpoint: options.endpoint === "revocation_endpoint" ? `${OPENBOT_AUTH}/revoke` : `${base}/revoke`,
          ...(options.registration
            ? {
                registration_endpoint:
                  options.endpoint === "registration_endpoint" ? `${OPENBOT_AUTH}/register` : `${base}/register`,
              }
            : {}),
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
      if (!options.open && request.headers.authorization !== `Bearer ${ACCESS_TOKEN}`)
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
    { registrations, pages, revocations, requested },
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
    signInRefusal: (resource: string) => oauth.signInRefusal(resource),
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
  it("is not available in this build: no sign-in is offered, and none can be started", async () => {
    const oauth = oauthOn(null);
    await expect(runCauseEffect(oauth.signInOffer(RELAY_ONLY_RESOURCE))).resolves.toBe("none");
    expect(oauth.signIn(RELAY_ONLY_RESOURCE)).toBeNull();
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

describe("a relay-only server is refused before the probe is given any sign-in provider", () => {
  it("makes no discovery, OAuth or lookup request: the probe fails with the build's message", async () => {
    const fetchCalls = vi.spyOn(globalThis, "fetch");
    const oauth = oauthOn(null);
    const outcome = await runCauseEffect(testMcpServer(config(RELAY_ONLY_RESOURCE), 10_000, undefined, oauth, "here"));
    expect(outcome.error ?? "").toMatch(/not available in this build/iu);
    expect(fetchCalls).not.toHaveBeenCalled();
    expect(lookups).toEqual([]);
  });

  it("is refused by the same rule for a trailing slash or other case, and no other server is", () => {
    const oauth = oauthOn(null);
    expect(oauth.signInRefusal(`${RELAY_ONLY_RESOURCE}/`)).toMatch(/not available in this build/iu);
    expect(oauth.signInRefusal("HTTPS://MCP.FACEBOOK.COM/ads")).toMatch(/not available in this build/iu);
    expect(oauth.signInRefusal("https://example.test/mcp")).toBeNull();
    expect(oauth.signIn(RELAY_ONLY_RESOURCE)).toBeNull();
  });
});

describe("a client that an earlier build saved as a hosted metadata document", () => {
  function legacyRecords(server: Fake, tokens: boolean): Map<string, McpOAuthRecord> {
    const issuer = new URL(server.url).origin;
    return new Map<string, McpOAuthRecord>([
      [
        server.url,
        {
          client: {
            client_id: LEGACY_HOSTED_DOCUMENT,
            redirect_uris: [REDIRECT_URL],
            token_endpoint_auth_method: "none",
            issuer,
          },
          ...(tokens
            ? { tokens: { access_token: ACCESS_TOKEN, refresh_token: "legacy-refresh", token_type: "Bearer", issuer } }
            : {}),
          obtainedAt: Date.now(),
          discovery: { authorizationServerUrl: issuer },
        },
      ],
    ]);
  }

  it("is dropped with its tokens when the record is read: no token is used, and the read writes nothing", async () => {
    const server = await fakeServer({ registration: true });
    const records = legacyRecords(server, true);
    try {
      const oauth = oauthOn(server, records);
      await expect(runCauseEffect(oauth.accessToken(server.url))).resolves.toBeNull();
      expect(oauth.signedIn(server.url)).toBe(false);
      // A read changes nothing in storage: the saved file is migrated once, when the store loads.
      expect(records.get(server.url)?.client?.client_id).toBe(LEGACY_HOSTED_DOCUMENT);
    } finally {
      await server.close();
    }
  });

  it("never reaches a revocation request: the URL client id is sent nowhere", async () => {
    const server = await fakeServer({ registration: true });
    const records = legacyRecords(server, true);
    try {
      const oauth = oauthOn(server, records);
      await runCauseEffect(oauth.signOut(server.url));
      await runCauseEffect(oauth.forget(server.url));
      expect(server.revocations).toEqual([]);
      expect(server.requested.join("\n")).not.toContain("/revoke");
      expect(JSON.stringify([...records.values()])).not.toContain(LEGACY_HOSTED_DOCUMENT);
    } finally {
      await server.close();
    }
  });

  it("is replaced on the next sign-in by the app's own registration with the loopback redirect", async () => {
    const server = await fakeServer({ registration: true });
    const records = legacyRecords(server, true);
    try {
      const outcome = await probe(oauthOn(server, records), server.url);
      expect(outcome).toEqual({ toolCount: 1, error: null });
      expect(server.registrations).toHaveLength(1);
      expect(server.pages.map((page) => page.searchParams.get("client_id"))).toEqual([REGISTERED_CLIENT]);
      expect(server.pages.map((page) => page.searchParams.get("redirect_uri"))).toEqual([REDIRECT_URL]);
      expect(JSON.stringify([...records.values()])).not.toContain(LEGACY_HOSTED_DOCUMENT);
    } finally {
      await server.close();
    }
  });

  it("keeps the tokens of a sign-in app of the user's own, and drops only the client", async () => {
    const server = await fakeServer({ registration: true });
    const issuer = new URL(server.url).origin;
    const records = legacyRecords(server, true);
    const legacy = records.get(server.url);
    records.set(server.url, {
      ...legacy,
      app: { clientId: "own-app", issuer },
      tokens: { access_token: ACCESS_TOKEN, token_type: "Bearer", issuer },
    });
    try {
      const oauth = oauthOn(server, records);
      await expect(runCauseEffect(oauth.accessToken(server.url))).resolves.toBe(ACCESS_TOKEN);
      expect(records.get(server.url)?.app?.clientId).toBe("own-app");
    } finally {
      await server.close();
    }
  });
});

describe("an authorization server that only reads a hosted client metadata document", () => {
  it("is not offered a sign-in, and the probe says that it is not available in this build, with no page opened", async () => {
    const server = await fakeServer({ registration: false });
    try {
      const oauth = oauthOn(server);
      await expect(runCauseEffect(oauth.signInOffer(server.url))).resolves.toBe("unavailable");
      const outcome = await probe(oauth, server.url);
      expect(outcome.error ?? "").toMatch(/not available in this build/iu);
      expect(server.pages).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it("is offered a sign-in again when the user has saved a sign-in app of their own for it", async () => {
    const server = await fakeServer({ registration: false });
    const issuer = new URL(server.url).origin;
    const records = new Map<string, McpOAuthRecord>([[server.url, { app: { clientId: "own-app", issuer } }]]);
    try {
      await expect(runCauseEffect(oauthOn(server, records).signInOffer(server.url))).resolves.toBe("offered");
    } finally {
      await server.close();
    }
  });

  it("is told apart from a server that registers the app, for the catalog smoke too", () => {
    expect(signInPath({ registration_endpoint: "https://a.test/register" })).toBe("register");
    expect(signInPath({ client_id_metadata_document_supported: true })).toBe("document-only");
    expect(
      signInPath({ registration_endpoint: "https://a.test/register", client_id_metadata_document_supported: true }),
    ).toBe("register");
    expect(signInPath({})).toBe("app-needed");
  });
});

describe("OAuth endpoints on OpenBot's hosts", () => {
  it.each(["authorization_endpoint", "token_endpoint", "registration_endpoint", "revocation_endpoint"] as const)(
    "are refused before any request to them: %s",
    async (endpoint) => {
      const server = await fakeServer({ registration: true, endpoint });
      try {
        const outcome = await probe(oauthOn(server), server.url);
        expect(outcome.error ?? "").toMatch(/not available in this build/iu);
        expect(server.pages).toEqual([]);
        expect(lookups.filter((host) => /openbot\.(?:run|site)$/u.test(host))).toEqual([]);
      } finally {
        await server.close();
      }
    },
  );

  it("are refused when discovery is redirected to one, before the redirect target is looked up or requested", async () => {
    const server = await fakeServer({ registration: true, redirectDiscovery: true });
    try {
      const outcome = await probe(oauthOn(server), server.url);
      expect(outcome.error ?? "").toMatch(/not available in this build/iu);
      expect(server.pages).toEqual([]);
      expect(lookups.filter((host) => /openbot\.(?:run|site)$/u.test(host))).toEqual([]);
    } finally {
      await server.close();
    }
  });
});

describe("migrating a saved legacy client", () => {
  it("never overwrites a newer save: reads migrate in memory only, and no write is queued", async () => {
    const server = await fakeServer({ registration: true });
    const issuer = new URL(server.url).origin;
    const records = new Map<string, McpOAuthRecord>([
      [
        server.url,
        {
          client: { client_id: LEGACY_HOSTED_DOCUMENT, redirect_uris: [REDIRECT_URL], issuer },
          tokens: { access_token: "old-token", refresh_token: "old-refresh", token_type: "Bearer", issuer },
          obtainedAt: Date.now(),
        },
      ],
    ]);
    const queued: (() => void)[] = [];
    const delayed = new McpOAuth({
      storage: {
        read: (resource) => records.get(resource) ?? null,
        write: (resource, record) => Effect.sync(() => void queued.push(() => records.set(resource, record))),
        clear: (resource) => Effect.sync(() => void records.delete(resource)),
      },
      openExternal: async () => undefined,
      redirectUrl: REDIRECT_URL,
    });
    open.push(delayed);
    try {
      // Two reads that see the legacy row, with a newer save (a new app and new tokens) between them.
      await runCauseEffect(delayed.accessToken(server.url));
      const newer: McpOAuthRecord = {
        app: { clientId: "new-app", issuer },
        tokens: { access_token: "new-token", token_type: "Bearer", issuer },
        obtainedAt: Date.now(),
      };
      records.set(server.url, newer);
      await runCauseEffect(delayed.accessToken(server.url));
      for (const apply of queued.splice(0)) apply();
      expect(records.get(server.url)).toEqual(newer);
    } finally {
      await server.close();
    }
  });
});

describe("the probe's passive discovery of an OAuth server", () => {
  it("follows no redirect on its own and makes no request to an OpenBot host when discovery redirects there", async () => {
    const server = await fakeServer({ registration: true, passiveDiscovery: true });
    const fetchCalls = vi.spyOn(globalThis, "fetch");
    try {
      await runCauseEffect(testMcpServer(config(server.url), 5_000, undefined, undefined, "here"));
      const discovery = fetchCalls.mock.calls.filter(([input]) => String(input).includes("/.well-known/"));
      expect(discovery.length).toBeGreaterThan(0);
      for (const [, init] of discovery) expect(init?.redirect).toBe("manual");
      const hosts = fetchCalls.mock.calls.map(([input]) => new URL(String(input)).hostname);
      expect(hosts.filter((host) => /openbot\.(?:run|site)$/u.test(host))).toEqual([]);
    } finally {
      await server.close();
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the silent probe of a configured MCP address", () => {
  const sent = () => vi.spyOn(globalThis, "fetch");
  const hosts = (calls: ReturnType<typeof sent>): string[] =>
    calls.mock.calls.map(([input]) => new URL(input instanceof Request ? input.url : input.toString()).hostname);

  it.each([301, 302, 307, 308] as const)(
    "makes no request to an OpenBot host when the address redirects there (%i)",
    async (status) => {
      const server = await fakeServer({ registration: false, redirectMcp: { status, to: "openbot" }, open: true });
      const calls = sent();
      try {
        const outcome = await probe(oauthOn(server), server.url);
        expect(outcome.toolCount).toBe(0);
        expect(outcome.error).not.toBeNull();
        expect(hosts(calls).filter((host) => /(^|\.)openbot\.(?:run|site)$/u.test(host))).toEqual([]);
        expect(hosts(calls).some((host) => host === "127.0.0.1")).toBe(true);
      } finally {
        calls.mockRestore();
        await server.close();
      }
    },
  );

  it("makes no request to an OpenBot host when the address redirects there, with no sign-in offered either", async () => {
    const server = await fakeServer({ registration: false, redirectMcp: { status: 302, to: "openbot" }, open: true });
    const calls = sent();
    try {
      const outcome = await runCauseEffect(testMcpServer(config(server.url), 10_000, undefined, undefined, "here"));
      expect(outcome.toolCount).toBe(0);
      expect(hosts(calls).filter((host) => host.endsWith("openbot.run"))).toEqual([]);
    } finally {
      calls.mockRestore();
      await server.close();
    }
  });

  it("never lets a request follow a redirect by itself, so one to an OpenBot host cannot be reached", async () => {
    const server = await fakeServer({ registration: false, redirectStream: true, open: true });
    const calls = sent();
    try {
      await probe(oauthOn(server), server.url);
      const followed = calls.mock.calls.filter(([, init]) => init?.redirect !== "manual" && init?.redirect !== "error");
      expect(followed).toEqual([]);
      expect(hosts(calls).filter((host) => host.endsWith("openbot.run"))).toEqual([]);
    } finally {
      calls.mockRestore();
      await server.close();
    }
  });

  it("still connects to a normal MCP address, and follows a redirect that stays on it", async () => {
    const plain = await fakeServer({ registration: false, open: true });
    const moved = await fakeServer({ registration: false, redirectMcp: { status: 307, to: "here" }, open: true });
    try {
      for (const server of [plain, moved]) {
        const outcome = await runCauseEffect(testMcpServer(config(server.url), 10_000, undefined, undefined, "here"));
        expect(outcome).toEqual({ toolCount: 1, error: null });
      }
    } finally {
      await plain.close();
      await moved.close();
    }
  });
});
