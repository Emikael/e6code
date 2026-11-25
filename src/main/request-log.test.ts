import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { createServer, get } from "node:http";
import { describe, expect, it } from "vitest";
import { INVALID_HOST } from "./request-host";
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
  redactTarget,
  subscribeChromiumRequests,
  subscribeNodeRequests,
} from "./request-log";

const NOW = new Date("2026-11-24T10:00:00.000Z");

describe("redactTarget", () => {
  it("keeps only the host: no query, no fragment, no user info", () => {
    expect(redactTarget("https://user:pass@API.Example.com/v1/me?token=abc&x=1#frag")).toEqual({
      host: "api.example.com",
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

  it("records a path only for an allowlisted fixed route, and the query never counts", () => {
    expect(redactTarget("https://a.test/health/live")).toEqual({ host: "a.test", path: "/health/live" });
    expect(redactTarget("https://a.test/v1/models?key=secret")).toEqual({ host: "a.test", path: "/v1/models" });
    expect(redactTarget("wss://a.test/v1/signal?ticket=secret")).toEqual({ host: "a.test", path: "/v1/signal" });
  });

  it("records nothing for a route that is not an exact allowlisted shape", () => {
    for (const path of [
      "/health/live/extra",
      "/health/live/",
      "/V1/models",
      "/v1/models/gpt-5",
      "/",
      "/anything/else",
    ]) {
      expect(redactTarget(`https://a.test${path}`)).toEqual({ host: "a.test" });
    }
  });
});

describe("an allowlisted route with a suffix records no path and leaves no trace of the suffix", () => {
  const cases: [string, string][] = [
    ["/v2/hosting/servers/abc", "abc"],
    ["/v1/marketplace/agents/x/y", "x/y"],
    ["/lookaside/muse/download/file.zip", "file.zip"],
    ["/v1/signal/ticket-9f8e7d", "ticket-9f8e7d"],
    ["/health/live.json", "live.json"],
    ["/track/user-4711", "user-4711"],
    ["/v1/models;jsessionid=ZZTOP", "ZZTOP"],
    ["/v1/models%2Fsecret-part", "secret-part"],
  ];

  for (const [path, suffix] of cases) {
    it(`for ${path}`, () => {
      expect(redactTarget(`https://host.test${path}`)).toEqual({ host: "host.test" });
      const chromium = entryFromChromium({ url: `https://host.test${path}`, method: "GET", statusCode: 200 }, NOW);
      const node = entryFromNode({ method: "GET", origin: "https://host.test", path }, "undici", NOW);
      for (const entry of [chromium, node]) {
        expect(entry).not.toBeNull();
        if (entry === null) continue;
        expect(entry).not.toHaveProperty("path");
        expect(formatEntry(entry)).not.toContain(suffix);
      }
    });
  }

  it("still records the exact route, with or without a query", () => {
    const entry = entryFromNode(
      { method: "GET", origin: "https://host.test", path: "/v2/hosting/servers/?page=2" },
      "undici",
      NOW,
    );
    expect(entry).toMatchObject({ host: "host.test", path: "/v2/hosting/servers/" });
  });
});

describe("a host with punctuation or look-alike characters is written as a fixed placeholder", () => {
  const cases: [string, string][] = [
    ["a semicolon", "https://evil;SENTINELONE.vendor.com/p"],
    ["a comma", "https://a,SENTINELCOMMA.com/p"],
    ["a closing bracket", "https://x)SENTINELTWO/p"],
    ["an opening bracket", "https://x(SENTINELPAREN.vendor.com/p"],
    ["an encoded semicolon", "https://evil%3BSENTINELTHREE.vendor.com/p"],
    ["an encoded dot", "https://SENTINELFOUR%2Evendor.com/p"],
    ["a full-width semicolon", "https://evil\uff1bSENTINELFIVE.vendor.com/p"],
    ["a Cyrillic look-alike letter", "https://SENTINELSIX\u0435.vendor.com/p"],
    ["a snowman", "https://SENTINELSEVEN\u2603.vendor.com/p"],
    ["an underscore", "https://sentinel_eight.vendor.com/p"],
    ["user info with a bad host", "https://user:SENTINELNINE@evil;h.vendor.com/p"],
    ["an empty label", "https://a..SENTINELTEN.com/p"],
    ["a leading dash", "https://-SENTINELELEVEN.vendor.com/p"],
  ];

  for (const [name, url] of cases) {
    it(`for ${name}`, () => {
      const sentinel = /sentinel[a-z]*/iu.exec(url)?.[0] ?? "sentinel";
      const target = redactTarget(url);
      expect(target).toEqual({ host: INVALID_HOST });
      const origin = url.slice(0, url.indexOf("/p"));
      const entries = [
        entryFromChromium({ url, method: "GET", webContentsId: 1, statusCode: 200 }, NOW),
        entryFromNode({ method: "GET", origin, path: "/p?q=1" }, "undici", NOW),
      ];
      for (const entry of entries) {
        expect(entry).not.toBeNull();
        if (entry === null) continue;
        const line = formatEntry(entry);
        expect(entry.host).toBe(INVALID_HOST);
        expect(entry).not.toHaveProperty("path");
        expect(line.toLowerCase()).not.toContain(sentinel.toLowerCase());
        for (const piece of [";", ")", "(", "%3B", "%2E", "\uff1b", "\u0435", "\u2603", "user:"])
          expect(line).not.toContain(piece);
      }
    });
  }

  it("never writes a path next to the placeholder, even for an allowlisted route", () => {
    expect(redactTarget("https://evil;x.vendor.com/v1/models")).toEqual({ host: INVALID_HOST });
  });

  it("keeps the real host of an ordinary, an IP and a punycode address", () => {
    expect(redactTarget("https://a-b.vendor.com:8443/health/live")).toEqual({
      host: "a-b.vendor.com:8443",
      path: "/health/live",
    });
    expect(redactTarget("http://127.0.0.1:3101/v1/signal")).toEqual({ host: "127.0.0.1:3101", path: "/v1/signal" });
    expect(redactTarget("https://[2001:db8::1]:3100/x")).toEqual({ host: "[2001:db8::1]:3100" });
    expect(redactTarget("https://xn--e1afmkfd.xn--p1ai/x")).toEqual({ host: "xn--e1afmkfd.xn--p1ai" });
  });
});

describe("an authority that is empty or ambiguous is never recovered", () => {
  const cases: [string, string][] = [
    ["an empty authority", "https:///SENTINELONE"],
    ["an empty authority with more slashes", "http:////SENTINELTWO/p"],
    ["backslashes after the scheme", "http:\\\\SENTINELTHREE"],
    ["one slash after the scheme", "http:/SENTINELFOUR"],
    ["no slash after the scheme", "https:SENTINELFIVE"],
    ["two @ in the authority", "https://a@b@SENTINELSIX.vendor.com/p"],
    ["an empty host after the @", "https://user@/SENTINELSEVEN"],
    ["a backslash in the authority", "https://SENTINELEIGHT.vendor.com\\path"],
    ["a space in the authority", "https://SENTINELNINE .vendor.com/p"],
    ["leading whitespace", " https://SENTINELTEN.vendor.com/p"],
  ];

  for (const [name, url] of cases) {
    it(`for ${name}`, () => {
      expect(redactTarget(url)).toEqual({ host: INVALID_HOST });
      const entry = entryFromChromium({ url, method: "GET", webContentsId: 1, statusCode: 200 }, NOW);
      expect(entry).not.toBeNull();
      if (entry === null) return;
      expect(entry.host).toBe(INVALID_HOST);
      expect(entry).not.toHaveProperty("path");
      expect(formatEntry(entry).toLowerCase()).not.toContain("sentinel");
    });
  }

  it("still accepts a single @ and a valid host", () => {
    expect(redactTarget("https://user:pw@ok.vendor.com/v1/models")).toEqual({
      host: "ok.vendor.com",
      path: "/v1/models",
    });
    expect(redactTarget("https://ok.vendor.com/v1/models")).toEqual({ host: "ok.vendor.com", path: "/v1/models" });
  });

  it("does not read a number written in another base as the host that the parser would make of it", () => {
    expect(redactTarget("http://0x7f.1/")).toEqual({ host: INVALID_HOST });
    expect(redactTarget("http://127.0.0.1:3100/")).toEqual({ host: "127.0.0.1:3100" });
  });
});

describe("a Node request target is checked as the Node request gave it, before any URL resolution", () => {
  const node = (origin: string, path: string, method = "GET") => entryFromNode({ method, origin, path }, "undici", NOW);

  const invalid: [string, string, string][] = [
    ["a Unicode origin and a path that is not a slash", "https://SENTINELA\u0435.vendor.com", "foo"],
    ["a Unicode origin and a star", "https://SENTINELB\u0435.vendor.com", "*"],
    ["a percent-encoded origin and a star", "https://evil%3BSENTINELC.vendor.com", "*"],
    ["an encoded dot in the origin and a path", "https://qa%2ESENTINELD.vendor.com", "foo"],
    ["an empty authority in the origin", "https://", "/v1/models"],
    ["backslashes in the origin", "http:\\\\SENTINELE", "/v1/models"],
    ["two @ in the origin", "https://a@b@SENTINELF.vendor.com", "/v1/models"],
    ["an absolute path with a Unicode label", "https://ok.vendor.com", "https://SENTINELG\u0435.example-x.com/p"],
    ["an absolute path with an encoded dot", "https://ok.vendor.com", "https://qa%2ESENTINELH.example-x.com/p"],
    ["an absolute path with an empty authority", "https://ok.vendor.com", "https:///SENTINELI"],
    ["an absolute path with a bad host", "https://ok.vendor.com", "https://evil;SENTINELJ.example-x.com/p"],
  ];

  for (const [name, origin, path] of invalid) {
    it(`gives the placeholder for ${name}`, () => {
      const entry = node(origin, path);
      expect(entry).not.toBeNull();
      if (entry === null) return;
      expect(entry.host).toBe(INVALID_HOST);
      expect(entry).not.toHaveProperty("path");
      const line = formatEntry(entry);
      expect(line.toLowerCase()).not.toContain("sentinel");
      for (const piece of ["xn--", "%2E", "%3B", "\u0435"]) expect(line).not.toContain(piece);
    });
  }

  it("keeps a valid host for OPTIONS * and never records a path", () => {
    const entry = node("https://ok.vendor.com:8443", "*", "options");
    expect(entry).toMatchObject({ method: "OPTIONS", host: "ok.vendor.com:8443" });
    expect(entry).not.toHaveProperty("path");
  });

  const badTargets: [string, string, string?][] = [
    ["a backslash form", String.raw`http:\\QASlash84`],
    ["one slash after the scheme", "http:/QAOneSlash85"],
    ["no slash after the scheme", "http:QANoSlash86"],
    ["a bare word", "QABareWord87"],
    ["a relative path", "v1/models"],
    ["a star with GET", "*", "GET"],
    ["a star with POST", "*", "POST"],
    ["a star with CONNECT", "*", "CONNECT"],
    ["an empty target", ""],
    ["a query only", "?QAQuery88"],
  ];

  for (const [name, path, method] of badTargets) {
    it(`never falls back to the origin for ${name}, whatever the origin is`, () => {
      for (const origin of ["https://good.example-x.com", "https://good.example-x.com:8443"]) {
        const entry = node(origin, path, method ?? "GET");
        expect(entry).not.toBeNull();
        if (entry === null) continue;
        expect(entry.host).toBe(INVALID_HOST);
        expect(entry).not.toHaveProperty("path");
        const line = formatEntry(entry);
        expect(line).not.toContain("good.example-x.com");
        expect(line.toLowerCase()).not.toContain("qa");
        expect(line).toContain(INVALID_HOST);
      }
    });
  }

  it("records the authority of a CONNECT target when it passes the strict host rule", () => {
    for (const target of ["host.vendor.com:443", "127.0.0.1:3100", "[2001:db8::1]:443", "a-b.vendor.com:8443"]) {
      for (const method of ["CONNECT", "connect"]) {
        const entry = node("https://proxy.example-x.com", target, method);
        expect(entry).toMatchObject({ method: "CONNECT", host: target });
        expect(entry).not.toHaveProperty("path");
      }
    }
  });

  it("takes a CONNECT host from its own target, not from the origin", () => {
    expect(node("https://SENTINELCA\u0435.vendor.com", "ok.vendor.com:443", "CONNECT")?.host).toBe("ok.vendor.com:443");
    expect(node("https://ok.vendor.com", "evil;SENTINELCB.vendor.com:443", "CONNECT")?.host).toBe(INVALID_HOST);
  });

  it("gives the placeholder for a CONNECT target that is not a valid authority-form host and port", () => {
    for (const target of [
      "evil;SENTINELCC.vendor.com:443",
      "SENTINELCD\u0435.vendor.com:443",
      "evil%3BSENTINELCE.vendor.com:443",
      "SENTINELCF.vendor.com",
      "SENTINELCG.vendor.com:99999",
      "SENTINELCH.vendor.com:",
      "user@SENTINELCI.vendor.com:443",
      "Upper.SENTINELCJ.vendor.com:443",
      "/SENTINELCK",
      "https://SENTINELCL.vendor.com:443",
      "SENTINELCM.vendor.com:443/path",
      "",
    ]) {
      const entry = node("https://ok.vendor.com", target, "CONNECT");
      expect(entry, target).not.toBeNull();
      expect(entry?.host, target).toBe(INVALID_HOST);
      expect(entry).not.toHaveProperty("path");
      expect(entry === null ? "" : formatEntry(entry).toLowerCase(), target).not.toContain("sentinel");
    }
  });

  it("keeps the origin host for an origin-form path and for OPTIONS *, and nothing else", () => {
    expect(node("https://ok.vendor.com", "/v1/models?x=1")).toMatchObject({
      host: "ok.vendor.com",
      path: "/v1/models",
    });
    const star = node("https://ok.vendor.com:8443", "*", "OPTIONS");
    expect(star).toMatchObject({ method: "OPTIONS", host: "ok.vendor.com:8443" });
    expect(star).not.toHaveProperty("path");
  });

  it("uses the host of a valid absolute-form target, with its allowlisted route", () => {
    expect(node("https://ok.vendor.com", "https://other.vendor.com/v1/models?x=1")).toMatchObject({
      host: "other.vendor.com",
      path: "/v1/models",
    });
  });

  it("still logs an ordinary request, and an unsupported origin is not logged at all", () => {
    expect(node("https://ok.vendor.com", "/v1/models?x=1")).toMatchObject({
      host: "ok.vendor.com",
      path: "/v1/models",
    });
    expect(node("ftp://ok.vendor.com", "/x")).toBeNull();
  });

  it("applies the same rule to the host header of a node:http request", () => {
    const parts = partsFromHttpMessage({
      request: {
        protocol: "https:",
        host: "x",
        method: "GET",
        path: "*",
        getHeader: () => "SENTINELK\u0435.vendor.com",
      },
    });
    expect(parts).not.toBeNull();
    if (parts === null) return;
    const entry = entryFromNode(parts, "node-http", NOW);
    expect(entry?.host).toBe(INVALID_HOST);
    expect(JSON.stringify(entry).toLowerCase()).not.toContain("sentinel");
  });
});

describe("a Node origin must be an origin and nothing else", () => {
  const badAuthorities = [
    "good.example/v1/models",
    "good.example?x",
    "good.example#x",
    "u@good.example",
    "good.example/",
    "good.example/v1/models;x",
    "good.example\\path",
    "good.example /v1/models",
    "good.example:8443/v1/models",
    "GOOD\u212A.example",
    "good%2Eexample",
    "",
  ];
  const shapes: [string, string][] = [
    ["OPTIONS", "*"],
    ["GET", "/v1/models"],
    ["GET", "/health/live"],
    ["POST", "/x"],
  ];

  function expectBlocked(entry: ReturnType<typeof entryFromNode>) {
    expect(entry).not.toBeNull();
    if (entry === null) return;
    expect(entry.host).toBe(INVALID_HOST);
    expect(entry).not.toHaveProperty("path");
    const line = formatEntry(entry);
    expect(line).not.toContain("good");
    expect(line).not.toContain("/v1/models");
    expect(line).not.toContain("/health/live");
  }

  for (const header of badAuthorities) {
    for (const [method, path] of shapes) {
      it(`blocks the Host header ${JSON.stringify(header)} with ${method} ${path}`, () => {
        const parts = partsFromHttpMessage({
          request: { protocol: "https:", host: "ignored.example", method, path, getHeader: () => header || undefined },
        });
        if (header === "") {
          expect(parts?.origin).toBe("https://ignored.example");
          return;
        }
        expect(parts).not.toBeNull();
        if (parts === null) return;
        expectBlocked(entryFromNode(parts, "node-http", NOW));
      });
    }
  }

  for (const authority of badAuthorities.filter((value) => value !== "")) {
    for (const [method, path] of shapes) {
      it(`blocks the undici origin ${JSON.stringify(`https://${authority}`)} with ${method} ${path}`, () => {
        const parts = partsFromUndiciMessage({ request: { origin: `https://${authority}`, method, path } });
        expect(parts).not.toBeNull();
        if (parts === null) return;
        expectBlocked(entryFromNode(parts, "undici", NOW));
      });
    }
  }

  it("blocks a bad origin that is given straight to the entry builder, whatever follows", () => {
    for (const origin of [
      "https://good.example/v1/models",
      "https://good.example?x",
      "https://u@good.example",
      "https://good.example/",
    ]) {
      expectBlocked(entryFromNode({ method: "OPTIONS", origin, path: "*" }, "undici", NOW));
      expectBlocked(entryFromNode({ method: "GET", origin, path: "/v1/models" }, "undici", NOW));
    }
  });

  function httpEntry(header: string, method: string, path: string) {
    const parts = partsFromHttpMessage({
      request: { protocol: "https:", host: "x", method, path, getHeader: () => header },
    });
    if (parts === null) throw new Error("The Host header was not read.");
    return entryFromNode(parts, "node-http", NOW);
  }

  it("still gives the host only for OPTIONS * and the host plus route for an origin-form path, for a valid Host header", () => {
    for (const header of [
      "good.example",
      "good.example:8443",
      "Good.Example",
      "[2001:db8::1]:8443",
      "127.0.0.1:3100",
    ]) {
      const host = header.toLowerCase();
      const star = httpEntry(header, "OPTIONS", "*");
      expect(star).toMatchObject({ host, method: "OPTIONS" });
      expect(star).not.toHaveProperty("path");
      expect(httpEntry(header, "GET", "/v1/models?q=1")).toMatchObject({ host, path: "/v1/models" });
    }
  });

  it("gives the same answers for a valid undici origin", () => {
    for (const origin of ["https://good.example", "https://good.example:8443", "http://127.0.0.1:3100"]) {
      const host = origin.replace(/^https?:\/\//u, "");
      const star = entryFromNode({ method: "OPTIONS", origin, path: "*" }, "undici", NOW);
      expect(star).toMatchObject({ host });
      expect(star).not.toHaveProperty("path");
      expect(entryFromNode({ method: "GET", origin, path: "/v1/models" }, "undici", NOW)).toMatchObject({
        host,
        path: "/v1/models",
      });
    }
  });

  it("drops the default port of the scheme for a valid origin and leaves an unsupported scheme unlogged", () => {
    expect(
      entryFromNode({ method: "OPTIONS", origin: "https://good.example:443", path: "*" }, "undici", NOW)?.host,
    ).toBe("good.example");
    expect(entryFromNode({ method: "GET", origin: "ftp://good.example", path: "/x" }, "undici", NOW)).toBeNull();
    expect(entryFromNode({ method: "GET", origin: "garbage", path: "/x" }, "undici", NOW)).toBeNull();
  });
});

describe("a request with a network scheme is never dropped, even when its host cannot be parsed", () => {
  const schemes = ["http", "https", "ws", "wss"];
  const oddHosts = [
    "foo.123",
    "a.0x1f",
    "1.2.3.999",
    "999.1",
    "foo.1.2",
    "0x7f.0x0.0x0.0x1",
    "1.2.3.4.5",
    "[zz]",
    "[::1",
    "a.com:99999",
  ];

  for (const scheme of schemes) {
    it(`redactTarget gives the placeholder and no path for odd ${scheme} URLs, and never null`, () => {
      for (const host of oddHosts) {
        for (const tail of ["", "/", "/v1/models", "/v1/models?x=1#f"]) {
          const url = `${scheme}://${host}${tail}`;
          expect(redactTarget(url), url).toEqual({ host: INVALID_HOST });
          expect(redactTarget(url.replace(scheme, scheme.toUpperCase())), url).toEqual({ host: INVALID_HOST });
        }
      }
    });
  }

  it("redactTarget never returns null for anything that starts with a network scheme", () => {
    for (const url of [
      "http:",
      "https:",
      "ws:",
      "wss:",
      "http://",
      "http://[",
      "https://a b",
      "https://a.com:99999",
      "https://%",
      "wss://\u0000",
      "https://a.com:/v1/models",
      "https://ok.vendor.com:8443/v1/models",
      " https://ok.vendor.com",
    ]) {
      expect(redactTarget(url), url).not.toBeNull();
    }
    expect(redactTarget("https://a.com:/v1/models")).toEqual({ host: "a.com", path: "/v1/models" });
    expect(redactTarget("file:///etc/hosts")).toBeNull();
    expect(redactTarget("ftp://a.com/x")).toBeNull();
    expect(redactTarget("data:text/plain,hi")).toBeNull();
  });

  const shapes: [string, string][] = [
    ["OPTIONS", "*"],
    ["GET", "/v1/models"],
    ["POST", "/health/live"],
  ];

  function expectMasked(entry: ReturnType<typeof entryFromNode>) {
    expect(entry).not.toBeNull();
    if (entry === null) return;
    expect(entry.host).toBe(INVALID_HOST);
    expect(entry).not.toHaveProperty("path");
    expect(formatEntry(entry)).not.toContain("/v1/models");
  }

  for (const scheme of schemes) {
    for (const host of oddHosts.filter((value) => !value.includes("[") && !value.includes(":"))) {
      it(`logs ${scheme}://${host} as the placeholder through both adapters, for * and for origin-form and absolute-form targets`, () => {
        for (const [method, path] of shapes) {
          const http = partsFromHttpMessage({
            request: { protocol: `${scheme}:`, host: "x", method, path, getHeader: () => host },
          });
          expect(http).not.toBeNull();
          if (http !== null) expectMasked(entryFromNode(http, "node-http", NOW));
          const undici = partsFromUndiciMessage({ request: { origin: `${scheme}://${host}`, method, path } });
          expect(undici).not.toBeNull();
          if (undici !== null) expectMasked(entryFromNode(undici, "undici", NOW));
        }
        expectMasked(
          entryFromNode(
            { method: "GET", origin: "https://ok.vendor.com", path: `${scheme}://${host}/v1/models` },
            "undici",
            NOW,
          ),
        );
        expectMasked(
          entryFromNode(
            { method: "GET", origin: `${scheme}://${host}`, path: `${scheme}://${host}/v1/models` },
            "undici",
            NOW,
          ),
        );
      });
    }
  }

  it("keeps an absolute-form target with another scheme from being dropped when the origin is a network origin", () => {
    for (const path of ["ftp://ok.vendor.com/x", "file:///x", "gopher://a.com/x"]) {
      const entry = entryFromNode({ method: "GET", origin: "https://ok.vendor.com", path }, "undici", NOW);
      expect(entry, path).not.toBeNull();
      expect(entry?.host, path).toBe(INVALID_HOST);
    }
  });

  it("logs a node:http request that has no Host header and no host at all, as the placeholder", () => {
    for (const scheme of ["http:", "https:", "ws:", "wss:"]) {
      const parts = partsFromHttpMessage({ request: { protocol: scheme, method: "GET", path: "/v1/models" } });
      expect(parts).not.toBeNull();
      if (parts === null) continue;
      expectMasked(entryFromNode(parts, "node-http", NOW));
    }
    const other = partsFromHttpMessage({ request: { protocol: "ftp:", method: "GET", path: "/x" } });
    expect(other === null ? null : entryFromNode(other, "node-http", NOW)).toBeNull();
  });

  it("still does not log an origin that is not a network origin", () => {
    expect(entryFromNode({ method: "GET", origin: "ftp://ok.vendor.com", path: "/x" }, "undici", NOW)).toBeNull();
    expect(entryFromNode({ method: "GET", origin: "garbage", path: "https://a.com/x" }, "undici", NOW)).toBeNull();
  });
});

describe("only the default port of the actual scheme is dropped", () => {
  it("keeps :443 on http and :80 on https, and drops each scheme's own default", () => {
    expect(redactTarget("http://host.vendor.com:443/x")?.host).toBe("host.vendor.com:443");
    expect(redactTarget("https://host.vendor.com:80/x")?.host).toBe("host.vendor.com:80");
    expect(redactTarget("ws://host.vendor.com:443/x")?.host).toBe("host.vendor.com:443");
    expect(redactTarget("wss://host.vendor.com:80/x")?.host).toBe("host.vendor.com:80");
    expect(redactTarget("http://host.vendor.com:80/x")?.host).toBe("host.vendor.com");
    expect(redactTarget("https://host.vendor.com:443/x")?.host).toBe("host.vendor.com");
    expect(redactTarget("ws://host.vendor.com:80/x")?.host).toBe("host.vendor.com");
    expect(redactTarget("wss://host.vendor.com:443/x")?.host).toBe("host.vendor.com");
  });

  it("does the same for a Node request", () => {
    expect(
      entryFromNode({ method: "GET", origin: "http://host.vendor.com:443", path: "/x" }, "undici", NOW)?.host,
    ).toBe("host.vendor.com:443");
    expect(
      entryFromNode({ method: "GET", origin: "https://host.vendor.com:443", path: "/x" }, "undici", NOW)?.host,
    ).toBe("host.vendor.com");
  });
});

describe("the written line leaves no trace of a path secret", () => {
  const secrets: [string, string][] = [
    ["a token-like segment", "/bot123456789:AAFh7sKq3LmN0pQrStUvWxYz12345678/sendMessage"],
    ["a Slack webhook", "/services/T0123ABCD/B0456EFGH/xJ3kLmN9pQrStUvWxYz1234"],
    ["a Discord webhook", "/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdef"],
    ["a file name", "/download/OpenBot-0.76.1-secret-arm64.dmg"],
    ["a short id", "/u/1086321"],
    ["a short token", "/invite/k3x9"],
    ["a UUID", "/v1/webhooks/0f3c9d2e-4b1a-4c55-9a87-2f6d1e0b7c34"],
    ["an unknown path", "/some/unknown/route"],
    ["a hex digest", "/wf/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"],
  ];

  for (const [name, path] of secrets) {
    it(`for ${name}`, () => {
      const url = `https://host.test${path}?token=queryvalue#fragment`;
      const chromium = entryFromChromium({ url, method: "GET", webContentsId: 1, statusCode: 200 }, NOW);
      const node = entryFromNode(
        { method: "GET", origin: "https://host.test", path: `${path}?token=queryvalue` },
        "undici",
        NOW,
      );
      for (const entry of [chromium, node]) {
        expect(entry).not.toBeNull();
        if (entry === null) continue;
        const line = formatEntry(entry);
        expect(entry).not.toHaveProperty("path");
        expect(line).toContain("host.test");
        for (const piece of path.split("/").filter((segment) => segment.length >= 4)) expect(line).not.toContain(piece);
        expect(line).not.toContain("queryvalue");
        expect(line).not.toContain("fragment");
      }
    });
  }
});

describe("initiator and entries", () => {
  it("tells a request that belongs to a window from one that does not", () => {
    expect(classifyInitiator({})).toBe("main");
    expect(classifyInitiator({ webContentsId: 3 })).toBe("renderer");
    expect(classifyInitiator({ webContents: {} })).toBe("renderer");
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
    expect(partsFromHttpMessage({ request: { protocol: "https:", method: "GET", path: "/p" } })).toEqual({
      method: "GET",
      origin: "https://",
      path: "/p",
    });
    expect(partsFromHttpMessage({ request: { method: "GET", path: "/p" } })).toBeNull();
  });

  it("sees real fetch and node:http requests through diagnostics_channel", async () => {
    const entries: RequestLogEntry[] = [];
    const handlers: [string, (message: unknown) => void][] = [];
    subscribeNodeRequests({
      write: (entry) => entries.push(entry),
      writePeer: () => undefined,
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
      ["undici", `127.0.0.1:${port}`, undefined],
      ["node-http", `127.0.0.1:${port}`, undefined],
    ]);
    expect(JSON.stringify(entries)).not.toContain("secret");
  });
});

describe("Chromium hooks", () => {
  it("attaches only the observer events, and logs what the completion and failure report", () => {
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

  const SESSION = "6f2b0a1e-3c4d-4e5f-8a9b-0c1d2e3f4a5b";

  function chromiumHooks(session = SESSION) {
    const entries: RequestLogEntry[] = [];
    const sent: ((details: ChromiumRequestDetails) => void)[] = [];
    const completed: ((details: ChromiumRequestDetails) => void)[] = [];
    const failed: ((details: ChromiumRequestDetails) => void)[] = [];
    subscribeChromiumRequests({
      write: (entry) => entries.push(entry),
      now: () => NOW,
      session,
      chromium: {
        onSendHeaders: (listener) => sent.push(listener),
        onCompleted: (listener) => completed.push(listener),
        onErrorOccurred: (listener) => failed.push(listener),
      },
    });
    return { entries, sent: sent[0], completed: completed[0], failed: failed[0] };
  }

  it("writes one attempt record when the headers are sent, before anything completes", () => {
    const { entries, sent } = chromiumHooks();
    const at = new Date("2026-11-24T09:59:50.000Z");
    sent?.({ id: 7, timestamp: at.getTime(), url: "https://a.test/slow.png?token=1", method: "get", webContentsId: 3 });
    expect(entries).toEqual([
      {
        at: at.toISOString(),
        method: "GET",
        host: "a.test",
        initiator: "renderer",
        via: "chromium",
        phase: "sent",
        session: SESSION,
        id: 7,
      },
    ]);
  });

  it("redacts an attempt like every entry: no query, no unlisted path, no status or address", () => {
    const { entries, sent } = chromiumHooks();
    sent?.({
      id: 1,
      url: "https://user:pw@a.test/private/secret-path?k=v",
      method: "GET",
      statusCode: 200,
      ip: "203.0.113.9",
    });
    expect(entries).toHaveLength(1);
    const text = JSON.stringify(entries[0]);
    expect(text).not.toMatch(/secret|private|k=v|user|pw|203\.0\.113\.9/u);
    expect(entries[0]?.status).toBeUndefined();
    expect(entries[0]?.ip).toBeUndefined();
  });

  it("writes no attempt for a request with a scheme that is not a network one, or with no id", () => {
    const { entries, sent } = chromiumHooks();
    sent?.({ id: 1, url: "file:///a", method: "GET" });
    sent?.({ url: "https://a.test/x", method: "GET" });
    expect(entries).toEqual([]);
  });

  it("writes the completion and the failure under the same session and id, so they can be joined to the attempt", () => {
    const { entries, completed, failed } = chromiumHooks();
    completed?.({ id: 7, url: "https://a.test/ok", method: "GET", statusCode: 200 });
    failed?.({ id: 8, url: "https://b.test/no", method: "GET", error: "net::ERR_NAME_NOT_RESOLVED" });
    expect(entries.map((entry) => [entry.session, entry.id, entry.phase])).toEqual([
      [SESSION, 7, undefined],
      [SESSION, 8, undefined],
    ]);
  });

  it("uses a session of its own when none is given, so its ids never meet those of the Node requests", () => {
    const first: RequestLogEntry[] = [];
    const second: RequestLogEntry[] = [];
    for (const target of [first, second])
      subscribeChromiumRequests({
        write: (entry) => target.push(entry),
        now: () => NOW,
        chromium: {
          onSendHeaders: (listener) => listener({ id: 1, url: "https://a.test/x", method: "GET" }),
          onCompleted: () => undefined,
          onErrorOccurred: () => undefined,
        },
      });
    expect(first[0]?.session).toMatch(/^[0-9a-f-]{36}$/u);
    expect(first[0]?.session).not.toBe(second[0]?.session);
  });
});

describe("a name with a terminal DNS dot", () => {
  const NODE_NOW = new Date("2026-11-24T10:00:00.000Z");

  it.each([
    ["https://api.openbot.run./v1/models", "api.openbot.run"],
    ["https://API.OpenBot.Site.:8443/x", "api.openbot.site:8443"],
    ["https://example.com./", "example.com"],
  ])("is logged as the name without the dot: %s", (url, host) => {
    expect(redactTarget(url)?.host).toBe(host);
    expect(entryFromChromium({ url, method: "GET", statusCode: 200 }, NOW)?.host).toBe(host);
  });

  it("is dropped from a Node request in origin form, absolute form and CONNECT", () => {
    expect(
      entryFromNode({ method: "GET", origin: "https://api.openbot.run.", path: "/v1/models" }, "undici", NODE_NOW)
        ?.host,
    ).toBe("api.openbot.run");
    expect(
      entryFromNode(
        { method: "GET", origin: "http://x", path: "https://api.openbot.run./v1/models" },
        "node-http",
        NODE_NOW,
      )?.host,
    ).toBe("api.openbot.run");
    expect(
      entryFromNode({ method: "CONNECT", origin: "http://x", path: "api.openbot.run.:443" }, "node-http", NODE_NOW)
        ?.host,
    ).toBe("api.openbot.run:443");
  });

  it.each(["https://api.openbot.run../", "https://./", "https://-a.openbot.run./", "https://a b.openbot.run./"])(
    "is not a way to make a bad name valid: %s",
    (url) => {
      expect(redactTarget(url)?.host).toBe(INVALID_HOST);
    },
  );
});
