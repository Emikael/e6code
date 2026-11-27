import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AppLogo } from "@openbot/brand/AppLogo";
import { AMBIENT_MOTION_PAUSED_ATTRIBUTE } from "@openbot/brand/ambient-motion";
import { APP_LOGO_EYE, APP_LOGO_IRIS_REACH, APP_LOGO_IRIS_REST, APP_LOGO_SIZE } from "@openbot/brand/app-logo-shape";
import { AMBIENT_MOTION_PAUSED_ATTRIBUTE as UI_PAUSED_ATTRIBUTE } from "@openbot/ui/ambient-motion";
import { fireEvent, render, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * T11 (11c): the Loop logo keeps the moments of the old one (blink, wink, the five-click party, pointer follow) and
 * stops its motion under reduced motion, while AmbientMotion is paused and while the logo is off screen. The CSS reads
 * the data attributes and custom properties that these tests check.
 */

let reducedMotion = false;

/** jsdom has no IntersectionObserver; a test that wants one gets this, and drives it. */
/** What the logo reads of an entry. */
type SeenEntry = { target: Element; isIntersecting: boolean };

class FakeObserver {
  static all: FakeObserver[] = [];
  targets: Element[] = [];
  disconnected = false;
  constructor(private readonly callback: (entries: SeenEntry[]) => void) {
    FakeObserver.all.push(this);
  }
  observe(target: Element): void {
    this.targets.push(target);
  }
  disconnect(): void {
    this.disconnected = true;
  }
  show(isIntersecting: boolean): void {
    this.callback(this.targets.map((target) => ({ target, isIntersecting })));
    flush();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  reducedMotion = false;
  FakeObserver.all = [];
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reducedMotion && query === "(prefers-reduced-motion: reduce)",
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute(AMBIENT_MOTION_PAUSED_ATTRIBUTE);
});

const runNextTimer = () => {
  vi.advanceTimersToNextTimer();
  flush();
};
const finishTimers = () => {
  vi.runOnlyPendingTimers();
  flush();
};

const LABEL = "Animer le logo";

/** An interactive logo, found as a reader finds it: a button with the caller's label. */
function mount(props: { animation?: "blink"; pointerArea?: HTMLElement } = {}) {
  const view = render(() => <AppLogo variant="production" interactive label={LABEL} {...props} />);
  flush();
  const logo = view.getByRole("button", { name: LABEL });
  return { ...view, logo };
}

describe("the blink", () => {
  const blinking = (logo: Element) => logo.hasAttribute("data-blink");
  /** Whether the logo blinks at any of its next timers: enough of them for several blinks. */
  const blinksAgain = (logo: Element) =>
    Array.from({ length: 8 }, () => {
      runNextTimer();
      return blinking(logo);
    }).some(Boolean);

  it("closes the eye and opens it again, time after time", () => {
    const { logo } = mount({ animation: "blink" });
    const seen = Array.from({ length: 4 }, () => {
      runNextTimer();
      return blinking(logo);
    });
    expect(seen).toEqual([true, false, true, false]);
  });

  it("is skipped while the ambient motion is paused, and comes back", () => {
    const { logo } = mount({ animation: "blink" });
    document.documentElement.setAttribute(AMBIENT_MOTION_PAUSED_ATTRIBUTE, "");
    expect(blinksAgain(logo)).toBe(false);
    document.documentElement.removeAttribute(AMBIENT_MOTION_PAUSED_ATTRIBUTE);
    expect(blinksAgain(logo)).toBe(true);
  });

  it("is skipped while the logo is off screen, which the logo also marks for the CSS loops", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const { logo, unmount } = mount({ animation: "blink" });
    const [observer] = FakeObserver.all;
    expect(observer?.targets).toEqual([logo]);
    observer?.show(false);
    expect(logo.hasAttribute("data-offscreen")).toBe(true);
    expect(blinksAgain(logo)).toBe(false);
    observer?.show(true);
    expect(logo.hasAttribute("data-offscreen")).toBe(false);
    expect(blinksAgain(logo)).toBe(true);
    unmount();
    expect(observer?.disconnected).toBe(true);
  });

  it("works where there is no IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { logo } = mount({ animation: "blink" });
    expect(blinksAgain(logo)).toBe(true);
    expect(logo.hasAttribute("data-offscreen")).toBe(false);
  });

  it("is not there under reduced motion", () => {
    reducedMotion = true;
    expect(blinksAgain(mount({ animation: "blink" }).logo)).toBe(false);
  });

  it("shares the paused attribute with the interface package", () => {
    expect(UI_PAUSED_ATTRIBUTE).toBe(AMBIENT_MOTION_PAUSED_ATTRIBUTE);
    expect(AMBIENT_MOTION_PAUSED_ATTRIBUTE).toBe("data-openbot-ambient-motion-paused");
  });
});

