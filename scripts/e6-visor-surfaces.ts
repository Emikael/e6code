import { visorSeedForFace } from "@openbot/brand/visor-avatar";
import { Option, Schema } from "effect";
import type { StepVerdict } from "./e6-paid-surfaces";

/**
 * T11 (BRAND-2, 11g): what the live Visor steps check. They photograph the places where a person sees an agent's
 * avatar, on a profile that the run created, and read two things there: how each avatar fills its box, and whether it
 * moves while it must hold still. Only numbers leave the page. Painted-pixel colours, off-screen pausing and the places
 * that a run of this build cannot open are proved by the hidden-window checks instead (docs/e6/brand-assets.md).
 */

export const VISOR_REQUIRED_STEPS = [
  "visor-first-agent",
  "visor-sidebar",
  "visor-chat",
  "visor-mention",
  "visor-settings-avatar",
  "visor-motion",
  "visor-photo",
  "visor-light",
  "visor-screens",
] as const;
export type VisorStepId = (typeof VISOR_REQUIRED_STEPS)[number];

export const VISOR_SCREENSHOTS = [
  "visor-first-agent",
  "visor-sidebar",
  "visor-chat",
  "visor-mention-draft",
  "visor-mention-sent",
  "visor-settings-avatar",
  "visor-picker",
  "visor-photo",
  "visor-light",
] as const;
export type VisorScreenshot = (typeof VISOR_SCREENSHOTS)[number];

/** A run is not evidence while one screenshot is missing, whatever its other steps say. */
export function screenshotVerdict(taken: readonly string[]): StepVerdict {
  const missing = VISOR_SCREENSHOTS.filter((name) => !taken.includes(name));
  return missing.length === 0
    ? { ok: true, detail: `All ${VISOR_SCREENSHOTS.length} Visor screenshots were taken.` }
    : { ok: false, detail: `Screenshots not taken: ${missing.join(", ")}.` };
}

/** The second agent's face: the antenna is what rises furthest past an avatar's box. */
export const VISOR_PROBE_FACE = {
  shape: "circle",
  accessory: "antenna",
  expression: "attentif",
} as const satisfies Parameters<typeof visorSeedForFace>[1];
export const VISOR_PROBE_SEED = visorSeedForFace("e6-visor-probe", VISOR_PROBE_FACE);

/** A drawn avatar, the still picture of a composer mention, and an agent's photo. */
export type VisorTargetKind = "live" | "still" | "photo";
export interface VisorTarget {
  readonly selector: string;
  readonly kind: VisorTargetKind;
}
export const VISOR_SELECTORS = {
  live: { selector: ".agent-avatar-visor", kind: "live" },
  sentMention: { selector: ".message-agent-tag .agent-avatar-visor", kind: "live" },
  still: { selector: ".composer-mention-avatar", kind: "still" },
  photo: { selector: ".agent-avatar-custom", kind: "photo" },
} as const satisfies Record<string, VisorTarget>;

/**
 * The expression that measures every shown target inside one root. For each it reports the box's width, the picture's
 * size as a share of the box, its centre's distance from the box's centre, how far an ancestor cuts what is drawn (the
 * head and what it wears, or the photo), and the head's width. Nothing else leaves the page: no text, no name.
 */
