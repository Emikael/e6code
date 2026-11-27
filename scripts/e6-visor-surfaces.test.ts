import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { VISOR_ACCESSORIES, VISOR_EXPRESSIONS, VISOR_SHAPES, visorProfile } from "@openbot/brand/visor-avatar";
import { describe, expect, it } from "vitest";
import {
  boundMotionRead,
  decodeFramingRead,
  decodeNeutralPoint,
  type FramingRead,
  framingProbeSource,
  framingStep,
  framingVerdict,
  headAndTail,
  motionPinSource,
  motionReadSource,
  motionStartSource,
  motionVerdict,
  namedFramingVerdict,
  neutralPointSource,
  screenshotVerdict,
  VISOR_NAMED,
  VISOR_PROBE_FACE,
  VISOR_PROBE_SEED,
  VISOR_REQUIRED_STEPS,
  VISOR_SCREENSHOTS,
  VISOR_SELECTORS,
  type VisorTarget,
  whyCapturesStop,
} from "./e6-visor-surfaces";

/**
 * T11 (11g): the live Visor steps. They photograph the places where a person sees an agent's avatar, on a profile that
 * the run created, and check that each avatar fills its box as the Designer rules and that motion holds when it must.
 * Only numbers leave the page, and the tag and class names of an element that masks an avatar. The pages here are
 * synthetic; one block keeps the selectors in step with the source.
 */

const ROOT = join(import.meta.dirname, "..");
const source = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("the required Visor steps", () => {
  it("are these, in the order the run takes them", () => {
    expect(VISOR_REQUIRED_STEPS).toEqual([
      "visor-first-agent",
      "visor-sidebar",
      "visor-chat",
      "visor-mention",
      "visor-settings-avatar",
      "visor-motion",
      "visor-photo",
      "visor-light",
      "visor-screens",
    ]);
  });

  it("are required of every run on a new profile, and so of the release gate's first phase", () => {
    const run = source("scripts/e6-no-upstream-e2e.ts");
    expect(run).toMatch(/const FRESH_PROFILE_REQUIRED = \[[^\]]*\.\.\.VISOR_REQUIRED_STEPS[^\]]*\] as const;/u);
    expect(run).toContain(
      'const PHASE_ONE_REQUIRED = ["fresh-onboarding", ...BASE_REQUIRED, ...FRESH_PROFILE_REQUIRED]',
    );
    expect(run).toContain("runVisorSteps(");
    const steps = source("scripts/e6-visor-steps.ts");
    for (const name of VISOR_REQUIRED_STEPS) expect(steps, name).toContain(`"${name}"`);
  });

  it("keep the start and the end of a long error, where a click says what stood in its way", () => {
    const long = `click: Timeout 20000ms exceeded. ${"waiting ".repeat(200)}<div> intercepts pointer events`;
    const kept = headAndTail(long);
    expect(kept.length).toBeLessThanOrEqual(360);
    expect(kept.startsWith("click: Timeout 20000ms exceeded.")).toBe(true);
    expect(kept.endsWith("<div> intercepts pointer events")).toBe(true);
    expect(headAndTail("short")).toBe("short");
    expect(source("scripts/e6-visor-steps.ts")).toContain("headAndTail(errorText(error))");
  });

  it("claim no more than they measure", () => {
    expect(screenshotVerdict(VISOR_SCREENSHOTS).detail).toContain("what they show is not judged");
    const whole = read(page(sidebar(live(centred(1.2)))));
    expect(framingStep(framingVerdict("the sidebar", whole, { scale: 1.2, atLeast: 1 })).detail).toContain(
      "Geometry and paint only",
    );
  });

  // A source check, not a behaviour test: the run's measurements say how many update pop-ups it closed.
  it("count the update pop-ups that they closed", () => {
    expect(source("scripts/e6-visor-steps.ts")).toContain("run.measurements.popUpsClosed += 1");
    expect(source("scripts/e6-no-upstream-e2e.ts")).toContain("popUpsClosed: 0");
  });

  it("name every screenshot, and fail the run when one was not taken", () => {
    expect(VISOR_SCREENSHOTS).toEqual([
      "visor-first-agent",
      "visor-sidebar",
      "visor-chat",
      "visor-mention-draft",
      "visor-mention-sent",
      "visor-settings-avatar",
      "visor-picker",
      "visor-photo",
      "visor-light",
    ]);
    expect(screenshotVerdict(VISOR_SCREENSHOTS).ok).toBe(true);
    for (const missing of VISOR_SCREENSHOTS) {
      const verdict = screenshotVerdict(VISOR_SCREENSHOTS.filter((name) => name !== missing));
      expect(verdict.ok, missing).toBe(false);
      expect(verdict.detail, missing).toContain(missing);
    }
    expect(screenshotVerdict([]).ok).toBe(false);
  });

  it("wait for each turn that they start, so that none runs under a later step or the stop", () => {
    const steps = source("scripts/e6-visor-steps.ts");
    expect(steps.match(/await replied\(/gu)).toHaveLength(2);
    expect(steps).toContain("waitForCompletedReply(");
  });

  it("close agent settings with the control that closes them, and report a close that fails", () => {
    const steps = source("scripts/e6-visor-steps.ts");
    // The header's title only opens the settings; the side panel's own toggle closes them.
    expect(source("src/renderer/src/features/conversation/ConversationHeader.tsx")).toContain(
      'onOpenSettings={() => setActiveRightPanel("settings")}',
    );
    expect(steps).toContain('run.t("conversation.sidePanel.close")');
    expect(steps).not.toMatch(/closeAgentSettings\(run\)\.catch/u);
  });

  it("have each screenshot's name in the code that takes it", () => {
    const steps = source("scripts/e6-visor-steps.ts");
    for (const name of VISOR_SCREENSHOTS) expect(steps, name).toContain(`"${name}"`);
  });

  it("draw the probe agent with an antenna, which rises furthest past the box", () => {
    expect(visorProfile(VISOR_PROBE_SEED, null)).toMatchObject(VISOR_PROBE_FACE);
    expect(VISOR_PROBE_FACE.accessory).toBe("antenna");
    expect(VISOR_SHAPES).toContain(VISOR_PROBE_FACE.shape);
    expect(VISOR_ACCESSORIES).toContain(VISOR_PROBE_FACE.accessory);
    expect(VISOR_EXPRESSIONS).toContain(VISOR_PROBE_FACE.expression);
  });
});

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface FixtureWindow {
  eval(code: string): unknown;
}
type FixtureDom = new (html: string, options: { runScripts: "outside-only" }) => { window: FixtureWindow };
const { JSDOM }: { JSDOM: FixtureDom } = createRequire(import.meta.url)("jsdom");

/**
 * A page whose layout is written on its elements, since jsdom has none of its own: `data-box="x y width height"` is
 * where an element is before anything is scrolled from where the page was written, `data-holds="width height"` is how
 * much it holds, and `data-scroll="left top"` is how far it is scrolled. Scrolling an element moves what is inside it,
 * and stops at the ends of what it holds, as a browser does.
 */
function page(html: string): FixtureWindow {
  const { window } = new JSDOM(html, { runScripts: "outside-only" });
  window.eval(`{
    const numbers = (element, name) => (element.getAttribute(name) ?? "").split(" ").map(Number);
    const written = (element, name, index) => numbers(element, name)[index] || 0;
    for (const [property, size, index] of [["clientWidth", 2, 0], ["clientHeight", 3, 1]]) {
      const holds = property === "clientWidth" ? "scrollWidth" : "scrollHeight";
      const offset = property === "clientWidth" ? "scrollLeft" : "scrollTop";
      Object.defineProperty(Element.prototype, property, { configurable: true, get() { return written(this, "data-box", size) } });
      Object.defineProperty(Element.prototype, holds, { configurable: true,
        get() { return written(this, "data-holds", index) || written(this, "data-box", size) } });
      Object.defineProperty(Element.prototype, offset, { configurable: true,
        get() { return this.movedTo?.[index] ?? written(this, "data-scroll", index) },
        set(to) {
          this.movedTo ??= [written(this, "data-scroll", 0), written(this, "data-scroll", 1)];
          this.movedTo[index] = Math.min(Math.max(to, 0), Math.max(this[holds] - this[property], 0));
        } });
    }
    Element.prototype.scrollTo = function ({ left, top }) { this.scrollLeft = left; this.scrollTop = top };
    Element.prototype.getBoundingClientRect = function () {
      let [x = 0, y = 0, width = 0, height = 0] = numbers(this, "data-box");
      for (let up = this.parentElement; up; up = up.parentElement) {
        x -= up.scrollLeft - written(up, "data-scroll", 0);
        y -= up.scrollTop - written(up, "data-scroll", 1);
      }
      return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height };
    };
  }`);
  // What an element takes in the layout, which a transform does not change: its box, unless `data-layout` says another.
  window.eval(`for (const [property, index] of [["offsetWidth", 0], ["offsetHeight", 1]])
    Object.defineProperty(HTMLElement.prototype, property, { configurable: true, get() {
      const of = (name, at) => Number((this.getAttribute(name) ?? "").split(" ")[at]) || 0;
      return of("data-layout", index) || of("data-box", index + 2) } })`);
  // jsdom computes no mask whose gradient holds calc(), and none of the other mask properties as Chromium does:
  // `data-computed` says, as JSON, what an element's computed style says instead.
  window.eval(`{ const real = getComputedStyle; window.getComputedStyle = (element) => {
    const style = real(element);
    const told = element.getAttribute("data-computed");
    if (!told) return style;
    const values = JSON.parse(told);
    return new Proxy(style, { get: (target, key) => Object.hasOwn(values, key) ? values[key]
      : typeof target[key] === "function" ? target[key].bind(target) : target[key] });
  } }`);
  // jsdom loads no image: one has loaded, 256 wide, unless it says `data-natural="0"` (broken) or `data-loading`.
  window.eval(`Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true,
      get() { return Number(this.getAttribute("data-natural") ?? 256) } });
    Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true,
      get() { return !this.hasAttribute("data-loading") } })`);
  // jsdom has no media queries: the one that asks for less motion matches while `askedForLess` is set.
  window.eval(`window.matchMedia = (query) => ({ matches: query.includes("reduce") && window.askedForLess === true })`);
  // What lies on top at a point: the last element written there, since a child and a later sibling paint over.
  window.eval(`document.elementFromPoint = (x, y) => Array.from(document.querySelectorAll("[data-box]")).filter((e) => {
    const r = e.getBoundingClientRect();
    return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  }).at(-1) ?? null`);
  return window;
}

