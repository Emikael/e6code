import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  APPS_LIST_SHOWN,
  BACK_TO_APPS_TARGET,
  catalogIconHosts,
  combineIconVerdicts,
  FIRST_PLUGIN_ROW_TARGET,
  MARKETPLACE_ICON_PROBE,
  marketplaceIconVerdict,
  marketplaceRequestVerdict,
  pluginPageShown,
  readRowTarget,
  waitForPage,
} from "./e6-marketplace-icons";

interface Page {
  images: string[];
  resources: string[];
  placeholders: number;
}

function probe(page: Page): string {
  return String(
    runInNewContext(MARKETPLACE_ICON_PROBE, {
      URL,
      location: { href: "http://localhost:5173/", origin: "http://localhost:5173" },
      document: {
        images: page.images.map((currentSrc) => ({ currentSrc, src: currentSrc })),
        querySelectorAll: () => Array.from({ length: page.placeholders }),
      },
      performance: { getEntriesByType: () => page.resources.map((name) => ({ name })) },
    }),
  );
}

describe("the probe of what the Marketplace page loads", () => {
  it("reports no remote address when everything is on this computer or inline", () => {
    const value = probe({
      images: ["data:image/png;base64,AAAA", "blob:http://localhost:5173/x"],
      resources: ["http://localhost:5173/src/main.tsx", "http://127.0.0.1:5173/a.css", "openbot-avatar://local/a"],
      placeholders: 12,
    });
    expect(marketplaceIconVerdict(value)).toMatchObject({ ok: true });
  });

  it("names a remote image and a remote favicon, each once, and fails", () => {
    const value = probe({
      images: ["https://cdn.example.test/a.png"],
      resources: ["https://cdn.example.test/a.png", "https://www.example.test/favicon.ico"],
      placeholders: 12,
    });
    const verdict = marketplaceIconVerdict(value);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("cdn.example.test");
    expect(verdict.detail).toContain("www.example.test");
  });

  it("fails when no placeholder was drawn, so the check cannot pass on an empty page", () => {
    const verdict = marketplaceIconVerdict(probe({ images: [], resources: [], placeholders: 0 }));
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toMatch(/no app mark/iu);
  });

  it("fails when the page did not answer with a result", () => {
    expect(marketplaceIconVerdict(null).ok).toBe(false);
    expect(marketplaceIconVerdict("not json").ok).toBe(false);
  });
});

describe("the gate's verdict", () => {
  it("requires the Marketplace icon step in the first run, and the step is written by the Marketplace step", () => {
    const source = readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
    expect(source).toMatch(/const DEFAULT_REQUIRED = \[[^\]]*"marketplace-icons"/u);
    expect(source).toMatch(/step\("marketplace-icons", icons\.ok, icons\.detail\)/u);
    expect(source).toMatch(/PHASE_ONE_REQUIRED = \["fresh-onboarding", \.\.\.DEFAULT_REQUIRED\]/u);
  });
});

const CATALOG = `
  iconUrl: "https://cdn.prod.website-files.com/a.png",
  server: { transport: "http", url: "https://mcp.linear.app/mcp" },
  iconUrl: "https://avatars.githubusercontent.com/u/1?v=4",
  iconUrl: "https://mcp.linear.app/favicon.ico",
  iconUrl: null,
  server: { transport: "stdio", command: "npx" },
  iconUrl: "http://insecure.example.test/a.png",
`;

describe("the hosts that vendors serve icons from", () => {
  it("are read from the catalog's icon addresses, and keep a host that an MCP server shares: Connect is never pressed", () => {
    expect([...catalogIconHosts(CATALOG)].sort()).toEqual([
      "avatars.githubusercontent.com",
      "cdn.prod.website-files.com",
      "mcp.linear.app",
    ]);
  });
});