export function framingProbeSource(spec: { root: string; target: VisorTarget }): string {
  return `(() => {
    const spec = ${JSON.stringify(spec)};
    const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
    const clips = (style) => [style.overflow, style.overflowX, style.overflowY].some((value) => value && value !== "visible")
      || String(style.contain || "").includes("paint") || Boolean(style.clipPath && style.clipPath !== "none");
    const union = (rects) => ({ left: Math.min(...rects.map((r) => r.left)), top: Math.min(...rects.map((r) => r.top)),
      right: Math.max(...rects.map((r) => r.right)), bottom: Math.max(...rects.map((r) => r.bottom)) });
    const root = document.querySelector(spec.root);
    const avatars = [];
    for (const box of root ? root.querySelectorAll(spec.target.selector) : []) {
      const b = box.getBoundingClientRect();
      if (b.width === 0 || b.right < 0 || b.bottom < 0 || b.left > innerWidth || b.top > innerHeight) continue;
      let hidden = false;
      for (let up = box; up && up !== document.documentElement; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (style.visibility === "hidden" || (style.opacity !== "" && Number(style.opacity) === 0)) hidden = true;
      }
      const picture = box.querySelector(spec.target.kind === "photo" ? "img" : "svg");
      if (hidden || !picture) continue;
      const p = picture.getBoundingClientRect();
      let drawn = { left: p.left, top: p.top, right: p.right, bottom: p.bottom };
      let head = p.width;
      if (spec.target.kind !== "photo") {
        const shown = Array.from(picture.querySelectorAll(".visor-head")).find(
          (candidate) => Array.from(candidate.children).some((child) => child.getBoundingClientRect().width > 0));
        if (!shown) continue;
        const siblings = Array.from(shown.parentElement.children);
        const outline = Array.from(shown.children, (child) => child.getBoundingClientRect()).filter((r) => r.width > 0);
        const worn = siblings.slice(0, siblings.indexOf(shown)).filter((e) => e.localName !== "defs")
          .map((e) => (e.localName === "g" ? Array.from(e.children) : [e]))
          .flat().map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
        drawn = union([...outline, ...worn]);
        const width = union(outline);
        head = width.right - width.left;
      }
      let cut = 0;
      for (let up = box; up && up !== document.documentElement; up = up.parentElement) {
        if (!clips(getComputedStyle(up))) continue;
        const r = up.getBoundingClientRect();
        // A box that is itself outside is scrolled or folded away, not cut by the picture's size.
        if (b.left < r.left - 0.5 || b.top < r.top - 0.5 || b.right > r.right + 0.5 || b.bottom > r.bottom + 0.5) continue;
        cut = Math.max(cut, r.left - drawn.left, r.top - drawn.top, drawn.right - r.right, drawn.bottom - r.bottom);
      }
      avatars.push({ box: round(b.width, 1), scaleX: round(p.width / b.width, 2), scaleY: round(p.height / b.height, 2),
        shiftX: round(p.left + p.width / 2 - b.left - b.width / 2, 1),
        shiftY: round(p.top + p.height / 2 - b.top - b.height / 2, 1), cut: round(cut, 1), head: round(head, 1) });
    }
    return { avatars };
  })()`;
}

const FramingSchema = Schema.Struct({
  avatars: Schema.Array(
    Schema.Struct({
      box: Schema.Number,
      scaleX: Schema.Number,
      scaleY: Schema.Number,
      shiftX: Schema.Number,
      shiftY: Schema.Number,
      cut: Schema.Number,
      head: Schema.Number,
    }),
  ),
});
export type FramingRead = typeof FramingSchema.Type;
const decodeFraming = Schema.decodeUnknownOption(FramingSchema);
export function decodeFramingRead(value: unknown): FramingRead | null {
  return Option.getOrNull(decodeFraming(value));
}

/** The picture's size and place may be a rounding apart; a cut of a quarter pixel or less is an edge. */
const SCALE_SLACK = 0.02;
const SHIFT_SLACK = 0.5;
const CUT_SLACK = 0.25;

export function framingVerdict(
  place: string,
  read: FramingRead | null,
  expected: { scale: number; atLeast: number },
): StepVerdict {
  if (read === null) return { ok: false, detail: `${place}: could not be read.` };
  const { avatars } = read;
  if (avatars.length < expected.atLeast)
    return { ok: false, detail: `${place}: ${avatars.length} shown, at least ${expected.atLeast} expected.` };
  const sized = avatars.filter(
    (a) => Math.abs(a.scaleX - expected.scale) > SCALE_SLACK || Math.abs(a.scaleY - expected.scale) > SCALE_SLACK,
  );
  const moved = avatars.filter((a) => Math.abs(a.shiftX) > SHIFT_SLACK || Math.abs(a.shiftY) > SHIFT_SLACK);
  const cut = avatars.filter((a) => a.cut > CUT_SLACK);
  const boxes = [...new Set(avatars.map((a) => a.box))].sort((a, b) => a - b);
  const summary = `${place}: ${avatars.length} shown, boxes ${boxes.join("/")} px`;
  if (sized.length + moved.length + cut.length === 0)
    return { ok: true, detail: `${summary}, all at ${Math.round(expected.scale * 100)}%, centred and uncut.` };
  return {
    ok: false,
    detail: `${summary}; wrong size ${sized.length}, off centre ${moved.length}, cut ${cut.length}.`,
  };
}

