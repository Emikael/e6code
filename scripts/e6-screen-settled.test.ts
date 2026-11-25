import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { SCREEN_SETTLED } from "./e6-screen-settled";

interface FakeAnimation {
  playState: string;
  effect: { getComputedTiming: () => { iterations: number } } | null;
}

const animation = (playState: string, iterations: number): FakeAnimation => ({
  playState,
  effect: { getComputedTiming: () => ({ iterations }) },
});

const settled = (animations: FakeAnimation[]): boolean =>
  runInNewContext(SCREEN_SETTLED, { document: { getAnimations: () => animations } }) === true;

describe("the condition that says an onboarding screen has finished opening", () => {
  it("holds when nothing is animating", () => {
    expect(settled([])).toBe(true);
  });

  it("does not hold while a finite animation is running or about to run", () => {
    expect(settled([animation("running", 1)])).toBe(false);
    expect(settled([animation("pending", 1)])).toBe(false);
    expect(settled([animation("finished", 1), animation("running", 3)])).toBe(false);
  });

  it("holds once the finite animations are finished, cancelled or paused", () => {
    expect(settled([animation("finished", 1), animation("idle", 1), animation("paused", 1)])).toBe(true);
  });

  it("ignores an animation that never ends, such as an idle blink of the logo, which would keep the screen busy for ever", () => {
    expect(settled([animation("running", Number.POSITIVE_INFINITY)])).toBe(true);
    expect(settled([animation("running", Number.POSITIVE_INFINITY), animation("running", 1)])).toBe(false);
  });

  it("does not hold for an animation whose timing cannot be read", () => {
    expect(settled([{ playState: "running", effect: null }])).toBe(false);
  });
});