describe("an interactive logo", () => {
  const interactive = () => mount();

  it("is a button with the caller's label, and any other logo is no button", () => {
    expect(mount().logo.getAttribute("tabindex")).toBe("0");
    const still = render(() => <AppLogo variant="production" />);
    expect(within(still.container).queryByRole("button", { hidden: true })).toBeNull();
  });

  it("winks on a click and on Enter or Space, and stops", () => {
    const { logo } = interactive();
    for (const act of [
      () => fireEvent.click(logo),
      () => fireEvent.keyDown(logo, { key: "Enter" }),
      () => fireEvent.keyDown(logo, { key: " " }),
    ]) {
      act();
      flush();
      expect(logo.getAttribute("data-click-reaction")).toBe("wink");
      finishTimers();
      expect(logo.hasAttribute("data-click-reaction")).toBe(false);
    }
  });

  it("has a party after five quick clicks, and it ends", () => {
    const { logo } = interactive();
    for (let click = 0; click < 4; click += 1) fireEvent.click(logo);
    flush();
    expect(logo.hasAttribute("data-easter-egg")).toBe(false);
    fireEvent.click(logo);
    flush();
    expect(logo.getAttribute("data-easter-egg")).toBe("party");
    finishTimers();
    expect(logo.hasAttribute("data-easter-egg")).toBe(false);
  });

  it("neither winks nor has a party nor follows the pointer under reduced motion", () => {
    reducedMotion = true;
    const { logo } = interactive();
    for (let click = 0; click < 5; click += 1) fireEvent.click(logo);
    fireEvent.pointerMove(logo, { clientX: 500, clientY: 500, pointerType: "mouse" });
    flush();
    expect(logo.hasAttribute("data-click-reaction")).toBe(false);
    expect(logo.hasAttribute("data-easter-egg")).toBe(false);
    expect(logo.style.getPropertyValue("--app-logo-eye-x")).toBe("");
  });

  const eye = (logo: HTMLElement) => [
    logo.style.getPropertyValue("--app-logo-eye-x"),
    logo.style.getPropertyValue("--app-logo-eye-y"),
  ];
  /** The area is 200 wide and high, with the logo's centre in its middle. */
  function followIn(point: { clientX: number; clientY: number }, pointerType = "mouse") {
    const area = document.createElement("div");
    document.body.append(area);
    vi.spyOn(area, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 200));
    const { logo } = mount({ pointerArea: area });
    vi.spyOn(logo, "getBoundingClientRect").mockReturnValue(new DOMRect(80, 80, 40, 40));
    fireEvent.pointerMove(area, { ...point, pointerType });
    return { area, logo };
  }

  it("moves the iris toward the pointer, by at most 4.2% across and 3.6% down", () => {
    expect(eye(followIn({ clientX: 200, clientY: 100 }).logo)).toEqual(["4.2%", "0%"]);
    expect(eye(followIn({ clientX: 100, clientY: 0 }).logo)).toEqual(["0%", "-3.6%"]);
    expect(eye(followIn({ clientX: 150, clientY: 100 }).logo)).toEqual(["2.1%", "0%"]);
  });

  it("keeps the iris inside the round socket toward a corner", () => {
    const [x, y] = eye(followIn({ clientX: 200, clientY: 200 }).logo).map(Number.parseFloat);
    expect(x).toBeCloseTo(4.2 * Math.SQRT1_2, 6);
    expect(y).toBeCloseTo(3.6 * Math.SQRT1_2, 6);
    // Percentages of the 240-unit tile: the reach in units stays within the socket.
    expect(Math.hypot(((x ?? 0) / 100) * 240, ((y ?? 0) / 100) * 240)).toBeLessThanOrEqual(APP_LOGO_IRIS_REACH);
    expect(APP_LOGO_IRIS_REACH).toBeCloseTo(APP_LOGO_EYE.sclera - APP_LOGO_EYE.iris, 6);
  });

  it("goes back to the rest pose, which the CSS holds, when the pointer leaves", () => {
    const { area, logo } = followIn({ clientX: 200, clientY: 100 });
    fireEvent.pointerLeave(area);
    expect(eye(logo)).toEqual(["", ""]);
  });

  it("does not follow a finger", () => {
    expect(eye(followIn({ clientX: 200, clientY: 100 }, "touch").logo)).toEqual(["", ""]);
  });
});

describe("the rest pose", () => {
  it("is the same in the stylesheet and in the constant that the share cards use", () => {
    const css = readFileSync(join(import.meta.dirname, "../../../packages/brand/src/logo.css"), "utf8");
    const units = (name: string) =>
      (Number(new RegExp(`${name}: (-?[\\d.]+)%`, "u").exec(css)?.[1]) / 100) * APP_LOGO_SIZE;
    expect(units("--app-logo-rest-x")).toBeCloseTo(APP_LOGO_IRIS_REST.dx, 3);
    expect(units("--app-logo-rest-y")).toBeCloseTo(APP_LOGO_IRIS_REST.dy, 3);
  });
});