const at = ({ x, y, width, height }: Box) => `data-box="${x} ${y} ${width} ${height}"`;
const BOX = { x: 100, y: 100, width: 40, height: 40 };
const centred = (scale: number, box = BOX): Box => {
  const width = box.width * scale;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - width) / 2, width, height: width };
};
/** One live avatar: a head that fills 82% of the picture and an antenna that rises past the box. */
const live = (picture: Box, wrap = (inner: string) => inner, box = BOX) => {
  const head = { x: picture.x + 4, y: picture.y + 6, width: picture.width - 8, height: picture.height - 12 };
  const antenna = { x: picture.x + 20, y: picture.y + 2, width: 4, height: 8 };
  return wrap(`<span class="agent-avatar agent-avatar-visor" ${at(box)}><svg class="visor-avatar-svg" ${at(picture)}>
    <g class="visor-regular"><g><rect ${at(antenna)}></rect></g><g class="visor-head"><path ${at(head)}></path></g></g>
    <g class="visor-small" style="display: none"><g></g><g class="visor-head"><path></path></g></g></svg></span>`);
};
const read = (window: FixtureWindow, targets: VisorTarget = VISOR_SELECTORS.live) =>
  decodeFramingRead(window.eval(framingProbeSource({ root: "aside#agent-sidebar", target: targets })));
const sidebar = (inner: string) => `<body><aside id="agent-sidebar" ${at({ x: 0, y: 0, width: 600, height: 600 })}>
  ${inner}<span>Alice, a private name</span></aside></body>`;

