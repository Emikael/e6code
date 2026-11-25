import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  ARM_POINTER_PROBE,
  DESKTOP_LAYOUT_QUERY,
  LAYOUT_PROBE,
  layoutVerdict,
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

  it("name, for Schedule, a region that a profile with no routines also shows (a fresh profile has none)", () => {
    const ui = (file: string) =>
      readFileSync(join(import.meta.dirname, "..", "packages/ui/src/features/conversation", file), "utf8");
    const calendar = ui("RoutineCalendar.tsx");
    const empty = ui("RoutineCalendarEmpty.tsx");
    // The toolbar is shown only when there are routines; the empty pitch is shown only when there are none.
    expect(calendar).toMatch(/<Show when=\{!empty\(\)\}>\s*<div class="routine-planner-toolbar">/u);
    expect(empty).toContain('class="routine-planner-empty"');
    for (const region of PAGE_REGIONS.Schedule ?? []) {
      expect(
        region.split(",").map((part) => part.trim()),
        region,
      ).toContain(".routine-planner-empty");
    }
  });

  const e2e = () => readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
  /** The code of the page-pointer step itself, from its comment to the step that reports it. */
  const pointerStep = () => {
    const source = e2e();
    const start = source.indexOf("// The titled pages take no mouse input");
    const end = source.indexOf('step("page-pointer", pointer.ok', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return source.slice(start, end);
  };

  it("is a step that arms the probe, presses with a real mouse at the region, and reads where the press landed", () => {
    expect(pointerStep()).toMatch(
      /ARM_POINTER_PROBE[\s\S]*page\.mouse\.click\(at\.x, at\.y\)[\s\S]*READ_POINTER_PROBE/u,
    );
  });

  it("never presses with the DOM: no click() with no arguments and no dispatched event in the step or in its probes", () => {
    const probes = readFileSync(join(import.meta.dirname, "e6-page-pointer.ts"), "utf8");
    for (const code of [pointerStep(), probes]) {
      expect(code).not.toMatch(/\.click\(\)/u);
      expect(code).not.toMatch(/dispatchEvent|\.requestSubmit\(|\.press\(\)/u);
    }
    const marketplace = readFileSync(join(import.meta.dirname, "e6-marketplace-icons.ts"), "utf8");
    expect(marketplace).not.toMatch(/\.click\(\)/u);
    expect(e2e()).toMatch(/appRowButton\(page\)\.click\(\{ timeout/u);
    expect(e2e()).toMatch(/\.marketplace-nav nav button"\)\.first\(\)\.click\(\{ timeout/u);
  });

  it("is required in the default scenario and so in phase 1 of the gate (phase 2 does not run the Marketplace)", () => {
    const source = e2e();
    expect(source).toMatch(/const BASE_REQUIRED = \[[^\]]*"page-pointer"/u);
    expect(source).toMatch(
      /const PHASE_ONE_REQUIRED = \["fresh-onboarding", \.\.\.BASE_REQUIRED, \.\.\.FRESH_PROFILE_REQUIRED\]/u,
    );
    expect(source).not.toMatch(/const PHASE_TWO_REQUIRED = \[[^\]]*"page-pointer"/u);
  });

  it("checks the desktop layout before it presses, and fails with the measured width when the window is narrower", () => {
    expect(pointerStep()).toMatch(/layoutVerdict\(/u);
  });
});

/** The @media rules that enclose a position of a stylesheet, outermost first, by following its braces. */
function enclosingMedia(css: string, position: number): string[] {
  const stack: string[] = [];
  let header = 0;
  for (let index = 0; index < position; index += 1) {
    const char = css[index];
    if (char === "{") {
      stack.push(css.slice(header, index).trim());
      header = index + 1;
    } else if (char === "}") {
      stack.pop();
      header = index + 1;
    } else if (char === ";") header = index + 1;
  }
  return stack.filter((entry) => entry.startsWith("@media"));
}

describe("the desktop layout", () => {
  it("is the media query that wraps the rule that stops the window page taking the mouse", () => {
    const css = readFileSync(join(import.meta.dirname, "..", "src/renderer/src/features/window/window.css"), "utf8");
    const rule = css.indexOf('.app-frame-edge[data-window-page-kind="titled"] > .window-page {');
    expect(rule).toBeGreaterThan(-1);
    expect(enclosingMedia(css, rule)).toEqual([`@media ${DESKTOP_LAYOUT_QUERY}`]);
  });

  const reading = (width: number, desktop: boolean) => JSON.stringify({ width, desktop });

  it("passes when the window matches the desktop query", () => {
    expect(layoutVerdict(reading(1200, true)).ok).toBe(true);
  });

  it("fails with the measured width when it does not, as at 200% zoom on a 1200 px window", () => {
    const verdict = layoutVerdict(reading(600, false));
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("600");
    expect(verdict.detail).toContain("721");
  });

  it("fails when the width could not be read", () => {
    expect(layoutVerdict(null).ok).toBe(false);
    expect(layoutVerdict("nonsense").ok).toBe(false);
  });

  it("is measured by the page itself, with the same query", () => {
    const answer = runInNewContext(LAYOUT_PROBE, {
      window: {
        innerWidth: 640,
        matchMedia: (query: string) => ({ matches: query === "(min-width: 721px)" ? false : true }),
      },
    });
    expect(JSON.parse(String(answer))).toEqual({ width: 640, desktop: false });
  });
});