describe("the requests that the app made during the Marketplace steps", () => {
  const window = { from: "2026-01-01T00:00:10.000Z", to: "2026-01-01T00:00:20.000Z" };
  const iconHosts = new Set(["cdn.prod.website-files.com", "avatars.githubusercontent.com"]);
  const entry = (at: string, host: string, initiator: "main" | "renderer") => ({ at, host, initiator });

  it("pass when the window holds only loopback requests of the renderer and unrelated requests of main", () => {
    const verdict = marketplaceRequestVerdict({
      entries: [
        entry("2026-01-01T00:00:12.000Z", "127.0.0.1", "renderer"),
        entry("2026-01-01T00:00:13.000Z", "localhost", "renderer"),
        entry("2026-01-01T00:00:14.000Z", "registry.npmjs.org", "main"),
        entry("2026-01-01T00:00:05.000Z", "cdn.prod.website-files.com", "renderer"),
        entry("2026-01-01T00:00:25.000Z", "cdn.prod.website-files.com", "main"),
      ],
      window,
      iconHosts,
    });
    expect(verdict.ok).toBe(true);
  });

  it("fail on any renderer request to a host off this computer, whatever it is", () => {
    const verdict = marketplaceRequestVerdict({
      entries: [entry("2026-01-01T00:00:12.000Z", "www.example.test", "renderer")],
      window,
      iconHosts,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("www.example.test");
  });

  it("fail on a request of the main process to a vendor's icon host, as an app-scheme fetch would make", () => {
    const verdict = marketplaceRequestVerdict({
      entries: [entry("2026-01-01T00:00:15.000Z", "avatars.githubusercontent.com", "main")],
      window,
      iconHosts,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("avatars.githubusercontent.com");
  });

  it("fail when the Marketplace steps left no window, so the evidence cannot be scoped", () => {
    expect(marketplaceRequestVerdict({ entries: [], window: null, iconHosts }).ok).toBe(false);
  });

  it("count the window's loopback requests, so an empty log cannot pass for a checked one", () => {
    const verdict = marketplaceRequestVerdict({
      entries: [entry("2026-01-01T00:00:12.000Z", "127.0.0.1", "renderer")],
      window,
      iconHosts,
    });
    expect(verdict.detail).toMatch(/1 request/u);
    expect(marketplaceRequestVerdict({ entries: [], window, iconHosts }).ok).toBe(false);
  });
});

describe("the surfaces that the Marketplace step checks", () => {
  it("fails when any surface fails, and names each one", () => {
    const verdict = combineIconVerdicts([
      { label: "the Apps list", ok: true, detail: "fine" },
      { label: "an app page", ok: false, detail: "loaded https://x.test" },
    ]);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("the Apps list");
    expect(verdict.detail).toContain("an app page");
  });

  it("passes only when every surface passes, and fails with none", () => {
    expect(combineIconVerdicts([{ label: "a", ok: true, detail: "x" }]).ok).toBe(true);
    expect(combineIconVerdicts([]).ok).toBe(false);
  });

  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });

  it("points at the middle of the row button of the first app that has a generated mark, and names it, without pressing", () => {
    const presses: string[] = [];
    const hit = {
      click: () => presses.push("dom click"),
      scrollIntoView: () => undefined,
      getBoundingClientRect: () => box(100, 200, 400, 60),
    };
    const name = { textContent: " Coda " };
    const row = {
      querySelector: (selector: string) =>
        selector.includes("hit") ? hit : selector.includes("row-name") ? name : null,
    };
    const mark = { closest: (selector: string) => (selector.includes("marketplace-app-row") ? row : null) };
    const document = { querySelector: (selector: string) => (selector.includes("placeholder") ? mark : null) };
    const answer = String(runInNewContext(FIRST_PLUGIN_ROW_TARGET, { document }));
    expect(readRowTarget(answer)).toEqual({ name: "Coda", x: 300, y: 230 });
    expect(presses).toEqual([]);
  });

  it("reports that there was no app to press when no row has a generated mark", () => {
    const answer = String(runInNewContext(FIRST_PLUGIN_ROW_TARGET, { document: { querySelector: () => null } }));
    expect(JSON.parse(answer)).toEqual({ status: "none" });
    expect(readRowTarget(answer)).toBeNull();
  });

  it("points at the middle of the first button of the Marketplace navigation to go back, without pressing", () => {
    const presses: string[] = [];
    const button = {
      click: () => presses.push("dom click"),
      scrollIntoView: () => undefined,
      getBoundingClientRect: () => box(10, 20, 80, 40),
    };
    const document = { querySelector: () => button };
    expect(JSON.parse(String(runInNewContext(BACK_TO_APPS_TARGET, { document })))).toEqual({ x: 50, y: 40 });
    expect(presses).toEqual([]);
    expect(
      JSON.parse(String(runInNewContext(BACK_TO_APPS_TARGET, { document: { querySelector: () => null } }))),
    ).toBeNull();
  });

  it("is written into the Marketplace step: three surfaces, the scoped request window and its own required step", () => {
    const source = readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
    expect(source).toMatch(/combineIconVerdicts\(/u);
    expect(source).toMatch(/marketplaceRequestVerdict\(/u);
    expect(source).toMatch(/const DEFAULT_REQUIRED = \[[^\]]*"marketplace-requests"/u);
  });
});

describe("the answer of the row lookup", () => {
  it("names the app and the point to press", () => {
    expect(readRowTarget(JSON.stringify({ status: "found", name: "Figma", x: 5, y: 6 }))).toEqual({
      name: "Figma",
      x: 5,
      y: 6,
    });
  });

  it("names nothing when no app was found, or the answer is unreadable or incomplete", () => {
    expect(readRowTarget(JSON.stringify({ status: "none" }))).toBeNull();
    expect(readRowTarget(JSON.stringify({ status: "found", name: "", x: 1, y: 1 }))).toBeNull();
    expect(readRowTarget(JSON.stringify({ status: "found", name: "A" }))).toBeNull();
    expect(readRowTarget("opened")).toBeNull();
    expect(readRowTarget(null)).toBeNull();
  });
});

describe("the proof that an app page opened, and that the list came back", () => {
  interface Page {
    page: { textContent: string } | null;
    rows: number;
  }
  const dom = ({ page, rows }: Page) => ({
    querySelector: (selector: string) => {
      if (selector.includes("marketplace-plugin-page")) return page;
      return selector.includes("marketplace-app-row") && rows > 0 ? {} : null;
    },
  });

  it("holds only for the page of the app that was opened: its own content names it, and the list is gone", () => {
    const shown = (state: Page, name: string) => runInNewContext(pluginPageShown(name), { document: dom(state) });
    expect(shown({ page: { textContent: "Coda Docs, pages and tables" }, rows: 0 }, "Coda")).toBe(true);
    expect(shown({ page: { textContent: "Craft Notes" }, rows: 0 }, "Coda")).toBe(false);
    expect(shown({ page: null, rows: 12 }, "Coda")).toBe(false);
    expect(shown({ page: { textContent: "Coda" }, rows: 12 }, "Coda")).toBe(false);
  });

  it("does not take the name for code: a quote or a backslash in it cannot change the expression", () => {
    const odd = 'Say "hi" \\ and `x`';
    const state = { page: { textContent: odd }, rows: 0 };
    expect(runInNewContext(pluginPageShown(odd), { document: dom(state) })).toBe(true);
    expect(runInNewContext(pluginPageShown('"); window.x = 1; ("'), { document: dom(state) })).toBe(false);
  });

  it("holds for the list only when rows are shown and no app page is", () => {
    const shown = (state: Page) => runInNewContext(APPS_LIST_SHOWN, { document: dom(state) });
    expect(shown({ page: null, rows: 12 })).toBe(true);
    expect(shown({ page: { textContent: "Coda" }, rows: 12 })).toBe(false);
    expect(shown({ page: { textContent: "Coda" }, rows: 0 })).toBe(false);
    expect(shown({ page: null, rows: 0 })).toBe(false);
  });

  it("is waited for until the page says so, and fails with what was waited for at the deadline", async () => {
    let clock = 0;
    let calls = 0;
    const base = {
      sleep: async (ms: number) => {
        clock += ms;
      },
      now: () => clock,
      timeoutMs: 1_000,
      expression: "x",
    };
    await expect(
      waitForPage({
        ...base,
        what: "the page of Coda",
        evaluate: async () => {
          calls += 1;
          return { ok: true, value: calls >= 3 };
        },
      }),
    ).resolves.toBeUndefined();
    await expect(
      waitForPage({ ...base, what: "the list again", evaluate: async () => ({ ok: true, value: false }) }),
    ).rejects.toThrow(/did not show the list again/u);
    await expect(
      waitForPage({
        ...base,
        what: "the page of Coda",
        evaluate: async () => ({ ok: false, text: "Execution context was destroyed" }),
      }),
    ).rejects.toThrow(/Execution context was destroyed/u);
  });

  it("is written into the Marketplace step: both are waited for, and the return click is not trusted on its own", () => {
    const source = readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
    expect(source).toMatch(/pluginPageShown\(/u);
    expect(source).toMatch(/APPS_LIST_SHOWN/u);
    expect(source).toMatch(/waitForPage\(/u);
  });
});

describe("the request verdict, windowed by when each request started", () => {
  const window = { from: "2026-01-01T00:00:10.000Z", to: "2026-01-01T00:00:20.000Z" };
  const iconHosts = new Set(["avatars.githubusercontent.com", "huggingface.co", "21st.dev"]);
  const entry = (at: string, host: string, initiator: "main" | "renderer", startedAt?: string) => ({
    at,
    host,
    initiator,
    ...(startedAt === undefined ? {} : { startedAt }),
  });

  it("counts a slow image that started inside the window but completed after its end", () => {
    const verdict = marketplaceRequestVerdict({
      entries: [
        entry("2026-01-01T00:00:12.000Z", "localhost:5173", "renderer"),
        entry("2026-01-01T00:00:40.000Z", "www.example.test", "renderer", "2026-01-01T00:00:19.000Z"),
      ],
      window,
      iconHosts,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("www.example.test");
  });

  it("does not count a request that started before the window and only completed inside it", () => {
    const verdict = marketplaceRequestVerdict({
      entries: [
        entry("2026-01-01T00:00:12.000Z", "localhost:5173", "renderer"),
        entry("2026-01-01T00:00:15.000Z", "www.example.test", "renderer", "2026-01-01T00:00:05.000Z"),
      ],
      window,
      iconHosts,
    });
    expect(verdict.ok).toBe(true);
  });

  it("reads a loopback host with a port, in any case, as loopback: the dev server and the local services are not off this computer", () => {
    const hosts = ["localhost:5173", "127.0.0.1:3100", "[::1]:3101", "LOCALHOST:5173", "[::1]", "localhost"];
    const verdict = marketplaceRequestVerdict({
      entries: hosts.map((host) => entry("2026-01-01T00:00:12.000Z", host, "renderer")),
      window,
      iconHosts,
    });
    expect(verdict.ok).toBe(true);
  });

  it("does not read a host that only starts with a loopback name as loopback", () => {
    for (const host of ["localhost.example.test:5173", "127.0.0.1.example.test", "localhost:5173.example.test"]) {
      const verdict = marketplaceRequestVerdict({
        entries: [entry("2026-01-01T00:00:12.000Z", host, "renderer")],
        window,
        iconHosts,
      });
      expect(verdict.ok, host).toBe(false);
    }
  });

  it("fails on a request of main to a host that serves icons and also runs an MCP server, with or without a port", () => {
    for (const host of ["huggingface.co", "21st.dev:443", "HuggingFace.co"]) {
      const verdict = marketplaceRequestVerdict({
        entries: [
          entry("2026-01-01T00:00:15.000Z", host, "main"),
          entry("2026-01-01T00:00:12.000Z", "127.0.0.1:1", "renderer"),
        ],
        window,
        iconHosts,
      });
      expect(verdict.ok, host).toBe(false);
    }
  });
});