describe("how an avatar fills its box", () => {
  it("passes at 120% of the box, centred, with nothing cut", () => {
    const answer = read(page(sidebar(live(centred(1.2)))));
    expect(answer?.avatars).toEqual([
      { box: 40, height: 40, scaleX: 1.2, scaleY: 1.2, shiftX: 0, shiftY: 0, cut: 0, head: 40 },
    ]);
    expect(framingVerdict("the sidebar", answer, { scale: 1.2, atLeast: 1 }).ok).toBe(true);
  });

  it("fails a picture at another size, stretched, off centre, or fewer avatars than the place holds", () => {
    const verdict = (picture: Box, atLeast = 1) =>
      framingVerdict("the sidebar", read(page(sidebar(live(picture)))), { scale: 1.2, atLeast });
    expect(verdict(centred(1)).ok).toBe(false);
    expect(verdict({ ...centred(1.2), height: 57.6 }).ok).toBe(false);
    expect(verdict({ ...centred(1.2), y: centred(1.2).y + 4 }).ok).toBe(false);
    expect(verdict(centred(1.2), 2).ok).toBe(false);
    expect(framingVerdict("the sidebar", null, { scale: 1.2, atLeast: 1 }).ok).toBe(false);
    expect(framingVerdict("the sidebar", read(page("<body></body>")), { scale: 1.2, atLeast: 1 }).ok).toBe(false);
  });

  it("fails when an ancestor cuts the head or what it wears", () => {
    const clipped = live(centred(1.2), (inner) => `<span style="overflow: hidden" ${at(BOX)}>${inner}</span>`);
    const answer = read(page(sidebar(clipped)));
    expect(answer?.avatars[0]?.cut).toBeGreaterThan(1);
    expect(framingVerdict("the sidebar", answer, { scale: 1.2, atLeast: 1 }).ok).toBe(false);
  });

  // The head of the 120% picture runs from 100 to 140, as the box does.
  const inside = (clip: Box, style = "overflow: hidden") =>
    read(page(sidebar(live(centred(1.2), (inner) => `<span style="${style}" ${at(clip)}>${inner}</span>`))));

  it("fails a box half outside an ancestor that clips", () => {
    const answer = inside({ x: 100, y: 80, width: 20, height: 80 });
    expect(answer?.avatars[0]?.cut).toBe(20);
    expect(framingVerdict("the sidebar", answer, { scale: 1.2, atLeast: 1 }).ok).toBe(false);
  });

  it("measures a head that the box's own crossing of a clip edge cuts by 4 px", () => {
    const answer = inside({ x: 104, y: 80, width: 80, height: 80 });
    expect(answer?.avatars[0]?.cut).toBe(4);
    expect(framingVerdict("the sidebar", answer, { scale: 1.2, atLeast: 1 }).ok).toBe(false);
  });

  /** A list around the avatar's box, which runs from 100 to 140 each way. */
  const listPage = (
    clip: Box,
    overflow: "down" | "across" | "never",
    holds: string,
    scrolled = "0 0",
    { within = (inner: string) => inner, after = "" } = {},
  ) => {
    // jsdom does not split the `overflow` shorthand into its two sides.
    const [x, y] = { down: ["hidden", "auto"], across: ["auto", "hidden"], never: ["hidden", "hidden"] }[overflow];
    const wrap = (inner: string) =>
      `<span style="overflow-x: ${x}; overflow-y: ${y}" ${at(clip)} data-holds="${holds}" data-scroll="${scrolled}">${within(inner)}</span>`;
    const window = page(sidebar(`${live(centred(1.2), wrap)}${after}`));
    return { window, answer: read(window) };
  };
  const list = (...args: Parameters<typeof listPage>) => listPage(...args).answer;
  const offsets = (window: FixtureWindow) =>
    window.eval(`{ const l = document.querySelector("[data-holds]"); [l.scrollLeft, l.scrollTop].join(" ") }`);

  // A list that is high enough for the drawing, which crosses one of its edges where the list stands.
  const folds = [
    ["past the bottom", { x: 80, y: 60, width: 80, height: 70 }, "down", "80 400", "0 0"],
    ["past the top", { x: 80, y: 110, width: 80, height: 80 }, "down", "80 400", "0 60"],
    ["past the right", { x: 60, y: 80, width: 70, height: 80 }, "across", "400 80", "0 0"],
  ] as const;

  it("scrolls an avatar at the edge of a list into view, judges it there and puts the list back", () => {
    for (const [name, clip, way, holds, scrolled] of folds) {
      const { window, answer } = listPage(clip, way, holds, scrolled);
      expect(answer, name).toMatchObject({ scrolled: 1, covered: 0, avatars: [{ cut: 0 }] });
      expect(framingVerdict("the list", answer, { scale: 1.2, atLeast: 1 }).ok, name).toBe(true);
      expect(offsets(window), name).toBe(scrolled);
    }
  });

  it("says in the step's detail how many it judged after scrolling them into view", () => {
    const [, clip, way, holds] = folds[0];
    const moved = list(clip, way, holds);
    expect(framingVerdict("the list", moved, { scale: 1.2, atLeast: 1 }).detail).toContain(
      "1 judged after scrolling into view",
    );
    const whole = read(page(sidebar(live(centred(1.2)))));
    expect(whole?.scrolled).toBe(0);
    expect(framingVerdict("the sidebar", whole, { scale: 1.2, atLeast: 1 }).detail).not.toContain("scrolling");
  });

  it("fails an avatar at a list's edge that something else cuts, or that the list cannot show whole", () => {
    const [, clip, way, holds] = folds[0];
    const halved = (inner: string) =>
      `<span style="overflow: hidden" ${at({ x: 100, y: 80, width: 20, height: 80 })}>${inner}</span>`;
    const nearer = list(clip, way, holds, "0 0", { within: halved });
    expect(nearer).toMatchObject({ scrolled: 1, avatars: [{ cut: 20 }] });
    expect(framingVerdict("the list", nearer, { scale: 1.2, atLeast: 1 }).ok).toBe(false);
    const low = list({ x: 80, y: 80, width: 80, height: 30 }, "down", "80 400");
    expect(low?.avatars[0]?.cut).toBeGreaterThan(1);
    expect(framingVerdict("the list", low, { scale: 1.2, atLeast: 1 }).ok).toBe(false);
  });

  // The Reviewer's case: one fault must not excuse another. The list's edge lies below the avatar's box, and something
  // else cuts 6 px off its right side; beside it stands one avatar with nothing wrong.
  it("fails a 6 px sideways cut on an avatar at a list's lower edge, also with a good avatar beside it", () => {
    const beside = { x: 300, y: 100, width: 40, height: 40 };
    const good = live(centred(1.2, beside), undefined, beside);
    // The avatar's drawing ends at 140, and each of these ends at 134.
    const narrow = (inner: string) =>
      `<span style="overflow: hidden" ${at({ x: 80, y: 40, width: 54, height: 200 })}>${inner}</span>`;
    const scrolling = (width: number) => (inner: string) =>
      `<span style="overflow-x: hidden; overflow-y: auto" ${at({ x: 80, y: 60, width, height: 70 })} data-holds="${width} 400">${inner}</span>`;
    const cases = {
      "a cut inside the list": live(centred(1.2), (inner) => scrolling(80)(narrow(inner))),
      "a cut around the list": live(centred(1.2), (inner) => narrow(scrolling(80)(inner))),
      "the list's own side that does not scroll": live(centred(1.2), scrolling(54)),
    };
    for (const [name, atTheEdge] of Object.entries(cases)) {
      const window = page(sidebar(`${atTheEdge}${good}`));
      const answer = read(window);
      const verdict = framingVerdict("the list", answer, { scale: 1.2, atLeast: 1 });
      expect(verdict.ok, name).toBe(false);
      expect(verdict.detail, name).toContain("cut 1.");
      expect(answer, name).toMatchObject({ scrolled: 1, covered: 0, avatars: [{ cut: 6 }, { cut: 0 }] });
      expect(offsets(window), name).toBe("0 0");
    }
  });

  it("fails an avatar that is covered where scrolling brought it, and puts the list back", () => {
    const [, clip, way, holds] = folds[0];
    // Over where the avatar's middle lands, and clear of the part that showed before.
    const popUp = `<div ${at({ x: 90, y: 85, width: 60, height: 20 })}></div>`;
    const { window, answer } = listPage(clip, way, holds, "0 0", { after: popUp });
    expect(answer).toMatchObject({ covered: 1, avatars: [] });
    expect(framingVerdict("the list", answer, { scale: 1.2, atLeast: 0 }).ok).toBe(false);
    expect(offsets(window)).toBe("0 0");
  });

  it("does not count one that is scrolled out of the list as a whole", () => {
    const { window, answer } = listPage({ x: 80, y: 200, width: 80, height: 80 }, "down", "80 400");
    expect(answer).toMatchObject({ scrolled: 0, covered: 0, avatars: [] });
    expect(offsets(window)).toBe("0 0");
  });

  it("fails it where there is nothing more to scroll to that way, or the list scrolls only the other way", () => {
    const cut = (answer: ReturnType<typeof read>) => answer?.avatars[0]?.cut ?? 0;
    // The end of the list, its start, an edge across the way it scrolls, and a box that never scrolls.
    expect(cut(list({ x: 80, y: 80, width: 80, height: 40 }, "down", "80 400", "0 360"))).toBeGreaterThan(1);
    expect(cut(list({ x: 80, y: 120, width: 80, height: 80 }, "down", "80 400"))).toBeGreaterThan(1);
    expect(cut(list({ x: 80, y: 80, width: 40, height: 80 }, "down", "400 400"))).toBeGreaterThan(1);
    expect(cut(list({ x: 80, y: 80, width: 80, height: 40 }, "never", "80 400"))).toBeGreaterThan(1);
  });

  it("fails a drawing that a list cuts while the avatar's own box is inside it", () => {
    // The antenna rises 2 px past the box, which sits at the top of a list that scrolls on below.
    const answer = list({ x: 80, y: 100, width: 80, height: 80 }, "down", "80 400");
    expect(answer?.avatars[0]?.cut).toBe(2);
    expect(framingVerdict("the list", answer, { scale: 1.2, atLeast: 1 }).ok).toBe(false);
  });

  it("cuts at the inside of a clipping ancestor's border", () => {
    const answer = inside({ x: 96, y: 80, width: 60, height: 80 }, "overflow: hidden; border: 6px solid");
    expect(answer?.avatars[0]?.cut).toBe(2);
  });

  it("counts only an avatar that a person can see", () => {
    const shown = (html: string) => read(page(sidebar(html)))?.avatars.length;
    const wrapped = (style: string, clip = BOX) =>
      live(centred(1.2), (inner) => `<span style="${style}" ${at(clip)}>${inner}</span>`);
    expect(shown(live(centred(1.2)))).toBe(1);
    // Clipped or scrolled away as a whole.
    expect(shown(wrapped("overflow: hidden", { x: 300, y: 100, width: 40, height: 40 }))).toBe(0);
    for (const style of ["display: none", "visibility: hidden", "opacity: 0"])
      expect(shown(wrapped(style)), style).toBe(0);
    // Under something else, such as a pop-up.
    expect(shown(`${live(centred(1.2))}<div ${at({ x: 60, y: 60, width: 200, height: 120 })}></div>`)).toBe(0);
  });

  it("fails a place where any avatar is covered, also with enough others shown", () => {
    const aside = { x: 300, y: 100, width: 40, height: 40 };
    const two = `${live(centred(1.2))}${live(centred(1.2, aside), undefined, aside)}`;
    const clear = read(page(sidebar(two)));
    expect(clear).toMatchObject({ covered: 0 });
    expect(framingVerdict("the sidebar", clear, { scale: 1.2, atLeast: 1 }).ok).toBe(true);
    const under = read(page(sidebar(`${two}<div ${at({ x: 60, y: 60, width: 120, height: 120 })}></div>`)));
    expect(under?.avatars).toHaveLength(1);
    expect(under?.covered).toBe(1);
    const verdict = framingVerdict("the sidebar", under, { scale: 1.2, atLeast: 1 });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("1 covered");
  });

  it("does not call an avatar covered that is only hidden or clipped away", () => {
    const wrapped = (style: string, clip = BOX) =>
      live(centred(1.2), (inner) => `<span style="${style}" ${at(clip)}>${inner}</span>`);
    expect(read(page(sidebar(wrapped("overflow: hidden", { x: 300, y: 100, width: 40, height: 40 }))))?.covered).toBe(
      0,
    );
    for (const style of ["display: none", "visibility: hidden", "opacity: 0"])
      expect(read(page(sidebar(wrapped(style))))?.covered, style).toBe(0);
  });

  it("counts an avatar that lets the pointer through to its own ancestor", () => {
    const window = page(sidebar(live(centred(1.2))));
    window.eval(`document.querySelector(".agent-avatar-visor").style.pointerEvents = "none";
      document.elementFromPoint = () => document.querySelector("aside")`);
    expect(read(window)?.avatars).toHaveLength(1);
    // The same answer for an avatar that takes the pointer means that something else is there.
    window.eval('document.querySelector(".agent-avatar-visor").style.pointerEvents = ""');
    expect(read(window)?.avatars).toHaveLength(0);
  });

  it("measures a still picture against the box that holds it", () => {
    const picture = centred(1.2);
    const html = sidebar(`<span class="reference-chip-icon composer-mention-avatar" ${at(BOX)}><svg ${at(picture)}>
      <rect ${at({ x: picture.x + 20, y: picture.y + 2, width: 4, height: 8 })}></rect>
      <g class="visor-head"><path ${at({ x: picture.x + 4, y: picture.y + 6, width: 40, height: 36 })}></path></g></svg></span>`);
    expect(read(page(html), VISOR_SELECTORS.still)?.avatars).toEqual([
      { box: 40, height: 40, scaleX: 1.2, scaleY: 1.2, shiftX: 0, shiftY: 0, cut: 0, head: 40 },
    ]);
  });

  it("measures a photo against its box, at 100%", () => {
    const html = sidebar(`<span class="agent-avatar agent-avatar-custom" ${at(BOX)}><img ${at(BOX)}></span>`);
    const answer = read(page(html), VISOR_SELECTORS.photo);
    expect(framingVerdict("the sidebar", answer, { scale: 1, atLeast: 1 }).ok).toBe(true);
  });

  it("sends only numbers out of the page", () => {
    const raw = page(sidebar(live(centred(1.2)))).eval(
      framingProbeSource({ root: "aside#agent-sidebar", target: VISOR_SELECTORS.live }),
    );
    expect(JSON.stringify(raw)).not.toMatch(/Alice|private|visor|agent/iu);
  });
});

