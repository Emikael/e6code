import { describe, expect, it } from "vitest";
import {
  type MotionCondition,
  OFFSCREEN_CONDITIONS,
  OFFSCREEN_ITEMS,
  type OffscreenItem,
  offscreenMotionVerdict,
} from "./e6-offscreen-motion";

/**
 * T11 (11g): what the off-screen motion check accepts. The logo and the avatars move on screen, hold still once they are
 * scrolled out of view, and move again when they are back; an avatar also holds still where a surface asks for still
 * faces.
 */

type Read = Omit<OffscreenItem, "name">;
const nothing: Read = { running: 0, paused: 0, scanMoved: false, blinks: 0, newFaces: 0 };

/** What a correct app shows for one item under one condition. */
function correct(condition: MotionCondition, name: OffscreenItem["name"]): OffscreenItem {
  const moving: Record<OffscreenItem["name"], Partial<Read>> = {
    "logo loop": { running: 3 },
    "logo blink": { blinks: 2 },
    "working avatar": { running: 2, scanMoved: true, blinks: 2 },
    "blinking avatar": { blinks: 2 },
    "face-changing avatar": { running: 2, scanMoved: true, newFaces: 9 },
  };
  const held: Record<OffscreenItem["name"], Partial<Read>> = {
    "logo loop": { paused: 3 },
    "logo blink": {},
    "working avatar": { paused: 2 },
    "blinking avatar": {},
    "face-changing avatar": { paused: 2 },
  };
  const shown = condition === "on screen" || condition === "back on screen" ? moving[name] : held[name];
  return { name, ...nothing, ...(condition === "still faces" ? {} : shown) };
}

const readings = (change?: { condition: MotionCondition; name: OffscreenItem["name"]; read: Partial<Read> }) =>
  OFFSCREEN_CONDITIONS.map((condition) => ({
    condition,
    items: OFFSCREEN_ITEMS.map((name) =>
      change?.condition === condition && change.name === name
        ? { ...correct(condition, name), ...change.read }
        : correct(condition, name),
    ),
  }));

describe("the off-screen motion verdict", () => {
  it("names the four conditions and the five things it watches", () => {
    expect(OFFSCREEN_CONDITIONS).toEqual(["on screen", "off screen", "back on screen", "still faces"]);
    expect(OFFSCREEN_ITEMS).toEqual([
      "logo loop",
      "logo blink",
      "working avatar",
      "blinking avatar",
      "face-changing avatar",
    ]);
  });

  it("passes a correct app", () => {
    expect(offscreenMotionVerdict(readings())).toEqual({ passed: true, failures: [] });
  });

  it("fails when something that should move on screen or back on screen does not", () => {
    for (const condition of ["on screen", "back on screen"] as const)
      for (const [name, read] of [
        ["logo loop", { running: 0 }],
        ["logo blink", { blinks: 0 }],
        ["working avatar", { running: 0 }],
        ["working avatar", { scanMoved: false }],
        ["blinking avatar", { blinks: 0 }],
        ["face-changing avatar", { newFaces: 0 }],
      ] as const) {
        const verdict = offscreenMotionVerdict(readings({ condition, name, read }));
        expect(verdict.passed, `${condition} ${name} ${JSON.stringify(read)}`).toBe(false);
        expect(verdict.failures.join(" ")).toContain(`${condition}: ${name}`);
      }
  });

  it("fails any motion off screen", () => {
    for (const name of OFFSCREEN_ITEMS)
      for (const read of [{ running: 1 }, { blinks: 1 }, { newFaces: 1 }, { scanMoved: true }]) {
        const verdict = offscreenMotionVerdict(readings({ condition: "off screen", name, read }));
        expect(verdict.passed, `${name} ${JSON.stringify(read)}`).toBe(false);
      }
  });

  it("fails a loop that is gone off screen instead of held, since then nothing shows that it was paused", () => {
    for (const name of ["logo loop", "working avatar"] as const)
      expect(offscreenMotionVerdict(readings({ condition: "off screen", name, read: { paused: 0 } })).passed).toBe(
        false,
      );
  });

  it("fails an avatar that moves where still faces are asked for; the logo is not asked", () => {
    for (const name of ["working avatar", "blinking avatar", "face-changing avatar"] as const)
      for (const read of [{ running: 1 }, { blinks: 1 }, { newFaces: 1 }, { scanMoved: true }]) {
        const verdict = offscreenMotionVerdict(readings({ condition: "still faces", name, read }));
        expect(verdict.passed, `${name} ${JSON.stringify(read)}`).toBe(false);
      }
    expect(
      offscreenMotionVerdict(readings({ condition: "still faces", name: "logo loop", read: { running: 3 } })).passed,
    ).toBe(true);
  });

  it("fails a condition or an item that was not read, or was read twice", () => {
    const all = readings();
    expect(offscreenMotionVerdict([]).passed).toBe(false);
    expect(offscreenMotionVerdict(all.slice(1)).passed).toBe(false);
    expect(offscreenMotionVerdict([...all, ...all.slice(0, 1)]).passed).toBe(false);
    const [first, ...rest] = all;
    if (!first) throw new Error("No readings.");
    expect(offscreenMotionVerdict([{ ...first, items: first.items.slice(1) }, ...rest]).passed).toBe(false);
  });
});
