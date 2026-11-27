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
  /** The most CSS animations that ran in any one look, one-time ones included. */
  running: Schema.Number,
  /** Whether the scan line was anywhere else in any look than in the first. */
  scanMoved: Schema.Boolean,
  /** The names of the loops that never end: the ones there in every look of the watch, and the ones seen in any. */
  loops: Schema.Array(Schema.String),
  loopsSeen: Schema.Array(Schema.String),
  /** For each loop seen, every play state that it was in, in any look. */
  loopStates: Schema.Array(Schema.Struct({ name: Schema.String, states: Schema.Array(Schema.String) })),
  /** Whether the scan line's track was there in every look. */
  track: Schema.Boolean,
  /** How many times the watch looked. */
  samples: Schema.Number,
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

/**
 * The loops that never end which each item carries on screen, off it and back, and whether it has a scan line. One-time
 * animations, such as a blink or a new face's entrance, are not loops. Still faces takes an avatar's loops away.
 */
export const OFFSCREEN_LOOPS: Readonly<Record<OffscreenItem["name"], { loops: readonly string[]; track: boolean }>> = {
  "logo loop": { loops: ["app-logo-look-around"], track: false },
  "logo blink": { loops: [], track: false },
  "working avatar": { loops: ["agent-avatar-breathe", "visor-scan"], track: true },
  "blinking avatar": { loops: [], track: false },
  "face-changing avatar": { loops: ["agent-avatar-breathe", "visor-scan"], track: true },
};
/** A watch of 10 s that looks every 100 ms looks about 100 times; far fewer could have missed what moved. */
const SAMPLES_AT_LEAST = 50;
const sameNames = (seen: readonly string[], expected: readonly string[]) =>
  seen.length === expected.length && expected.every((name, index) => seen[index] === name);

/** What shows that each item moves; a check that could not see motion would pass anything off screen. */
const MOVES: Readonly<Record<OffscreenItem["name"], (item: OffscreenItem) => boolean>> = {
  "logo loop": (item) => item.running > 0,
  "logo blink": (item) => item.blinks > 0,
  "working avatar": (item) => item.running > 0 && item.scanMoved,
  "blinking avatar": (item) => item.blinks > 0,
  "face-changing avatar": (item) => item.newFaces > 0,
};
const holdsStill = (item: OffscreenItem) =>
  item.running === 0 && item.blinks === 0 && item.newFaces === 0 && !item.scanMoved;

/**
 * The first loop that is not as one phase of the scroll asks: running on screen and back, paused off screen, in every
 * look. Each is judged on its own, so that a loop that runs cannot stand in for one that is held. A loop that is gone
 * instead of paused would show nothing, so the expected loops must be there off screen too.
 */
function wrongLoop(condition: MotionCondition, item: OffscreenItem): string | null {
  const wanted = condition === "off screen" ? "paused" : "running";
  const other = OFFSCREEN_LOOPS[item.name].loops.find((loop) => {
    const states = item.loopStates.find((each) => each.name === loop)?.states ?? [];
    return !sameNames(states, [wanted]);
  });
  return other === undefined ? null : `${item.name}'s ${other} was not ${wanted} in every look`;
}

function wrong(condition: MotionCondition, item: OffscreenItem): string | null {
  const say = (problem: string) => `${item.name} ${problem}`;
  if (item.samples < SAMPLES_AT_LEAST) return say("was looked at too few times");
  const expected = OFFSCREEN_LOOPS[item.name];
  if (item.track !== expected.track)
    return say(expected.track ? "lost its scan line's track" : "has a scan line's track");
  // Still faces takes an avatar's loops away on purpose, and is not asked of the logo, so no loop is asked to run or to
  // be paused there: that is asked across the three phases of the scroll.
  if (condition === "still faces") {
    if (item.name.startsWith("logo")) return null;
    if (item.loops.length > 0 || item.loopsSeen.length > 0) return say("has other loops");
    return holdsStill(item) ? null : say("moved");
  }
  if (!(sameNames(item.loops, expected.loops) && sameNames(item.loopsSeen, expected.loops)))
    return say("has other loops");
  const loop = wrongLoop(condition, item);
  if (loop !== null) return loop;
  if (condition === "off screen") return holdsStill(item) ? null : say("moved");
  return MOVES[item.name](item) ? null : say("did not move");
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
      const problem = item ? wrong(condition, item) : `${name} was not read`;
      if (problem) failures.push(`${condition}: ${problem}`);
    }
  }
  return { passed: failures.length === 0, failures };
}
