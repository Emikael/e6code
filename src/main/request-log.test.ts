import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { createServer, get } from "node:http";
import { describe, expect, it } from "vitest";
import {
  type ChromiumRequestDetails,
  classifyInitiator,
  entryFromChromium,
  entryFromNode,
  formatEntry,
  formatHeader,
  partsFromHttpMessage,
  partsFromUndiciMessage,
  REQUEST_LOG_MODULE_MARKER,
  type RequestLogEntry,
  redactPath,
  redactTarget,
  subscribeChromiumRequests,
  subscribeNodeRequests,
} from "./request-log";

const NOW = new Date("2026-11-24T10:00:00.000Z");

describe("redactTarget", () => {
  it("keeps method-free host and path and drops the query, the fragment and the user info", () => {
    expect(redactTarget("https://user:pass@API.Example.com/v1/me?token=abc&x=1#frag")).toEqual({
      host: "api.example.com",
      path: "/v1/me",
    });
  });

  it("keeps a non-default port and drops a default one", () => {
    expect(redactTarget("http://127.0.0.1:3101/health")?.host).toBe("127.0.0.1:3101");
    expect(redactTarget("https://example.com:443/a")?.host).toBe("example.com");
    expect(redactTarget("wss://signal.example.com:8443/v1/signal")?.host).toBe("signal.example.com:8443");
  });

  it("logs only network protocols", () => {
    for (const url of [
      "file:///etc/hosts",
      "data:text/plain,hi",
      "blob:https://a/1",
      "devtools://x",
      "openbot-attachment://a/b",
      "not a url",
    ]) {
      expect(redactTarget(url)).toBeNull();
    }
  });
});

describe("redactPath", () => {
  it("masks tokens that sit in the path, not only in the query", () => {
    expect(redactPath("/bot123456789:AAFh7sKq3LmN0pQrStUvWxYz12345678/sendMessage")).toBe("/bot:redacted/sendMessage");
    expect(redactPath("/services/T0123ABCD/B0456EFGH/xJ3kLmN9pQrStUvWxYz1234")).toBe(
      "/services/:redacted/:redacted/:redacted",
    );
    expect(redactPath("/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdef")).toBe(
      "/api/webhooks/:id/:redacted",
    );
    expect(redactPath("/v1/webhooks/0f3c9d2e-4b1a-4c55-9a87-2f6d1e0b7c34")).toBe("/v1/webhooks/:id");
    expect(redactPath("/wf/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08")).toBe("/wf/:redacted");
    expect(redactPath("/oauth/callback/AbCdEfGhIjKlMnOpQrStUvWx")).toBe("/oauth/callback/:redacted");
  });

  it("keeps ordinary words, versions and file names", () => {
    expect(redactPath("/repos/example/openbot/releases/latest")).toBe("/repos/example/openbot/releases/latest");
    expect(redactPath("/download/OpenBot-0.76.1-arm64.dmg")).toBe("/download/OpenBot-0.76.1-arm64.dmg");
    expect(redactPath("/resolve/main/ggml-large-v3-turbo-q5_0.bin")).toBe("/resolve/main/ggml-large-v3-turbo-q5_0.bin");
    expect(redactPath("/")).toBe("/");
  });

  it("caps a very long path", () => {
    expect(redactPath(`/${"a".repeat(500)}`).length).toBeLessThanOrEqual(201);
  });
});

describe("initiator and entries", () => {
  it("tells the main process, a window and a worker apart", () => {
    expect(classifyInitiator({})).toBe("main");
    expect(classifyInitiator({ webContentsId: 3 })).toBe("renderer");
    expect(classifyInitiator({ webContents: {} })).toBe("renderer");
    expect(classifyInitiator({ resourceType: "serviceWorker" })).toBe("worker");
    expect(classifyInitiator({ resourceType: "sharedWorker", webContentsId: 3 })).toBe("worker");
  });

  it("builds a Chromium entry with the remote address, the status and no query", () => {
    expect(
      entryFromChromium(
        {
          url: "https://api.github.com/repos/a/b?access_token=zzz",
          method: "get",
          webContentsId: 1,
          statusCode: 200,
          ip: "140.82.1.1",
        },
        NOW,
      ),
    ).toEqual({
      at: NOW.toISOString(),
      method: "GET",
      host: "api.github.com",
      path: "/repos/a/b",
      initiator: "renderer",
      via: "chromium",
      ip: "140.82.1.1",
      status: 200,
    });
  });

  it("records only the net error code of a failed request", () => {
    const entry = entryFromChromium(
      { url: "https://x.test/a?b=1", method: "POST", error: "net::ERR_CONNECTION_REFUSED" },
      NOW,
    );
    expect(entry).toMatchObject({ error: "net::ERR_CONNECTION_REFUSED", initiator: "main" });
    expect(
      entryFromChromium({ url: "https://x.test/a", method: "GET", error: "something with a secret" }, NOW)?.error,
    ).toBe("error");
  });

  it("does not call a finished request or a WebSocket upgrade a failure", () => {
    for (const error of ["net::OK", "net::ERR_WS_UPGRADE"]) {
      const entry = entryFromChromium({ url: "https://a.test/x", method: "GET", error, statusCode: 200 }, NOW);
      expect(entry).not.toBeNull();
      expect(entry).not.toHaveProperty("error");
    }
  });

  it("skips non-network URLs", () => {
    expect(entryFromChromium({ url: "file:///a", method: "GET" }, NOW)).toBeNull();
  });

  it("keeps only the fields of an entry and writes one JSON line", () => {
    const entry = entryFromNode(
      { method: "post", origin: "https://analytics.example.com", path: "/api/track?k=secret" },
      "undici",
      NOW,
    );
    expect(entry).toEqual({
      at: NOW.toISOString(),
      method: "POST",
      host: "analytics.example.com",
      path: "/api/track",
      initiator: "main",
      via: "undici",
    });
    expect(entry).not.toBeNull();
    if (entry === null) return;
    expect(formatEntry(entry)).toBe(`${JSON.stringify(entry)}\n`);
    expect(JSON.stringify(entry)).not.toContain("secret");
  });
});

