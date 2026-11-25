import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { MARKETPLACE_ICON_PROBE, marketplaceIconVerdict } from "./e6-marketplace-icons";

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