describe("an avatar with nothing drawn in it", () => {
  const beside = { x: 300, y: 100, width: 40, height: 40 };
  const picture = centred(1.2);
  const VISOR = "agent-avatar agent-avatar-visor";
  const STILL = "reference-chip-icon composer-mention-avatar";
  const PHOTO = "agent-avatar agent-avatar-custom";
  const avatarBox = (className: string, inner: string, where = BOX) =>
    `<span class="${className}" ${at(where)}>${inner}</span>`;
  const svg = (inner: string, style = "") => `<svg style="${style}" ${at(picture)}>${inner}</svg>`;
  const head = (style = "") => `<g class="visor-head" style="${style}"><path ${at(BOX)}></path></g>`;
  const photo = (attributes = "", where = BOX) => `<img ${attributes} ${at(where)}>`;
  const judge = (answer: ReturnType<typeof read>, scale = 1.2) =>
    framingVerdict("the place", answer, { scale, atLeast: 1 });

  /** One blank box beside a good avatar of the same kind, so that the place has enough without it. */
  const fails = (cases: Record<string, string>, target: VisorTarget, good: string, scale: number) => {
    expect(judge(read(page(sidebar(good)), target), scale).ok, "the good one alone").toBe(true);
    for (const [name, blank] of Object.entries(cases)) {
      const answer = read(page(sidebar(`${blank}${good}`)), target);
      expect(answer, name).toMatchObject({ blank: 1, covered: 0 });
      expect(answer?.avatars, name).toHaveLength(1);
      const verdict = judge(answer, scale);
      expect(verdict.ok, name).toBe(false);
      expect(verdict.detail, name).toContain("neither a photo nor a Visor head: 1");
    }
  };

  it("fails its step: a drawn avatar", () => {
    fails(
      {
        "nothing in the box": avatarBox(VISOR, ""),
        "a picture with no head": avatarBox(VISOR, svg("")),
        "a head that draws no shape": avatarBox(VISOR, svg('<g class="visor-head"><path></path></g>')),
        "a head that is not laid out": avatarBox(VISOR, svg(head("display: none"))),
        "a picture that is not painted": avatarBox(VISOR, svg(head(), "visibility: hidden")),
        "a picture that is see-through": avatarBox(VISOR, svg(head(), "opacity: 0")),
      },
      VISOR_SELECTORS.live,
      live(centred(1.2, beside), undefined, beside),
      1.2,
    );
  });

  // jsdom computes paint from an element's own style, not from `fill="…"`, so these pages write it there.
  const painted = (paint: string, shapePaint = "") =>
    avatarBox(VISOR, svg(`<g class="visor-head" style="${paint}"><path style="${shapePaint}" ${at(BOX)}></path></g>`));
  /** What the app's stylesheet gives every head's shape: a ring that is transparent until a place colours it. */
  const NO_RING = "stroke: transparent; stroke-width: 3px";

  it("fails its step: a head whose shapes put nothing down, whatever their size", () => {
    fails(
      {
        "no fill and no stroke": painted("fill: none; stroke: none"),
        "no fill, and the app's transparent ring": painted(`fill: none; ${NO_RING}`),
        "a transparent fill": painted(`fill: transparent; stroke: none`),
        "a fill with no alpha": painted("fill: rgba(10, 20, 30, 0); stroke: none"),
        "a fill that is see-through": painted(`fill: #ff8800; fill-opacity: 0; ${NO_RING}`),
        "a stroke with no width": painted("fill: none; stroke: #ff8800; stroke-width: 0"),
        "a stroke that is see-through": painted("fill: none; stroke: #ff8800; stroke-width: 3px; stroke-opacity: 0"),
        "a shape that takes its own fill away": painted("fill: #ff8800; stroke: none", "fill: none"),
        "shapes in a group, none of them painted": avatarBox(
          VISOR,
          svg(`<g class="visor-head" style="fill: none; stroke: none"><g><path ${at(BOX)}></path></g></g>`),
        ),
      },
      VISOR_SELECTORS.live,
      live(centred(1.2, beside), undefined, beside),
      1.2,
    );
  });

  it("is not a head with a fill, or with a stroke that shows", () => {
    const heads = {
      "the app's head: filled, with the transparent ring": painted(`fill: #ff8800; ${NO_RING}`),
      "a stroke alone": painted("fill: none; stroke: #ff8800; stroke-width: 3px"),
      "a fill that is partly see-through": painted("fill: rgba(10, 20, 30, 0.4); stroke: none"),
      "a paint taken from the picture": painted("fill: url(#shade); stroke: none"),
      "one painted shape among empty ones": avatarBox(
        VISOR,
        svg(
          `<g class="visor-head" style="fill: none; stroke: none"><path ${at(BOX)}></path><path style="fill: #ff8800" ${at(BOX)}></path></g>`,
        ),
      ),
    };
    for (const [name, html] of Object.entries(heads))
      expect(read(page(sidebar(html))), name).toMatchObject({ blank: 0, avatars: [{ head: 40 }] });
  });

  it("fails its step: a composer mention", () => {
    const good = avatarBox(
      STILL,
      `<svg ${at(centred(1.2, beside))}><g class="visor-head"><path ${at(beside)}></path></g></svg>`,
      beside,
    );
    fails(
      { "an empty box": avatarBox(STILL, ""), "an empty picture": avatarBox(STILL, svg("")) },
      VISOR_SELECTORS.still,
      good,
      1.2,
    );
  });

  it("fails its step: a photo", () => {
    fails(
      {
        "no image": avatarBox(PHOTO, ""),
        "a broken image": avatarBox(PHOTO, photo('data-natural="0"')),
        "an image that has not loaded": avatarBox(PHOTO, photo("data-loading")),
        "an image with no size": avatarBox(PHOTO, "<img>"),
        "an image that is see-through": avatarBox(PHOTO, photo('style="opacity: 0"')),
      },
      VISOR_SELECTORS.photo,
      avatarBox(PHOTO, photo("", beside), beside),
      1,
    );
  });

  it("is not a mention that shows a photo, which this step leaves to the photo's own", () => {
    expect(read(page(sidebar(avatarBox(STILL, photo()))), VISOR_SELECTORS.still)).toMatchObject({
      blank: 0,
      avatars: [],
    });
  });

  it("is only a box that is on screen, and is counted once when something covers it", () => {
    const empty = avatarBox(VISOR, "");
    const wrapped = (style: string, where = BOX) => `<span style="${style}" ${at(where)}>${empty}</span>`;
    const away = [
      wrapped("display: none"),
      wrapped("visibility: hidden"),
      wrapped("opacity: 0"),
      wrapped("overflow: hidden", beside),
      avatarBox(VISOR, "", { ...BOX, width: 0 }),
    ];
    for (const html of away) expect(read(page(sidebar(html))), html).toMatchObject({ blank: 0, covered: 0 });
    const popUp = `<div ${at({ x: 60, y: 60, width: 120, height: 120 })}></div>`;
    expect(read(page(sidebar(`${empty}${popUp}`)))).toMatchObject({ blank: 0, covered: 1 });
  });

  // A source check, not a behaviour test: the picture of the photo is taken only once the photo has loaded.
  it("is not photographed while a photo still loads", () => {
    expect(source("scripts/e6-visor-steps.ts")).toMatch(
      /await waitForPhoto\(run, [^\n]*\);\s+await photograph\(run, "visor-photo"\);/u,
    );
    expect(source("scripts/e6-visor-steps.ts")).toContain("naturalWidth > 0");
  });
});

describe("a mask or a shaped clip above an avatar", () => {
  // Large enough to cut nothing, so that only the mask or the clip is left to see.
  const around = (style: string) =>
    live(
      centred(1.2),
      (inner) => `<span style="${style}" ${at({ x: 0, y: 0, width: 600, height: 600 })}>${inner}</span>`,
    );

  it("fails its step, since the check measures neither", () => {
    for (const style of [
      "mask-image: linear-gradient(to right, transparent, black)",
      "-webkit-mask-image: url(#fade)",
      "clip-path: polygon(0 0, 100% 0, 0 100%)",
      "clip-path: inset(0 0 12px 0)",
    ]) {
      const answer = read(page(sidebar(around(style))));
      expect(answer, style).toMatchObject({ masked: 1 });
      const verdict = framingVerdict("the sidebar", answer, { scale: 1.2, atLeast: 1 });
      expect(verdict.ok, style).toBe(false);
      expect(verdict.detail, style).toContain("under a mask or a clip-path: 1");
    }
  });

  it("is not reported where there is none", () => {
    expect(read(page(sidebar(around("mask-image: none; clip-path: none"))))).toMatchObject({ masked: 0 });
  });
});

/**
 * The app's own scroll fade (auth.css, on every scroller that createScrollFades marks), as Chromium computed it on the
 * settings panel in a hidden window (`11g-round4/`).
 */
const WHITE = "rgb(255, 255, 255)";
const CLEAR = "rgba(0, 0, 0, 0)";
const fades = (opaque = WHITE) => ({
  top: `linear-gradient(${CLEAR} 0px, ${opaque} 18px, ${opaque} 100%)`,
  bottom: `linear-gradient(${opaque} 0px, ${opaque} calc(100% - 18px), ${CLEAR} 100%)`,
  both: `linear-gradient(${CLEAR} 0px, ${opaque} 18px, ${opaque} calc(100% - 18px), ${CLEAR} 100%)`,
});

/** An attribute that tells what an element's computed style says, as Chromium computes it. */
const computed = (values: Record<string, string>) => `data-computed='${JSON.stringify(values)}'`;
/** What Chromium computes for a mask: the same value under both names. */
const masks = (mask: string, more: Record<string, string> = {}) =>
  computed({ maskImage: mask, webkitMaskImage: mask, ...more });