/**
 * A point of the window where the pointer hovers nothing that moves an avatar: not an avatar, and not a control that
 * holds one, since an avatar also moves while its row or button is hovered (AgentAvatar.tsx, `HOVER_GROUP`). `null`
 * when no point of a coarse grid is such a place.
 */
export function neutralPointSource(): string {
  return `(() => {
    const group = "[data-avatar-hover], button, a, [role='button'], [role='link'], [role='menuitem']";
    for (let column = 1; column < 10; column += 1)
      for (let row = 1; row < 10; row += 1) {
        const point = { x: Math.round((innerWidth * column) / 10), y: Math.round((innerHeight * row) / 10) };
        const under = document.elementFromPoint(point.x, point.y);
        if (!under || under.closest(".agent-avatar-visor")) continue;
        if (under.closest(group)?.querySelector(".agent-avatar-visor")) continue;
        return point;
      }
    return null;
  })()`;
}

const PointSchema = Schema.Struct({ x: Schema.Number, y: Schema.Number });
const decodePoint = Schema.decodeUnknownOption(PointSchema);
export function decodeNeutralPoint(value: unknown): typeof PointSchema.Type | null {
  return Option.getOrNull(decodePoint(value));
}

/** How long each motion read watches: longer than two blink periods of 4.8 s. */
export const MOTION_WATCH_MS = 11_000;

/** Starts counting the blinks of the avatars inside one root. */
export function motionStartSource(root: string): string {
  return `(() => {
    window.__e6Motion?.observer.disconnect();
    const count = { blinks: 0 };
    count.observer = new MutationObserver((changes) => {
      for (const change of changes)
        if (change.target.classList.contains("agent-avatar-visor") && change.target.hasAttribute("data-blink")) count.blinks += 1;
    });
    const root = document.querySelector(${JSON.stringify(root)});
    if (root) count.observer.observe(root, { subtree: true, attributes: true, attributeFilter: ["data-blink"] });
    window.__e6Motion = count;
    return true;
  })()`;
}

/** How many avatars are there, how many of their loops run now, and how many blinks were counted since the start. */
export function motionReadSource(root: string): string {
  return `(() => {
    const root = document.querySelector(${JSON.stringify(root)});
    const avatars = Array.from(root ? root.querySelectorAll(".agent-avatar-visor") : []);
    const running = avatars.flatMap((avatar) => avatar.getAnimations({ subtree: true }))
      .filter((animation) => animation.animationName && animation.playState === "running").length;
    return { avatars: avatars.length, running, blinks: window.__e6Motion ? window.__e6Motion.blinks : -1 };
  })()`;
}

const MotionSchema = Schema.Struct({ avatars: Schema.Number, running: Schema.Number, blinks: Schema.Number });
export type MotionRead = typeof MotionSchema.Type;
const decodeMotion = Schema.decodeUnknownOption(MotionSchema);
export function decodeMotionRead(value: unknown): MotionRead | null {
  return Option.getOrNull(decodeMotion(value));
}

export interface MotionReads {
  /** The window focused: at least one avatar blinks, which shows that the reads can see motion at all. */
  focused: MotionRead | null;
  /** The window in the background. */
  background: MotionRead | null;
  /** The reader asks for less motion. */
  reduced: MotionRead | null;
}

export function motionVerdict(reads: MotionReads): StepVerdict {
  const failures: string[] = [];
  const named = Object.entries(reads).map(([condition, read]) => {
    if (read === null || read.avatars === 0 || read.blinks < 0) failures.push(`${condition}: nothing could be read`);
    else if (condition === "focused" && read.blinks === 0) failures.push("focused: no avatar blinked");
    else if (condition !== "focused" && read.running + read.blinks > 0) failures.push(`${condition}: motion went on`);
    return read === null
      ? `${condition} unread`
      : `${condition} ${read.avatars} avatars, ${read.running} loops running, ${read.blinks} blinks`;
  });
  return {
    ok: failures.length === 0,
    detail: `${named.join("; ")}.${failures.length > 0 ? ` Failed: ${failures.join("; ")}.` : ""}`,
  };
}
