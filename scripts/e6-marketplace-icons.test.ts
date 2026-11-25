import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  BACK_TO_APPS_LIST,
  catalogIconHosts,
  combineIconVerdicts,
  MARKETPLACE_ICON_PROBE,
  marketplaceIconVerdict,
  marketplaceRequestVerdict,
  OPEN_FIRST_PLUGIN_PAGE,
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
  it("are read from the catalog's icon addresses, without the hosts of the MCP servers themselves", () => {
    expect([...catalogIconHosts(CATALOG)].sort()).toEqual([
      "avatars.githubusercontent.com",
      "cdn.prod.website-files.com",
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

  it("opens the first app that has a generated mark by pressing its row, and says so", () => {
    const clicks: string[] = [];
    const hit = { click: () => clicks.push("hit") };
    const row = { querySelector: (selector: string) => (selector.includes("hit") ? hit : null) };
    const mark = { closest: (selector: string) => (selector.includes("marketplace-app-row") ? row : null) };
    const document = { querySelector: (selector: string) => (selector.includes("placeholder") ? mark : null) };
    expect(runInNewContext(OPEN_FIRST_PLUGIN_PAGE, { document })).toBe("opened");
    expect(clicks).toEqual(["hit"]);
  });

  it("reports that there was no app to open when no row has a generated mark", () => {
    expect(runInNewContext(OPEN_FIRST_PLUGIN_PAGE, { document: { querySelector: () => null } })).toBe("none");
  });

  it("goes back to the Apps list by pressing the first button of the Marketplace navigation", () => {
    const clicks: string[] = [];
    const document = { querySelector: () => ({ click: () => clicks.push("nav") }) };
    expect(runInNewContext(BACK_TO_APPS_LIST, { document })).toBe("back");
    expect(clicks).toEqual(["nav"]);
    expect(runInNewContext(BACK_TO_APPS_LIST, { document: { querySelector: () => null } })).toBe("none");
  });

  it("is written into the Marketplace step: three surfaces, the scoped request window and its own required step", () => {
    const source = readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
    expect(source).toMatch(/combineIconVerdicts\(/u);
    expect(source).toMatch(/marketplaceRequestVerdict\(/u);
    expect(source).toMatch(/const DEFAULT_REQUIRED = \[[^\]]*"marketplace-requests"/u);
  });
});