/** The classes that the app's scroller carries with a mask of these edges. */
const classesFor = (mask: string) =>
  [
    "settings-panel-content",
    mask.startsWith(`linear-gradient(${CLEAR}`) ? "scroll-fade-top" : "",
    mask.endsWith(`${CLEAR} 100%)`) ? "scroll-fade-bottom" : "",
  ]
    .filter(Boolean)
    .join(" ");

describe("the settings panel's scroll fade above an avatar", () => {
  const WIDE = { x: 0, y: 0, width: 600, height: 600 };
  /** One avatar, whose drawing runs from 100 to 140 across and from 98 to 138 down, in an element with a mask. */
  const under = (mask: string, box: Box = WIDE, more: Record<string, string> = {}, classes = classesFor(mask)) => {
    const answer = read(
      page(
        sidebar(
          live(centred(1.2), (inner) => `<span class="${classes}" ${masks(mask, more)} ${at(box)}>${inner}</span>`),
        ),
      ),
    );
    return { answer, verdict: framingVerdict("the sidebar", answer, { scale: 1.2, atLeast: 1 }) };
  };
  /**
   * The element's box such that what shows of the avatar ends `clear` px inside the named edge of it: its box runs down
   * to 140, 2 px past its drawing, and its drawing, with the antenna, up to 98, 2 px past its box.
   */
  const bottomAt = (clear: number): Box => ({ ...WIDE, height: 140 + clear });
  const topAt = (clear: number): Box => ({ ...WIDE, y: 98 - clear, height: 600 });

  it("passes, and says so, where the drawing is wholly clear of the faded 18 px", () => {
    for (const [name, mask] of Object.entries(fades())) {
      const { answer, verdict } = under(mask);
      expect(answer, name).toMatchObject({ masked: 0, faded: 0, underFade: 1, maskedBy: [] });
      expect(verdict.ok, name).toBe(true);
      expect(verdict.detail, name).toContain("1 under a scroll fade, clear of its faded edge");
    }
  });

  it("fails where the box or the drawing reaches into a faded edge, and names the element", () => {
    const { top, bottom, both } = fades();
    for (const [name, mask, edge] of [
      ["bottom", bottom, bottomAt],
      ["top", top, topAt],
      ["both, below", both, bottomAt],
      ["both, above", both, topAt],
    ] as const) {
      expect(under(mask, edge(18)).verdict.ok, `${name} 18`).toBe(true);
      const { answer, verdict } = under(mask, edge(17.5));
      expect(answer, name).toMatchObject({ masked: 0, faded: 1, underFade: 0 });
      expect(verdict.ok, name).toBe(false);
      expect(verdict.detail, name).toContain(
        `avatars that a scroll fade reaches: 1 (span.${classesFor(mask).split(" ").slice(0, 2).join(".")})`,
      );
    }
  });

  it("fades only the edges that its gradient fades", () => {
    expect(under(fades().bottom, topAt(0)).verdict.ok).toBe(true);
    expect(under(fades().top, bottomAt(0)).verdict.ok).toBe(true);
  });

  it("fails a drawing that leaves the element's box, which a mask cuts off also where nothing else clips", () => {
    for (const box of [
      { ...WIDE, x: 101, width: 499 },
      { ...WIDE, width: 139 },
    ])
      expect(under(fades().bottom, box).answer).toMatchObject({ faded: 1 });
    expect(under(fades().top, bottomAt(-1)).answer).toMatchObject({ faded: 1 });
  });

  it("takes any opaque colour, since the mask uses only how see-through it is", () => {
    for (const colour of ["rgb(23, 23, 23)", "oklch(0.97 0 0)", "color(srgb 1 1 1)"])
      expect(under(fades(colour).bottom).answer, colour).toMatchObject({ masked: 0, underFade: 1 });
  });

  it("is that fade on that scroller only: the same gradient on any other element fails as not measured", () => {
    for (const [mask, classes] of [
      [fades().bottom, "agent-list scroll-fade-bottom"],
      [fades().bottom, "scroll-fade-bottom"],
      [fades().both, "marketplace-list scroll-fade-top scroll-fade-bottom"],
      // The scroller without the class that puts the mask there.
      [fades().bottom, "settings-panel-content"],
      // The gradient and the classes must say the same edges.
      [fades().bottom, "settings-panel-content scroll-fade-top"],
      [fades().both, "settings-panel-content scroll-fade-bottom"],
      [fades().top, "settings-panel-content scroll-fade-top scroll-fade-bottom"],
    ] as const) {
      const { answer, verdict } = under(mask, WIDE, {}, classes);
      expect(answer, classes).toMatchObject({ masked: 1, underFade: 0 });
      expect(verdict.ok, classes).toBe(false);
      expect(verdict.detail, classes).toContain(
        `under a mask or a clip-path: 1 (span.${classes.split(" ").slice(0, 2).join(".")}); neither is measured`,
      );
    }
  });

  it("needs the gradient too: on that scroller every other mask or clip fails as not measured", () => {
    const { bottom } = fades();
    const others: readonly (readonly [string, Record<string, string>?])[] = [
      [fades("rgba(255, 255, 255, 0.5)").bottom],
      [fades("oklch(0.97 0 0 / 0.5)").bottom],
      [fades(CLEAR).bottom],
      [bottom.replace("18px", "24px")],
      [bottom.replace("linear-gradient(", "linear-gradient(to right, ")],
      [bottom.replace("linear-gradient(", "repeating-linear-gradient(")],
      [bottom.replace("linear-gradient(", "radial-gradient(")],
      // The sidebar list's own fade is two layers.
      [`${bottom}, ${fades().top}`],
      [`linear-gradient(${WHITE} 0px, ${CLEAR} 50%, ${WHITE} calc(100% - 18px), ${CLEAR} 100%)`],
      ['url("#fade")'],
      // The two names of the property saying different things.
      ["none", { webkitMaskImage: 'url("#fade")' }],
      [bottom, { webkitMaskImage: 'url("#fade")' }],
      [bottom, { clipPath: "inset(0px 0px 12px)" }],
    ];
    for (const [mask, more] of others) {
      const { answer, verdict } = under(mask, WIDE, more, "settings-panel-content scroll-fade-bottom");
      const label = `${mask} ${JSON.stringify(more)}`;
      expect(answer, label).toMatchObject({ masked: 1, underFade: 0 });
      expect(verdict.detail, label).toContain(
        "under a mask or a clip-path: 1 (span.settings-panel-content.scroll-fade-bottom); neither is measured",
      );
    }
  });

  it("fails a fade that does not lie over the element's box as the app lays it", () => {
    for (const [property, value] of [
      ["maskSize", "100% 50%"],
      ["maskPosition", "0px 40px"],
      ["maskRepeat", "no-repeat"],
      ["maskMode", "luminance"],
      ["maskOrigin", "content-box"],
      ["maskClip", "content-box"],
      ["maskComposite", "exclude"],
      ["webkitMaskBoxImageSource", "url(#frame)"],
    ] as const) {
      expect(under(fades().bottom, WIDE, { [property]: value }).answer, property).toMatchObject({
        masked: 1,
        underFade: 0,
      });
    }
  });

  it("fails a fade on an element that a transform draws at another size than it takes", () => {
    const window = page(
      sidebar(
        live(
          centred(1.2),
          (inner) =>
            `<span class="settings-panel-content scroll-fade-bottom" ${masks(fades().bottom)} ${at(WIDE)} data-layout="600 300">${inner}</span>`,
        ),
      ),
    );
    expect(read(window)).toMatchObject({ masked: 1 });
  });

  /** The settings panel's scroller itself, as a list that scrolls. */
  const scroller = (mask: string, box: Box, more: string) => (inner: string) =>
    `<span class="${classesFor(mask)}" style="overflow-y: auto" ${masks(mask)} ${at(box)} ${more}>${inner}</span>`;

  // Band overlap is judged at the avatar's judged position, as a cut is (Manager).
  it("passes a cut avatar in a faded band that is clear of both bands where it is judged, after scrolling", () => {
    // Scrolled so that the scroller's top edge, at 100, cuts the antenna. It is brought toward the middle, 100 px down.
    const held = scroller(
      fades().both,
      { x: 0, y: 100, width: 600, height: 400 },
      'data-holds="600 600" data-scroll="0 100"',
    );
    const answer = read(page(sidebar(live(centred(1.2), held))));
    expect(answer).toMatchObject({ scrolled: 1, masked: 0, faded: 0, underFade: 1, unrestored: 0, maskedBy: [] });
    expect(framingVerdict("the sidebar", answer, { scale: 1.2, atLeast: 1 }).ok).toBe(true);
  });

  it("fails a cut avatar that is still in a faded band where it is judged, after scrolling", () => {
    // The faded bottom edge, at 130, cuts it. The list can scroll 22 px only: its box then ends at 118, clear of the
    // edge but 6 px into the band, which starts at 112.
    const held = scroller(fades().bottom, { x: 0, y: 30, width: 600, height: 100 }, 'data-holds="600 122"');
    const answer = read(page(sidebar(live(centred(1.2), held))));
    expect(answer).toMatchObject({ scrolled: 1, masked: 0, faded: 1, underFade: 0, unrestored: 0 });
  });

  it("holds a list that it scrolled to both faded edges, since the list's classes are of where it stood", () => {
    // The scroller's top edge, which is not faded, cuts the antenna. It can scroll back by 5 px only, which leaves the
    // avatar 5 px from that edge, where the list would then fade.
    const held = scroller(
      fades().bottom,
      { x: 0, y: 100, width: 600, height: 200 },
      'data-holds="600 205" data-scroll="0 5"',
    );
    const answer = read(page(sidebar(live(centred(1.2), held))));
    expect(answer).toMatchObject({ scrolled: 1, masked: 0, faded: 1, unrestored: 0 });
  });

  /**
   * The settings case as a hidden 1200 × 820 window laid it out on the app's component page (`11g-round4/`): the
   * scroller from 39 to 815, the settings avatar's box 62 px from 71, and the lowest picker avatar's box ending at 771.
   */
  const settingsCase = (lowestPickerBottom: number) => {
    const large = { x: 989, y: 71, width: 62, height: 62 };
    const small = { x: 902, y: lowestPickerBottom - 38, width: 38, height: 38 };
    const held = scroller(fades().bottom, { x: 841, y: 39, width: 359, height: 776 }, 'data-holds="359 1068"');
    const window = page(
      sidebar(held(live(centred(1.2, large), undefined, large) + live(centred(1.2, small), undefined, small))).replace(
        'data-box="0 0 600 600"',
        'data-box="0 0 1200 820"',
      ),
    );
    window.eval(`Object.defineProperties(window, { innerWidth: { value: 1200 }, innerHeight: { value: 820 } })`);
    return read(window);
  };

  it("passes the settings case as it is laid out, and fails it with a picker avatar in the band from 797", () => {
    const answer = settingsCase(771);
    expect(answer).toMatchObject({ masked: 0, faded: 0, underFade: 2, covered: 0, scrolled: 0 });
    expect(framingVerdict("the picker", answer, { scale: 1.2, atLeast: 2 }).ok).toBe(true);
    expect(settingsCase(797)).toMatchObject({ faded: 0, underFade: 2 });
    expect(settingsCase(798)).toMatchObject({ faded: 1, underFade: 1 });
  });

  // A source check, not a behaviour test: the one mask that is measured is the one that the app puts on this scroller.
  it("names the scroller and the fade as the app's source writes them", () => {
    expect(source("packages/ui/src/components/SettingsPanel.tsx")).toContain(
      'class={["settings-panel-content", fades.classes()]}',
    );
    expect(source("packages/ui/src/components/createScrollFades.ts")).toContain(
      'return { "scroll-fade-top": fades.top, "scroll-fade-bottom": fades.bottom };',
    );
    const styles = source("packages/ui/src/features/account/auth.css");
    for (const rule of [
      ".scroll-fade-top:not(.scroll-fade-bottom) {",
      ".scroll-fade-bottom:not(.scroll-fade-top) {",
      ".scroll-fade-top.scroll-fade-bottom {",
      "var(--openbot-text-primary) 18px",
      "var(--openbot-text-primary) calc(100% - 18px)",
    ])
      expect(styles, rule).toContain(rule);
  });

  it("names at most three elements, each by its tag and two classes at most, and lets nothing else out", () => {
    const wrap = (inner: string) =>
      [1, 2, 3, 4].reduce(
        (held, n) =>
          `<span class="m${n} second third" title="Bob, private" style="mask-image: url(#a)" ${at(WIDE)}>${held}</span>`,
        inner,
      );
    const answer = read(page(sidebar(live(centred(1.2), wrap))));
    expect(answer?.maskedBy).toEqual(["span.m1.second", "span.m2.second", "span.m3.second"]);
    expect(JSON.stringify(answer)).not.toMatch(/Alice|Bob|private/u);
  });
});