describe("log file header", () => {
  it("names the module and the process, and is one JSON line", () => {
    const line = formatHeader(NOW, 42);
    expect(line.endsWith("\n")).toBe(true);
    expect(JSON.parse(line)).toEqual({
      type: "request-log",
      marker: REQUEST_LOG_MODULE_MARKER,
      startedAt: NOW.toISOString(),
      pid: 42,
    });
  });
});

describe("Node-side messages", () => {
  it("reads the undici and http channel messages and rejects others", () => {
    expect(partsFromUndiciMessage({ request: { origin: "https://a.test", method: "GET", path: "/x?y=1" } })).toEqual({
      method: "GET",
      origin: "https://a.test",
      path: "/x?y=1",
    });
    expect(partsFromUndiciMessage({})).toBeNull();
    expect(
      partsFromHttpMessage({
        request: { protocol: "https:", host: "h.test", method: "GET", path: "/p", getHeader: () => "h.test:8443" },
      }),
    ).toEqual({ method: "GET", origin: "https://h.test:8443", path: "/p" });
    expect(partsFromHttpMessage({ request: { protocol: "https:", method: "GET", path: "/p" } })).toBeNull();
  });

  it("sees real fetch and node:http requests through diagnostics_channel", async () => {
    const entries: RequestLogEntry[] = [];
    const handlers: [string, (message: unknown) => void][] = [];
    subscribeNodeRequests({
      write: (entry) => entries.push(entry),
      now: () => NOW,
      sources: {
        subscribe: (channel, handler) => {
          handlers.push([channel, handler]);
          subscribe(channel, handler);
        },
      },
    });
    const server = createServer((_request, response) => response.end("ok"));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    try {
      await fetch(`http://127.0.0.1:${port}/fetched/0123456789abcdef0123456789abcdef?secret=1`);
      await new Promise<void>((done) => {
        get(`http://127.0.0.1:${port}/plain?secret=2`, (response) => {
          response.resume();
          response.on("end", done);
        });
      });
    } finally {
      for (const [channel, handler] of handlers) unsubscribe(channel, handler);
      await new Promise((done) => server.close(done));
    }
    expect(entries.map((entry) => [entry.via, entry.host, entry.path])).toEqual([
      ["undici", `127.0.0.1:${port}`, "/fetched/:redacted"],
      ["node-http", `127.0.0.1:${port}`, "/plain"],
    ]);
    expect(JSON.stringify(entries)).not.toContain("secret");
  });
});

describe("Chromium hooks", () => {
  it("attaches only the two observer events and logs what they report", () => {
    const entries: RequestLogEntry[] = [];
    const registered: string[] = [];
    const completed: ((details: ChromiumRequestDetails) => void)[] = [];
    const failed: ((details: ChromiumRequestDetails) => void)[] = [];
    subscribeChromiumRequests({
      write: (entry) => entries.push(entry),
      now: () => NOW,
      chromium: {
        onCompleted: (listener) => {
          registered.push("onCompleted");
          completed.push(listener);
        },
        onErrorOccurred: (listener) => {
          registered.push("onErrorOccurred");
          failed.push(listener);
        },
      },
    });
    expect(registered).toEqual(["onCompleted", "onErrorOccurred"]);
    completed[0]?.({ url: "https://a.test/ok?x=1", method: "GET", statusCode: 204 });
    failed[0]?.({ url: "https://b.test/no", method: "GET", error: "net::ERR_NAME_NOT_RESOLVED" });
    expect(entries.map((entry) => [entry.host, entry.status ?? entry.error])).toEqual([
      ["a.test", 204],
      ["b.test", "net::ERR_NAME_NOT_RESOLVED"],
    ]);
  });
});
