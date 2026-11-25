import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  ARM_POINTER_PROBE,
  PAGE_REGIONS,
  type PointerResult,
  pointerVerdict,
  READ_POINTER_PROBE,
  readRegionPoint,
  regionPoint,
  regionShown,
} from "./e6-page-pointer";

interface FakeBox {
  left: number;
  top: number;
  width: number;
  height: number;
}
const box = (left: number, top: number, width: number, height: number): FakeBox => ({ left, top, width, height });

function element(name: string, area: FakeBox, children: object[] = []) {
  const self = {
    name,
    scrollIntoView: () => undefined,
    getBoundingClientRect: () => area,
    contains: (other: object) => other === self || children.includes(other),
  };
  return self;
}

describe("the point a real mouse press is sent to", () => {
  it("is just inside the top-left corner of the first region that has a size, and names none that has none", () => {
    const hidden = element("hidden", box(0, 0, 0, 0));
    const shown = element("shown", box(100, 40, 300, 200));
    const document = { querySelectorAll: () => [hidden, shown] };
    const point = JSON.parse(String(runInNewContext(regionPoint(".region"), { document })));
    expect(point).toEqual({ x: 106, y: 46 });
    expect(
      JSON.parse(String(runInNewContext(regionPoint(".region"), { document: { querySelectorAll: () => [hidden] } }))),
    ).toBeNull();
  });

  it("reads back as a point, or as nothing", () => {
    expect(readRegionPoint(JSON.stringify({ x: 3, y: 4 }))).toEqual({ x: 3, y: 4 });
    expect(readRegionPoint("null")).toBeNull();
    expect(readRegionPoint("nonsense")).toBeNull();
    expect(readRegionPoint(null)).toBeNull();
  });

  it("tells whether a region is on the page", () => {
    const document = { querySelectorAll: () => [element("a", box(0, 0, 10, 10))] };
    expect(runInNewContext(regionShown(".region"), { document })).toBe(true);
    expect(runInNewContext(regionShown(".region"), { document: { querySelectorAll: () => [] } })).toBe(false);
  });
});

describe("what a press reached", () => {
  function press(target: object | null, region: ReturnType<typeof element> | null) {
    const listeners: ((event: { target: object }) => void)[] = [];
    const context = {
      window: { __e6Pointer: null },
      document: {
        addEventListener: (_type: string, listener: (event: { target: object }) => void) => listeners.push(listener),
        querySelectorAll: () => (region ? [region] : []),
      },
    };
    const vmContext = { ...context, globalThis: context };
    runInNewContext(ARM_POINTER_PROBE, vmContext);
    if (target) for (const listener of listeners) listener({ target });
    return JSON.parse(String(runInNewContext(READ_POINTER_PROBE(".region"), vmContext)));
  }

  it("is a hit when the press landed in the region or in one of its children", () => {
    const child = { tagName: "BUTTON", className: "x" };
    const region = element("region", box(0, 0, 10, 10), [child]);
    expect(press(child, region).reached).toBe(true);
    expect(press(region, region).reached).toBe(true);
  });

  it("is a miss when the press went to something else, which is named", () => {
    const behind = { tagName: "DIV", className: "app-frame-panes" };
    const region = element("region", box(0, 0, 10, 10));
    const result = press(behind, region);
    expect(result.reached).toBe(false);
    expect(result.landedOn).toBe("div.app-frame-panes");
  });

  it("is a miss when nothing was pressed at all", () => {
    expect(press(null, element("region", box(0, 0, 10, 10))).reached).toBe(false);
  });
});

describe("the verdict on the pages", () => {
  const ok = (page: string, region: string): PointerResult => ({ page, region, reached: true, landedOn: null });

  it("passes when every region of every page took the press", () => {
    const verdict = pointerVerdict([ok("Marketplace", ".a"), ok("Schedule", ".b"), ok("Usage", ".c")]);
    expect(verdict.ok).toBe(true);
    expect(verdict.detail).toContain("3 regions");
  });

  it("fails and names the page, the region and what took the press, when one was missed", () => {
    const verdict = pointerVerdict([
      ok("Marketplace", ".a"),
      { page: "Usage", region: ".agent-usage-body", reached: false, landedOn: "div.app-frame-panes" },
    ]);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("Usage");
    expect(verdict.detail).toContain(".agent-usage-body");
    expect(verdict.detail).toContain("div.app-frame-panes");
  });

  it("fails when a region was not on the page, and when nothing was checked", () => {
    expect(pointerVerdict([{ page: "Schedule", region: ".b", reached: false, landedOn: null }]).ok).toBe(false);
    expect(pointerVerdict([]).ok).toBe(false);
  });
});

describe("the pages that are checked", () => {
  it("are the titled pages whose controls only a rule of the window page keeps usable: Marketplace, Schedule and Usage", () => {
    expect(Object.keys(PAGE_REGIONS)).toEqual(["Marketplace", "Schedule", "Usage"]);
    for (const regions of Object.values(PAGE_REGIONS)) expect(regions.length).toBeGreaterThan(0);
  });

  it("is a step of the end-to-end run that presses with a real mouse, and is required in both phases", () => {
    const source = readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
    expect(source).toMatch(/page\.mouse\.click\(/u);
    expect(source).toMatch(/const DEFAULT_REQUIRED = \[[^\]]*"page-pointer"/u);
    const marketplace = readFileSync(join(import.meta.dirname, "e6-marketplace-icons.ts"), "utf8");
    expect(marketplace).not.toMatch(/\.click\(\)/u);
  });
});