describe("the avatars that a place must show by name", () => {
  const beside = { x: 300, y: 100, width: 40, height: 40 };
  const spare = live(centred(1.2, beside), undefined, beside);
  const named = (html: string, root: string, selector: string, containing?: string) =>
    decodeFramingRead(
      page(`<body>${html}</body>`).eval(framingProbeSource({ root, containing, target: { selector, kind: "live" } })),
    );
  const slot = (inner: string) => `<span id="slot" ${at(BOX)}>${inner}</span>`;

  it("are these four, each at the size its design gives", () => {
    expect(VISOR_NAMED).toEqual({
      preview: {
        place: "The first-agent preview",
        root: ".first-agent-setup-panel .first-agent-live-avatar",
        selector: ".agent-avatar-visor",
        px: 72,
      },
      header: {
        place: "The chat header's avatar",
        root: "header.conversation-header button.conversation-title",
        selector: ".agent-avatar-visor",
        px: 18,
      },
      settings: {
        place: "The settings avatar",
        root: "button.agent-settings-avatar",
        selector: ".agent-avatar-visor",
        px: 62,
      },
      sentMention: {
        place: "The mention in the sent message",
        root: ".message-entry-user",
        selector: ".message-agent-tag .agent-avatar-visor",
        px: 16,
      },
    });
  });

  it("pass as one avatar at its size, give or take 1 px, and say how wide the window was", () => {
    const answer = named(slot(live(centred(1.2))), "#slot", ".agent-avatar-visor");
    for (const px of [39, 40, 41]) expect(namedFramingVerdict("the one", answer, px).ok, String(px)).toBe(true);
    expect(namedFramingVerdict("the one", answer, 40).detail).toContain("window 1024 px wide");
    for (const px of [38, 42, 18]) {
      const verdict = namedFramingVerdict("the one", answer, px);
      expect(verdict.ok, String(px)).toBe(false);
      expect(verdict.detail, String(px)).toContain(`40 × 40 px, ${px} × ${px} expected`);
    }
  });

  /** One avatar whose box is `width` by `height`, with its picture at 120% of both and centred. */
  const shaped = (width: number, height: number) => {
    const box = { x: 100, y: 100, width, height };
    const picture = { x: 100 - width * 0.1, y: 100 - height * 0.1, width: width * 1.2, height: height * 1.2 };
    const html = `<span id="slot" ${at(box)}>${live(picture, undefined, box)}</span>`;
    return named(html, "#slot", ".agent-avatar-visor");
  };

  it("fail a box with the designed width and another height, though its picture fills it at 120% of both", () => {
    const squashed = shaped(62, 40);
    expect(framingVerdict("the one", squashed, { scale: 1.2, atLeast: 1 }).ok).toBe(true);
    const verdict = namedFramingVerdict("the one", squashed, 62);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("62 × 40 px, 62 × 62 expected");
  });

  it("hold both sides to the designed size give or take 1 px, and to each other", () => {
    const verdict = (width: number, height: number) => namedFramingVerdict("the one", shaped(width, height), 62).ok;
    for (const [width, height] of [
      [62, 62],
      [63, 63],
      [61, 61],
      [62.4, 62],
    ] as const)
      expect(verdict(width, height), `${width} × ${height}`).toBe(true);
    // The last is within 1 px on each side, but not square.
    for (const [width, height] of [
      [40, 62],
      [62, 63.5],
      [62, 60.5],
      [63.5, 63.5],
      [61, 63],
    ] as const)
      expect(verdict(width, height), `${width} × ${height}`).toBe(false);
  });

  it("fail when the one is missing, whatever else the page has to spare, or when two stand where one is meant", () => {
    const missing = named(`${slot("")}${spare}`, "#slot", ".agent-avatar-visor");
    expect(namedFramingVerdict("the one", missing, 40).ok).toBe(false);
    expect(namedFramingVerdict("the one", named(spare, "#slot", ".agent-avatar-visor"), 40).ok).toBe(false);
    const aside = { x: 200, y: 100, width: 40, height: 40 };
    const two = `<span id="slot" ${at({ x: 100, y: 100, width: 140, height: 40 })}>${live(centred(1.2))}${live(centred(1.2, aside), undefined, aside)}</span>`;
    const verdict = namedFramingVerdict("the one", named(two, "#slot", ".agent-avatar-visor"), 40);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("2 shown, one expected");
  });

  it("fail where the named one fails any framing check", () => {
    const cut = named(slot(live(centred(1))), "#slot", ".agent-avatar-visor");
    expect(namedFramingVerdict("the one", cut, 40).ok).toBe(false);
    expect(namedFramingVerdict("the one", null, 40).ok).toBe(false);
  });

  it("find the mention inside the message that holds the words, not an older one or one beside them", () => {
    const words = "ready-1";
    const chip = (where: Box) =>
      `<span class="message-agent-tag">${live(centred(1.2, where), undefined, where)}</span>`;
    const entry = (kind: string, inner: string, where: Box) =>
      `<div class="message-entry message-entry-${kind}" ${at(where)}>${inner}</div>`;
    const older = entry("user", `${chip(BOX)} an earlier message`, BOX);
    const reply = entry("agent", `${words} ${chip(beside)}`, beside);
    const sent = (inner: string) => entry("user", `${inner} ${words}`, { x: 100, y: 200, width: 40, height: 40 });
    const find = (html: string) => named(html, VISOR_NAMED.sentMention.root, VISOR_NAMED.sentMention.selector, words);
    expect(find(`${older}${reply}${sent("")}`)?.avatars).toEqual([]);
    expect(find(`${older}${reply}`)?.avatars).toEqual([]);
    const lower = { x: 100, y: 200, width: 40, height: 40 };
    expect(find(`${older}${reply}${sent(chip(lower))}`)?.avatars).toHaveLength(1);
  });

  // A source check, not a behaviour test: each named avatar is asked for by the step that shows it.
  it("are each asked for by a live step", () => {
    const steps = source("scripts/e6-visor-steps.ts");
    for (const name of Object.keys(VISOR_NAMED)) expect(steps, name).toContain(`VISOR_NAMED.${name}`);
    expect(source("packages/ui/src/features/agents/FirstAgentSetup.tsx")).toContain("first-agent-live-avatar");
    expect(source("packages/ui/src/features/conversation/ChatMessageRow.tsx")).toContain('"message-entry-user"');
  });
});

