import { Schema } from "effect";

/**
 * T11 (11g): what the off-screen motion check reads and what it accepts. A run of the app cannot show off-screen
 * pausing, since a new profile has no list long enough to scroll, so scripts/e6-offscreen-motion-e2e.ts draws the real
 * logo and avatars in a list that scrolls, in a hidden window.
 */

export const OFFSCREEN_CONDITIONS = ["on screen", "off screen", "back on screen", "still faces"] as const;
export type MotionCondition = (typeof OFFSCREEN_CONDITIONS)[number];

/** The logo with a loop, the logo that blinks, and three avatars: at work, blinking, and changing faces at work. */
export const OFFSCREEN_ITEMS = [
  "logo loop",
  "logo blink",
  "working avatar",
  "blinking avatar",
  "face-changing avatar",
] as const;

const Item = Schema.Struct({
  name: Schema.Literals(OFFSCREEN_ITEMS),
  /** CSS animations that run now, and ones that are held. */
  running: Schema.Number,
  paused: Schema.Number,
  /** Whether the scan line was somewhere else at the end of the watch than at its start. */
  scanMoved: Schema.Boolean,
  /** What the watch counted. */
  blinks: Schema.Number,
  newFaces: Schema.Number,
});
export type OffscreenItem = typeof Item.Type;

export const OffscreenReading = Schema.Struct({
  condition: Schema.Literals(OFFSCREEN_CONDITIONS),
  items: Schema.Array(Item),
});
export type OffscreenReading = typeof OffscreenReading.Type;

/** What shows that each item moves; a check that could not see motion would pass anything off screen. */
const MOVES: Readonly<Record<OffscreenItem["name"], (item: OffscreenItem) => boolean>> = {
  "logo loop": (item) => item.running > 0,
  "logo blink": (item) => item.blinks > 0,
  "working avatar": (item) => item.running > 0 && item.scanMoved,
  "blinking avatar": (item) => item.blinks > 0,
  "face-changing avatar": (item) => item.newFaces > 0,
};
/** Off screen these loops must still be there, held: with none, nothing would show that they were paused. */
const HELD_LOOPS: ReadonlySet<OffscreenItem["name"]> = new Set(["logo loop", "working avatar"]);

const holdsStill = (item: OffscreenItem) =>
  item.running === 0 && item.blinks === 0 && item.newFaces === 0 && !item.scanMoved;

function wrong(condition: MotionCondition, item: OffscreenItem): string | null {
  if (condition === "on screen" || condition === "back on screen")
    return MOVES[item.name](item) ? null : "did not move";
  // Only an avatar is asked for a still face; the logo has no such setting.
  if (condition === "still faces" && item.name.startsWith("logo")) return null;
  if (!holdsStill(item)) return "moved";
  return condition === "off screen" && HELD_LOOPS.has(item.name) && item.paused === 0 ? "has no held loop" : null;
}

export function offscreenMotionVerdict(readings: readonly OffscreenReading[]): {
  passed: boolean;
  failures: string[];
} {
  const failures: string[] = [];
  for (const condition of OFFSCREEN_CONDITIONS) {
    const [reading, ...more] = readings.filter((each) => each.condition === condition);
    if (!reading || more.length > 0) {
      failures.push(`${condition}: read ${reading ? more.length + 1 : 0} times, once expected`);
      continue;
    }
    for (const name of OFFSCREEN_ITEMS) {
      const item = reading.items.find((each) => each.name === name);
      const problem = item ? wrong(condition, item) : "was not read";
      if (problem) failures.push(`${condition}: ${name} ${problem}`);
    }
  }
  return { passed: failures.length === 0, failures };
}