describe("a step's detail in the report", () => {
  // The report keeps the first 400 characters of a step's detail.
  const KEPT = 400;
  const measured = (count: number, boxes: readonly number[]): FramingRead => ({
    avatars: Array.from({ length: count }, (_, index) => ({
      box: boxes[index % boxes.length] ?? 16,
      height: boxes[index % boxes.length] ?? 16,
      scaleX: 1.2,
      scaleY: 1.2,
      shiftX: 0,
      shiftY: 0,
      cut: 0,
      head: 13,
    })),
    scrolled: 0,
    covered: 0,
    blank: 0,
    masked: 0,
    faded: 0,
    underFade: count,
    maskedBy: [],
    errors: 0,
    unrestored: 0,
    windowWidth: 1200,
  });
  const turn = { ok: true, detail: "Its turn finished." };
  const place = (name: string, count: number, boxes: readonly number[]) =>
    framingVerdict(name, measured(count, boxes), { scale: 1.2, atLeast: 1 });
  const named = (key: keyof typeof VISOR_NAMED) =>
    namedFramingVerdict(VISOR_NAMED[key].place, measured(1, [VISOR_NAMED[key].px]), VISOR_NAMED[key].px);
  /** The live steps that join the most, as they pass. */
  const steps = () => ({
    mention: [
      place("The composer mention", 1, [16]),
      named("sentMention"),
      turn,
      { ok: true, detail: "Head 13 px before sending, 13 px after." },
    ],
    firstAgent: [place("The first-agent screen", 17, [18, 24, 42, 72]), named("preview")],
    settings: [named("settings"), place("The avatar picker", 29, [30, 38])],
    conversation: [place("The conversation", 1, [18]), named("header")],
  });

  it("fits a passing step whole, and says once that it is geometry and paint only", () => {
    for (const [name, parts] of Object.entries(steps())) {
      const step = framingStep(...parts);
      expect(step.ok, name).toBe(true);
      expect(step.detail.length, name).toBeLessThanOrEqual(KEPT);
      expect(step.detail.match(/Geometry and paint only/gu), name).toHaveLength(1);
    }
  });

  it("keeps a failure's reason in what the report keeps, wherever in the step it comes", () => {
    const reason = "Head 13 px before sending, 7 px after.";
    for (const [name, parts] of Object.entries(steps()))
      for (let at = 0; at < parts.length; at += 1) {
        const step = framingStep(...parts.map((part, index) => (index === at ? { ok: false, detail: reason } : part)));
        expect(step.ok, name).toBe(false);
        expect(step.detail.slice(0, KEPT), `${name} ${at}`).toContain(reason);
      }
  });

  it("keeps all three of the motion step's failures in what the report keeps", () => {
    const wrong = { shown: true, running: 3, blinks: 0, reducedAtStart: false, reducedNow: false };
    const detail = motionVerdict({ focused: wrong, background: wrong, reduced: wrong }).detail.slice(0, KEPT);
    for (const reason of [
      "focused: the avatar did not blink",
      "background: motion went on",
      "reduced: the page did not ask",
    ])
      expect(detail).toContain(reason);
  });
});

describe("the lists that the framing check scrolls", () => {
  // An avatar at the edge of a list that sits in another: the inner list moves first, and showing it moves the outer.
  const nested = () => {
    const list = (id: string, box: Box, scrolledTo: number, inner: string) =>
      `<span id="${id}" style="overflow-x: hidden; overflow-y: auto" ${at(box)} data-holds="${box.width} 400" data-scroll="0 ${scrolledTo}">${inner}</span>`;
    const beside = { x: 300, y: 100, width: 40, height: 40 };
    const inner = list("inner", { x: 80, y: 60, width: 80, height: 70 }, 0, live(centred(1.2)));
    const outer = list("outer", { x: 80, y: 80, width: 80, height: 100 }, 60, inner);
    // A good avatar stands beside them, so that the place has enough without the one at the edges.
    return page(sidebar(`${outer}${live(centred(1.2, beside), undefined, beside)}`));
  };
  const stand = (window: FixtureWindow) =>
    window.eval(`["inner", "outer"].map((id) => id + " " + document.getElementById(id).scrollTop).join(", ")`);
  const AS_FOUND = "inner 0, outer 60";
  /** Replaces one list's `scrollTo`; `call` counts its calls, and `real` is the one it replaces. */
  const tamper = (window: FixtureWindow, id: string, body: string) =>
    window.eval(`{ const list = document.getElementById("${id}"); const real = list.scrollTo.bind(list); let call = 0;
      list.scrollTo = (to) => { call += 1; ${body} }; }`);
  /** What the probe answers, or `null` when it throws, so that where the lists stand is looked at either way. */
  const attempt = (window: FixtureWindow) => {
    try {
      return read(window);
    } catch {
      return null;
    }
  };
  const judged = (answer: ReturnType<typeof read>) => framingVerdict("the list", answer, { scale: 1.2, atLeast: 1 });

  it("are both scrolled to show the avatar, and both put back", () => {
    const window = nested();
    window.eval(`window.moved = []; for (const id of ["inner", "outer"]) {
      const list = document.getElementById(id); const real = list.scrollTo.bind(list);
      list.scrollTo = (to) => { real(to); window.moved.push(id + " " + list.scrollTop); }; }`);
    const answer = attempt(window);
    expect(window.eval("window.moved.join(', ')")).toMatch(/^inner \d+, outer \d+, /u);
    expect(answer).toMatchObject({ scrolled: 1, errors: 0, unrestored: 0 });
    expect(judged(answer).ok).toBe(true);
    expect(stand(window)).toBe(AS_FOUND);
  });

  it("are all put back, and the step fails, when scrolling the outer one throws after the inner one moved", () => {
    const failures = {
      "before it moves": 'throw new Error("injected")',
      "after it moves": 'real(to); if (call === 1) throw new Error("injected")',
    };
    for (const [when, body] of Object.entries(failures)) {
      const window = nested();
      tamper(window, "outer", body);
      const answer = attempt(window);
      expect(stand(window), when).toBe(AS_FOUND);
      expect(answer, when).toMatchObject({ errors: 1, unrestored: 0 });
      expect(judged(answer).ok, when).toBe(false);
      expect(judged(answer).detail, when).toContain("threw");
      // Where everything is back, later pictures show what the run says they show.
      expect(whyCapturesStop("the list", answer), when).toBeNull();
    }
  });

  it("fail the step and stop later pictures when one will not go back, with the others still put back", () => {
    const failures = {
      "ignores the way back": "if (call === 1) real(to)",
      "throws on the way back": 'if (call > 1) throw new Error("injected"); real(to)',
    };
    for (const [how, body] of Object.entries(failures)) {
      const window = nested();
      // The inner list is the first to be put back, so the outer one must not wait on it.
      tamper(window, "inner", body);
      const answer = attempt(window);
      expect(stand(window), how).toMatch(/^inner [1-9]\d*, outer 60$/u);
      expect(answer, how).toMatchObject({ unrestored: 1 });
      expect(judged(answer).ok, how).toBe(false);
      expect(judged(answer).detail, how).toContain("not put back");
      expect(whyCapturesStop("the list", answer), how).toContain("the list");
    }
  });

  it("stop later pictures when a place could not be read, since nothing says that its lists are back", () => {
    expect(whyCapturesStop("the list", null)).toContain("could not be read");
    expect(whyCapturesStop("the list", read(page(sidebar(live(centred(1.2))))))).toBeNull();
  });

  // A source check, not a behaviour test: the run's one screenshot call stands behind the stop.
  it("have every screenshot of the run behind the stop, which the framing and settings steps can set", () => {
    const run = source("scripts/e6-no-upstream-e2e.ts");
    const steps = source("scripts/e6-visor-steps.ts");
    expect(run).toMatch(
      /async function shot\([\s\S]{0,300}?stoppedCaptures\.get\(page\)[\s\S]{0,200}?throw new Error[\s\S]{0,200}?await page\.screenshot\(/u,
    );
    expect(run.match(/\.screenshot\(\{/gu)).toHaveLength(1);
    expect(steps).not.toMatch(/page\.screenshot\(/u);
    expect(run).toContain("stopCaptures: (reason) => stoppedCaptures.set(page, reason)");
    expect(steps).toContain("whyCapturesStop(place, read)");
    expect(steps).toContain('run.stopCaptures("agent settings could not be closed")');
  });
});

describe("motion in the running app", () => {
  const still = { shown: true, running: 0, blinks: 0, reducedAtStart: false, reducedNow: false };
  const moving = { ...still, running: 1, blinks: 2 };
  const less = { ...still, reducedAtStart: true, reducedNow: true };
  const reads = { focused: moving, background: still, reduced: less };

  it("passes when the avatar blinks while the window is used, and holds still otherwise", () => {
    expect(motionVerdict(reads).ok).toBe(true);
    expect(motionVerdict(reads).detail).toMatch(/^Motion state of the settings avatar only/u);
  });

  it("fails when no blink was seen, something kept moving, the avatar was not shown, or a read is missing", () => {
    expect(motionVerdict({ ...reads, focused: still }).ok).toBe(false);
    expect(motionVerdict({ ...reads, focused: { ...moving, shown: false } }).ok).toBe(false);
    for (const condition of ["background", "reduced"] as const) {
      const quiet = reads[condition];
      expect(motionVerdict({ ...reads, [condition]: { ...quiet, running: 1 } }).ok, condition).toBe(false);
      expect(motionVerdict({ ...reads, [condition]: { ...quiet, blinks: 1 } }).ok, condition).toBe(false);
      expect(motionVerdict({ ...reads, [condition]: { ...quiet, shown: false } }).ok, condition).toBe(false);
      expect(motionVerdict({ ...reads, [condition]: { ...quiet, blinks: -1 } }).ok, condition).toBe(false);
      expect(motionVerdict({ ...reads, [condition]: null }).ok, condition).toBe(false);
    }
  });

  it("fails when the page did not ask for less motion where it should have, or did where it should not", () => {
    for (const wrong of [
      { reduced: { ...less, reducedAtStart: false } },
      { reduced: { ...less, reducedNow: false } },
      { reduced: still },
      { focused: { ...moving, reducedAtStart: true, reducedNow: true } },
      { background: less },
    ]) {
      const verdict = motionVerdict({ ...reads, ...wrong });
      expect(verdict.ok, JSON.stringify(wrong)).toBe(false);
      expect(verdict.detail, JSON.stringify(wrong)).toContain("less motion");
    }
  });

  const TARGET = "button .agent-avatar-visor";
  /** A hidden avatar before the shown one, both under a button. */
  const twoAvatars = () => {
    const hidden = live(centred(1.2), (inner) => `<span style="display: none">${inner}</span>`);
    const window = page(`<body><button>${hidden}</button><button>${live(centred(1.2))}</button></body>`);
    // jsdom has no animations.
    window.eval("Element.prototype.getAnimations = () => []");
    return window;
  };
  const blink = async (window: FixtureWindow, which: number) => {
    window.eval(`{ const avatar = document.querySelectorAll(".agent-avatar-visor")[${which}];
      avatar.setAttribute("data-blink", ""); }`);
    await new Promise((done) => setTimeout(done, 0));
    window.eval(`document.querySelectorAll(".agent-avatar-visor")[${which}].removeAttribute("data-blink")`);
  };
  let watches = 0;
  const watched = async (window: FixtureWindow, during: () => Promise<void> = async () => undefined) => {
    watches += 1;
    const start = window.eval(motionStartSource(watches));
    await during();
    return boundMotionRead(watches, start, window.eval(motionReadSource()));
  };

  it("watches one shown avatar, and counts no other one's blinks", async () => {
    const window = twoAvatars();
    expect(window.eval(motionPinSource(TARGET))).toBe(true);
    expect(await watched(window, () => blink(window, 0))).toEqual(still);
    expect(await watched(window, () => blink(window, 1))).toEqual({ ...still, blinks: 1 });
  });

  it("takes a read only from the watch that it started", async () => {
    const window = twoAvatars();
    window.eval(motionPinSource(TARGET));
    const start = window.eval(motionStartSource(1));
    const read = window.eval(motionReadSource());
    expect(boundMotionRead(1, start, read)).toEqual(still);
    // The next start never reached the page: what the page still holds is the earlier watch, which saw nothing move.
    expect(boundMotionRead(2, undefined, read)).toBeNull();
    expect(boundMotionRead(2, { started: 2, reduced: false }, read)).toBeNull();
    expect(boundMotionRead(1, { started: 0, reduced: false }, read)).toBeNull();
    expect(motionVerdict({ focused: moving, background: boundMotionRead(2, undefined, read), reduced: less }).ok).toBe(
      false,
    );
  });

  it("starts no watch when there is no chosen avatar", () => {
    const window = twoAvatars();
    expect(window.eval(motionStartSource(7))).toMatchObject({ started: 0 });
  });

  it("notes whether less motion is asked for when the watch starts, and when it is read", async () => {
    const window = twoAvatars();
    window.eval(motionPinSource(TARGET));
    window.eval("window.askedForLess = true");
    expect(await watched(window)).toMatchObject({ reducedAtStart: true, reducedNow: true });
    expect(
      await watched(window, async () => {
        window.eval("window.askedForLess = false");
      }),
    ).toMatchObject({ reducedAtStart: true, reducedNow: false });
  });

  it("fails an avatar that is hidden, replaced or covered while it should hold still", async () => {
    const changes = {
      hidden: 'document.querySelectorAll("button")[1].style.display = "none"',
      replaced: 'document.querySelectorAll("button")[1].innerHTML = document.querySelectorAll("button")[1].innerHTML',
      covered: `document.body.insertAdjacentHTML("beforeend", '<div ${at(BOX)}></div>')`,
    };
    for (const [name, change] of Object.entries(changes)) {
      const window = twoAvatars();
      window.eval(motionPinSource(TARGET));
      const focused = await watched(window, () => blink(window, 1));
      window.eval(change);
      const quiet = await watched(window);
      expect(quiet?.shown, name).toBe(false);
      expect(motionVerdict({ focused, background: quiet, reduced: quiet }).ok, name).toBe(false);
    }
  });

  it("fails an avatar that is hidden when the watch starts and back when it ends", async () => {
    const window = twoAvatars();
    window.eval(motionPinSource(TARGET));
    window.eval('document.querySelectorAll("button")[1].style.display = "none"');
    const read = await watched(window, async () => {
      window.eval('document.querySelectorAll("button")[1].style.display = ""');
    });
    expect(read?.shown).toBe(false);
  });

  it("finds nothing to watch when no match is shown", () => {
    const window = page(
      `<body><button>${live(centred(1.2), (inner) => `<span style="display: none">${inner}</span>`)}</button></body>`,
    );
    expect(window.eval(motionPinSource(TARGET))).toBe(false);
    expect(window.eval(motionPinSource("button .absent"))).toBe(false);
  });

  it("rests the pointer only where it hovers no avatar and no control that moves one", () => {
    const window = page(
      `<body><button id="row">${live(centred(1.2))}</button><button id="plain">x</button><p id="empty"></p></body>`,
    );
    // Which element lies under a point is the layout's business: the fixture answers with one for each column.
    window.eval(`innerWidth = 1000; innerHeight = 800; document.elementFromPoint = (x) =>
      document.querySelector(x < 300 ? ".agent-avatar-visor" : x < 600 ? "#row" : x < 800 ? "#plain" : "#empty")`);
    // The first two columns' answers are an avatar and the button that holds one; the third's is a button without.
    expect(decodeNeutralPoint(window.eval(neutralPointSource()))).toEqual({ x: 600, y: 80 });
    window.eval('document.elementFromPoint = () => document.querySelector("#row")');
    expect(window.eval(neutralPointSource())).toBeNull();
  });
});

describe("the selectors", () => {
  it("name classes that the app still writes", () => {
    const written: Readonly<Record<string, readonly string[]>> = {
      "packages/ui/src/features/agents/AgentAvatar.tsx": [
        "agent-avatar-visor",
        "visor-avatar-svg",
        "agent-avatar-custom",
      ],
      "packages/ui/src/features/conversation/composer-tokens.ts": ["composer-mention-avatar"],
      "packages/ui/src/features/conversation/RichMessageText.tsx": ["message-agent-tag"],
      "packages/ui/src/features/conversation/ConversationHeader.tsx": ["conversation-title", "conversation-header"],
      "packages/ui/src/features/conversation/AgentSettingsPanel.tsx": ["agent-settings-avatar", "avatar-editor"],
      "packages/ui/src/features/agents/FirstAgentSetup.tsx": ["first-agent-setup-panel"],
      "packages/ui/src/features/conversation/ComposerEditor.tsx": ["composer-editor-surface", "mention-picker-option"],
      "packages/ui/src/features/sidebar/SidebarFrame.tsx": ["agent-sidebar"],
      "src/renderer/src/features/conversation/ConversationView.tsx": ["conversation-panel"],
    };
    for (const [file, names] of Object.entries(written))
      for (const name of names) expect(source(file), `${file}: ${name}`).toContain(name);
  });
});
