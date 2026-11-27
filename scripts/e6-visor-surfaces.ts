import { visorSeedForFace } from "@openbot/brand/visor-avatar";
import { Option, Schema } from "effect";
import type { StepVerdict } from "./e6-paid-surfaces";

/**
 * T11 (BRAND-2, 11g): what the live Visor steps check. They photograph the places where a person sees an agent's
 * avatar, on a profile that the run created, and read two things there: how each avatar fills its box, and whether it
 * moves while it must hold still. Only numbers leave the page, and the tag and class names of an element that masks an
 * avatar. Painted-pixel colours, off-screen pausing and the places that a run of this build cannot open are proved by
 * the hidden-window checks instead (docs/e6/brand-assets.md).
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

/** The report keeps 400 characters of a step's detail, and what a click ran into is at the end of its error. */
export function headAndTail(text: string): string {
  return text.length <= 360 ? text : `${text.slice(0, 120)} … ${text.slice(-237)}`;
}

/** A run is not evidence while one screenshot is missing, whatever its other steps say. */
export function screenshotVerdict(taken: readonly string[]): StepVerdict {
  const missing = VISOR_SCREENSHOTS.filter((name) => !taken.includes(name));
  return missing.length === 0
    ? {
        ok: true,
        detail: `All ${VISOR_SCREENSHOTS.length} Visor screenshots were taken; what they show is not judged.`,
      }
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
 * Page code that the framing and motion checks share. `shownPart` is the part of a box that a person can see, or `null`:
 * for a box with no size, hidden, wholly outside the window or an ancestor that clips, or with something else on top of
 * what is left of it, such as a pop-up. An ancestor clips at the inside of its border.
 */
const SHOWN_PART = `
    const clips = (style) => [style.overflow, style.overflowX, style.overflowY].some((value) => value && value !== "visible")
      || String(style.contain || "").includes("paint") || Boolean(style.clipPath && style.clipPath !== "none");
    const inner = (element, style) => {
      const r = element.getBoundingClientRect();
      // A side with no border style has no border, whatever width is reported for it.
      const edge = (side) => {
        const drawn = style["border" + side + "Style"];
        return drawn && drawn !== "none" ? Number.parseFloat(style["border" + side + "Width"]) || 0 : 0;
      };
      return { left: r.left + edge("Left"), top: r.top + edge("Top"),
        right: r.right - edge("Right"), bottom: r.bottom - edge("Bottom") };
    };
    const windowEdges = () => ({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    // The part of a box that is on screen: none for one with no size, hidden, or wholly outside the window or an
    // ancestor that clips. With \`of\`, the part of that rectangle, such as what the box draws past its own edges, that
    // the same hiding and clipping leave.
    const onScreenPart = (box, of) => {
      const b = box.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) return null;
      const from = of ?? b;
      let part = { left: from.left, top: from.top, right: from.right, bottom: from.bottom };
      const keep = (r) => {
        part = { left: Math.max(part.left, r.left), top: Math.max(part.top, r.top),
          right: Math.min(part.right, r.right), bottom: Math.min(part.bottom, r.bottom) };
      };
      keep(windowEdges());
      for (let up = box; up && up !== document.documentElement; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (style.display === "none" || style.visibility === "hidden") return null;
        if (style.opacity !== "" && Number(style.opacity) === 0) return null;
        if (up !== box && clips(style)) keep(inner(up, style));
      }
      return part.right - part.left < 0.5 || part.bottom - part.top < 0.5 ? null : part;
    };
    // Whether something else, such as a pop-up, lies over the middle of that part.
    const isCovered = (box, part) => {
      const top = document.elementFromPoint((part.left + part.right) / 2, (part.top + part.bottom) / 2);
      if (!top) return true;
      // A box that lets the pointer through is never found itself: finding what holds it means nothing is on top.
      return !(box.contains(top) || (getComputedStyle(box).pointerEvents === "none" && top.contains(box)));
    };
    const shownPart = (box) => {
      const part = onScreenPart(box);
      return part && !isCovered(box, part) ? part : null;
    };`;

/**
 * The expression that measures every target inside one root that a person can see. A box that is on screen and shows
 * neither a photo nor a Visor head is counted as blank. Where a list that scrolls cuts what
 * a target draws (the head and what it wears, or the photo), the list is scrolled to show it, the target is judged
 * there, and the list is put back, all before the page gets to run again. Where every list stands is written down
 * before the first scroll, so that an error on the way still puts all of them back; the probe counts an error, and a
 * list that is not back, and then judges no more. For each target it reports the box's width and height,
 * the picture's size as a share of the box, its centre's distance from the box's centre, how far an ancestor cuts what
 * is drawn, and the head's width. Of an element that masks an avatar, its tag and class names leave the page too.
 * Nothing else does: no text, and no name of a person or an agent.
 */
export function framingProbeSource(spec: {
  root: string;
  /** Only roots that hold these words, all of them: every such root is looked in, not only the first. */
  containing?: string | undefined;
  target: VisorTarget;
}): string {
  return `(() => {
    const spec = ${JSON.stringify(spec)};
    const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
    ${SHOWN_PART}
    const scrolls = (value) => value === "auto" || value === "scroll";
    const union = (rects) => ({ left: Math.min(...rects.map((r) => r.left)), top: Math.min(...rects.map((r) => r.top)),
      right: Math.max(...rects.map((r) => r.right)), bottom: Math.max(...rects.map((r) => r.bottom)) });
    // Whether an element in a box is painted: it has a size, and nothing from it up to the box hides it.
    const painted = (element, box) => {
      const r = element.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(element).visibility === "hidden") return false;
      for (let up = element; up && up !== box; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (style.display === "none" || (style.opacity !== "" && Number(style.opacity) === 0)) return false;
      }
      return true;
    };
    // Whether a computed paint leaves a mark: a colour or a paint server, and a colour that is not wholly see-through.
    // Anything else, \`none\` and a value that is not known here included, leaves none.
    const marks = (paint, opacity) => /^(?:rgba?|color|lab|lch|oklab|oklch|url)\\(/.test(paint)
      && !/^(?:rgba\\((?:[^,]*,){3}|(?!url).*\\/)\\s*0(?:\\.0+)?%?\\s*\\)$/.test(paint)
      && !(opacity !== "" && Number(opacity) <= 0);
    // Whether a shape can put anything down, with its fill or with a stroke. The app gives each head's shape a stroke
    // that is transparent until a place colours it, so a stroke's colour is judged, not only that it has one.
    const inked = (shape) => {
      const style = getComputedStyle(shape);
      return marks(style.fill, style.fillOpacity)
        || (marks(style.stroke, style.strokeOpacity) && Number.parseFloat(style.strokeWidth) > 0);
    };
    // What a box can show a person: a photo that has loaded, or a Visor head with a shape that is drawn.
    const photoIn = (box) => Array.from(box.querySelectorAll("img"))
      .find((image) => image.complete && image.naturalWidth > 0 && painted(image, box)) ?? null;
    const headIn = (box) => Array.from(box.querySelectorAll(".visor-head"))
      .find((head) => Array.from(head.querySelectorAll("path, rect, circle, ellipse, polygon, polyline, line"))
        .some((shape) => painted(shape, box) && inked(shape))) ?? null;
    // What the target draws where it stands now: its picture, and the part of it that a clip would cut.
    const drawingOf = (box) => {
      if (spec.target.kind === "photo") {
        const photo = photoIn(box);
        if (!photo) return null;
        const p = photo.getBoundingClientRect();
        return { p, drawn: { left: p.left, top: p.top, right: p.right, bottom: p.bottom }, head: p.width };
      }
      const shown = headIn(box);
      if (!shown) return null;
      const p = shown.closest("svg").getBoundingClientRect();
      const siblings = Array.from(shown.parentElement.children);
      const outline = Array.from(shown.children, (child) => child.getBoundingClientRect()).filter((r) => r.width > 0);
      const worn = siblings.slice(0, siblings.indexOf(shown)).filter((e) => e.localName !== "defs")
        .map((e) => (e.localName === "g" ? Array.from(e.children) : [e]))
        .flat().map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      const width = union(outline);
      return { p, drawn: union([...outline, ...worn]), head: width.right - width.left };
    };
    // How far everything above the box is scrolled now.
    const offsetsAbove = (box) => {
      const stood = [];
      for (let list = box.parentElement; list; list = list.parentElement)
        stood.push({ list, left: list.scrollLeft, top: list.scrollTop });
      return stood;
    };
    const isMoved = (was) => was.list.scrollLeft !== was.left || was.list.scrollTop !== was.top;
    // Scrolls each list that cuts the drawing until the drawing is at its middle, or as far as the list goes. A box
    // that only hides what runs over it is never scrolled: what it cuts stays cut.
    const intoView = (box, drawn) => {
      let { left, top, right, bottom } = drawn;
      for (let list = box.parentElement; list && list !== document.documentElement; list = list.parentElement) {
        const style = getComputedStyle(list);
        const r = inner(list, style);
        const across = scrolls(style.overflowX) && (left < r.left - 0.25 || right > r.right + 0.25);
        const down = scrolls(style.overflowY) && (top < r.top - 0.25 || bottom > r.bottom + 0.25);
        if (!across && !down) continue;
        const from = { left: list.scrollLeft, top: list.scrollTop };
        // At once, whatever the list's own scrolling is: a smooth one would still be on its way when measured.
        list.scrollTo({
          left: across ? from.left + (left + right - r.left - r.right) / 2 : from.left,
          top: down ? from.top + (top + bottom - r.top - r.bottom) / 2 : from.top,
          behavior: "instant",
        });
        const x = list.scrollLeft - from.left;
        const y = list.scrollTop - from.top;
        // What the list holds has moved the other way.
        left -= x;
        right -= x;
        top -= y;
        bottom -= y;
      }
    };
    // Puts each moved list back on its own, so that one that fails does not leave another moved. Returns how many do
    // not stand where they stood, whatever the reason.
    const putBack = (stood) => {
      for (const was of stood) {
        try {
          if (isMoved(was)) was.list.scrollTo({ left: was.left, top: was.top, behavior: "instant" });
        } catch {
          // The count below says that it stayed moved.
        }
      }
      return stood.filter(isMoved).length;
    };
    // The one mask that is measured: the app's own scroll fade (the scroll-fade classes of auth.css) on the settings
    // panel's scroller. A vertical gradient that is clear at each edge that its classes name and opaque ${FADE_PX} px in
    // from it. A colour's own value does not matter, since a mask takes only how see-through it is.
    const FADES = {
      "linear-gradient(C 0px, O ${FADE_PX}px, O 100%)": { top: true, bottom: false },
      "linear-gradient(O 0px, O calc(100% - ${FADE_PX}px), C 100%)": { top: false, bottom: true },
      "linear-gradient(C 0px, O ${FADE_PX}px, O calc(100% - ${FADE_PX}px), C 100%)": { top: true, bottom: true },
    };
    // How the app lays a fade: once, over the element's whole border box, by how see-through it is.
    const LAID = { maskSize: "auto", maskPosition: "0% 0%", maskRepeat: "repeat", maskMode: "match-source",
      maskOrigin: "border-box", maskClip: "border-box", maskComposite: "add", webkitMaskBoxImageSource: "none" };
    // Which edges an element's mask fades, or \`null\` for any other element, and for a mask that is anything else, or
    // that its classes do not name, or laid in another way, or on an element that is not drawn at the size it takes,
    // where ${FADE_PX} px would not be ${FADE_PX} px of the window.
    const fadeOf = (element, style) => {
      if (!element.classList.contains("settings-panel-content")) return null;
      const [first, ...more] = [style.maskImage, style.webkitMaskImage].filter((value) => value && value !== "none");
      if (first === undefined || more.some((value) => value !== first)) return null;
      const shape = first.replaceAll("rgba(0, 0, 0, 0)", "C")
        .replace(/rgb\\(\\d+, \\d+, \\d+\\)|(?:color|lab|lch|oklab|oklch)\\([^()\\/]*\\)/g, "O");
      if (!Object.hasOwn(FADES, shape)) return null;
      const named = (edge) => element.classList.contains("scroll-fade-" + edge) === FADES[shape][edge];
      if (!named("top") || !named("bottom")) return null;
      if (Object.entries(LAID).some(([property, value]) => style[property] && style[property] !== value)) return null;
      const r = element.getBoundingClientRect();
      const asLaidOut = Math.abs(r.width - element.offsetWidth) <= 1 && Math.abs(r.height - element.offsetHeight) <= 1;
      return asLaidOut ? FADES[shape] : null;
    };
    // The masks and clip-paths on a box and above it: the settings panel's scroll fade, which is measured, and every
    // other one, whose mask or clip-path can take away what no rectangle shows.
    const shapesAbove = (box) => {
      const fades = [];
      const unmeasured = [];
      for (let up = box; up; up = up.parentElement) {
        const style = getComputedStyle(up);
        const clipped = Boolean(style.clipPath && style.clipPath !== "none");
        if (!clipped && ![style.maskImage, style.webkitMaskImage].some((value) => value && value !== "none")) continue;
        const edges = clipped ? null : fadeOf(up, style);
        if (edges) fades.push({ element: up, ...edges });
        else unmeasured.push(up);
      }
      return { fades, unmeasured };
    };
    // Whether a fade takes away any of a rectangle: with a faded edge, or outside its element's box, where a mask lets
    // nothing through. A list that the probe has scrolled has not had its classes set for where it stands now, so both
    // its edges are then taken as faded.
    const reaches = (rect, fade, moved) => {
      const r = fade.element.getBoundingClientRect();
      const top = r.top + (fade.top || moved ? ${FADE_PX} : 0);
      const bottom = r.bottom - (fade.bottom || moved ? ${FADE_PX} : 0);
      return Math.max(r.left - rect.left, rect.right - r.right, top - rect.top, rect.bottom - bottom) > ${CUT_SLACK};
    };
    // Names an element that masks an avatar, so that a failure can be traced: its tag and two of its class names, of
    // three elements at most.
    const maskedBy = [];
    const nameMask = (element) => {
      const classes = Array.from(element.classList).filter((c) => /^[a-z][a-z0-9_-]{0,40}$/i.test(c)).slice(0, 2);
      const label = [element.localName, ...classes].join(".");
      if (maskedBy.length < 3 && !maskedBy.includes(label)) maskedBy.push(label);
    };
    const roots = spec.containing === undefined
      ? [document.querySelector(spec.root)].filter(Boolean)
      : Array.from(document.querySelectorAll(spec.root)).filter((e) => e.textContent.includes(spec.containing));
    const avatars = [];
    let masked = 0;
    let faded = 0;
    let underFade = 0;
    let scrolled = 0;
    let covered = 0;
    let blank = 0;
    let errors = 0;
    let unrestored = 0;
    // One that shows no part where the list stands is not in the picture, and is not counted.
    for (const box of roots.flatMap((root) => Array.from(root.querySelectorAll(spec.target.selector)))) {
      const part = onScreenPart(box);
      if (!part) continue;
      const shapes = shapesAbove(box);
      if (shapes.unmeasured.length > 0) {
        masked += 1;
        shapes.unmeasured.forEach(nameMask);
      }
      if (isCovered(box, part)) {
        covered += 1;
        continue;
      }
      const asPictured = drawingOf(box);
      if (!asPictured) {
        // A box that shows neither is a broken avatar. One that shows the other of the two is not what this step judges.
        if (!photoIn(box) && !headIn(box)) blank += 1;
        continue;
      }
      // The fades that take any of what shows of the avatar where it stands, which is what the picture holds: the
      // part of its box on screen, and the part of what it draws past that box. Judged before any list is scrolled.
      const showing = [part, onScreenPart(box, asPictured.drawn)].filter(Boolean);
      const inBand = shapes.fades.filter((fade) => showing.some((rect) => reaches(rect, fade, false)));
      const stood = offsetsAbove(box);
      try {
        intoView(box, asPictured.drawn);
        const movedLists = stood.filter(isMoved).map((was) => was.list);
        const brought = movedLists.length > 0;
        const there = brought ? onScreenPart(box) : null;
        if (there && isCovered(box, there)) covered += 1;
        else {
          // One that still cannot be seen whole is measured as it is, and is cut.
          const { p, drawn, head } = brought ? drawingOf(box) : asPictured;
          const b = box.getBoundingClientRect();
          // Against the window and every ancestor that clips, also one whose edge the avatar's own box crosses.
          let cut = 0;
          const against = (r) => {
            cut = Math.max(cut, r.left - drawn.left, r.top - drawn.top, drawn.right - r.right, drawn.bottom - r.bottom);
          };
          against(windowEdges());
          for (let up = box; up && up !== document.documentElement; up = up.parentElement) {
            const style = getComputedStyle(up);
            if (clips(style)) against(inner(up, style));
          }
          avatars.push({ box: round(b.width, 1), height: round(b.height, 1), scaleX: round(p.width / b.width, 2),
            scaleY: round(p.height / b.height, 2), shiftX: round(p.left + p.width / 2 - b.left - b.width / 2, 1),
            shiftY: round(p.top + p.height / 2 - b.top - b.height / 2, 1), cut: round(cut, 1), head: round(head, 1) });
          if (brought) scrolled += 1;
          // And, where it is judged after scrolling, the same of it there, with all of what it draws.
          const judged = [brought ? there : part, drawn].filter(Boolean);
          const reaching = shapes.fades.filter((fade) => inBand.includes(fade)
            || judged.some((rect) => reaches(rect, fade, movedLists.includes(fade.element))));
          if (reaching.length > 0) {
            faded += 1;
            reaching.forEach((fade) => nameMask(fade.element));
          } else if (shapes.fades.length > 0 && shapes.unmeasured.length === 0) underFade += 1;
        }
      } catch {
        errors += 1;
      } finally {
        unrestored += putBack(stood);
      }
      // After an error, or with a list still moved, nothing more is scrolled or judged.
      if (errors > 0 || unrestored > 0) break;
    }
    return { avatars, scrolled, covered, blank, masked, faded, underFade, maskedBy, errors, unrestored,
      windowWidth: innerWidth };
  })()`;
}

const FramingSchema = Schema.Struct({
  /** How many were judged after a list was scrolled to show them, and then put back. */
  scrolled: Schema.Number,
  /** How many are on screen with something else over them, which the picture of the place then shows instead. */
  covered: Schema.Number,
  /** How many boxes are on screen with neither a photo that has loaded nor a Visor head that is drawn. */
  blank: Schema.Number,
  /** How many on screen have a mask or a clip-path on them or above them that the check does not measure. */
  masked: Schema.Number,
  /** How many of those judged have part of what shows, or of what they draw, in the settings panel's scroll fade. */
  faded: Schema.Number,
  /** How many of those judged are under a scroll fade and wholly clear of it. */
  underFade: Schema.Number,
  /** The tag and class names of up to three elements behind the two failures above. */
  maskedBy: Schema.Array(Schema.String),
  windowWidth: Schema.Number,
  /** Whether scrolling or measuring one threw, which ends the probe. */
  errors: Schema.Number,
  /** How many scrolled elements did not go back to where they stood. */
  unrestored: Schema.Number,
  avatars: Schema.Array(
    Schema.Struct({
      /** The box's width; the places say their sizes by it. */
      box: Schema.Number,
      height: Schema.Number,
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

/** The width of the faded edge of the app's own scroll fade (auth.css). */
const FADE_PX = 18;

const clearOfFade = (count: number) => (count > 0 ? `, ${count} under a scroll fade, clear of its faded edge` : "");

/** The picture's size and place may be a rounding apart; a cut of a quarter pixel or less is an edge. */
const SCALE_SLACK = 0.02;
const SHIFT_SLACK = 0.5;
const CUT_SLACK = 0.25;

/**
 * Why the run must take no more screenshots after a place was measured, or `null`. A list that stayed moved, or that
 * nothing says is back, would make a later picture show something else than the run says it shows.
 */
export function whyCapturesStop(place: string, read: FramingRead | null): string | null {
  if (read === null) return `${place} could not be read, so nothing says that its lists are back where they stood`;
  return read.unrestored > 0 ? `${place} left ${read.unrestored} lists moved` : null;
}

/**
 * One step from its parts. The report keeps the first 400 characters of a detail, so what failed comes first, and what
 * the framing checks measure is said once.
 */
export function framingStep(...parts: readonly StepVerdict[]): StepVerdict {
  const failed = parts.filter((part) => !part.ok);
  const inOrder = [...failed, ...parts.filter((part) => part.ok)];
  return {
    ok: failed.length === 0,
    detail: `Geometry and paint only. ${inOrder.map((part) => part.detail).join(" ")}`,
  };
}

export function framingVerdict(
  place: string,
  read: FramingRead | null,
  expected: { scale: number; atLeast: number },
): StepVerdict {
  if (read === null) return { ok: false, detail: `${place}: could not be read.` };
  const { avatars, scrolled, covered, blank, masked, faded, underFade, errors, unrestored } = read;
  const by = read.maskedBy.join(", ");
  if (unrestored > 0) return { ok: false, detail: `${place}: lists not put back where they stood: ${unrestored}.` };
  if (errors > 0)
    return { ok: false, detail: `${place}: the check threw while it measured; every list is back where it stood.` };
  const after = scrolled > 0 ? `, ${scrolled} judged after scrolling into view` : "";
  if (blank > 0)
    return {
      ok: false,
      detail: `${place}: boxes on screen that show neither a photo nor a Visor head: ${blank}; ${avatars.length} drawn.`,
    };
  if (covered > 0)
    return { ok: false, detail: `${place}: ${covered} covered by something else, ${avatars.length} clear${after}.` };
  if (masked > 0)
    return {
      ok: false,
      detail: `${place}: avatars under a mask or a clip-path: ${masked} (${by}); neither is measured.`,
    };
  if (faded > 0) return { ok: false, detail: `${place}: avatars that a scroll fade reaches: ${faded} (${by}).` };
  if (avatars.length < expected.atLeast)
    return { ok: false, detail: `${place}: ${avatars.length} shown${after}, at least ${expected.atLeast} expected.` };
  const sized = avatars.filter(
    (a) => Math.abs(a.scaleX - expected.scale) > SCALE_SLACK || Math.abs(a.scaleY - expected.scale) > SCALE_SLACK,
  );
  const moved = avatars.filter((a) => Math.abs(a.shiftX) > SHIFT_SLACK || Math.abs(a.shiftY) > SHIFT_SLACK);
  const cut = avatars.filter((a) => a.cut > CUT_SLACK);
  const boxes = [...new Set(avatars.map((a) => a.box))].sort((a, b) => a - b);
  const summary = `${place}: ${avatars.length} shown, boxes ${boxes.join("/")} px${after}`;
  if (sized.length + moved.length + cut.length === 0)
    return {
      ok: true,
      detail: `${summary}, all at ${Math.round(expected.scale * 100)}%, centred, uncut and painted${clearOfFade(underFade)}.`,
    };
  return {
    ok: false,
    detail: `${summary}; wrong size ${sized.length}, off centre ${moved.length}, cut ${cut.length}.`,
  };
}

/**
 * The avatars that a step must find by name, each at the size its design gives it. The counts of a place have avatars to
 * spare, which cannot stand in for one of these. The preview is 62 px in a window narrower than 801 px; the run's is
 * wider.
 */
export const VISOR_NAMED = {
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
} as const;
export type VisorNamed = (typeof VISOR_NAMED)[keyof typeof VISOR_NAMED];

/** A box breathes by a few hundredths while its agent works, and layout rounds. */
const SIZE_SLACK = 1;
/** Breathing scales both sides alike, so only rounding sets the two sides of a square box apart. */
const SQUARE_SLACK = 0.5;

/** Exactly one avatar, its box square at its designed size, that passes every framing check. */
export function namedFramingVerdict(place: string, read: FramingRead | null, px: number): StepVerdict {
  const framing = framingVerdict(place, read, { scale: 1.2, atLeast: 1 });
  if (read === null || !framing.ok) return framing;
  const [only, ...more] = read.avatars;
  if (!only || more.length > 0) return { ok: false, detail: `${place}: ${read.avatars.length} shown, one expected.` };
  const size = `${only.box} × ${only.height}`;
  const off = Math.max(Math.abs(only.box - px), Math.abs(only.height - px));
  if (off > SIZE_SLACK || Math.abs(only.box - only.height) > SQUARE_SLACK)
    return { ok: false, detail: `${place}: ${size} px, ${px} × ${px} expected.` };
  return {
    ok: true,
    detail: `${place}: ${size} px (${px} designed), 120%, centred, uncut and painted${read.underFade > 0 ? ", clear of a scroll fade" : ""}; window ${read.windowWidth} px wide.`,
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
/** The settings avatar, which moves whenever the window is used. */
export const VISOR_MOTION_TARGET = "button.agent-settings-avatar .agent-avatar-visor";

/**
 * Chooses the one avatar whose motion every read is about: the first match that a person can see. `false` when there is
 * none. A hidden avatar holds still whatever the app does, so reading it would prove nothing.
 */
export function motionPinSource(selector: string): string {
  return `(() => {
    ${SHOWN_PART}
    window.__e6Motion?.observer.disconnect();
    window.__e6Motion = null;
    window.__e6MotionTarget =
      Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find((match) => shownPart(match) !== null) ?? null;
    return window.__e6MotionTarget !== null;
  })()`;
}

/** Whether the page asks for less motion, as the app's own styles and avatars ask it. */
const ASKS_FOR_LESS = `matchMedia("(prefers-reduced-motion: reduce)").matches`;

/**
 * Starts watch number `token`: it counts the chosen avatar's blinks, and notes whether the avatar can be seen and
 * whether the page asks for less motion. Answers with the number it started, 0 when there is no chosen avatar.
 */
export function motionStartSource(token: number): string {
  return `(() => {
    ${SHOWN_PART}
    window.__e6Motion?.observer.disconnect();
    const target = window.__e6MotionTarget;
    const watch = { token: ${token}, target, blinks: 0, reducedAtStart: ${ASKS_FOR_LESS},
      shownAtStart: Boolean(target?.isConnected) && shownPart(target) !== null };
    watch.observer = new MutationObserver((changes) => {
      for (const change of changes) if (change.target.hasAttribute("data-blink")) watch.blinks += 1;
    });
    if (target) watch.observer.observe(target, { attributes: true, attributeFilter: ["data-blink"] });
    window.__e6Motion = watch;
    return { started: target ? watch.token : 0, reduced: watch.reducedAtStart };
  })()`;
}

/**
 * Which watch this reads; whether the chosen avatar could be seen at its start and still can; how many of its loops run
 * now; how many blinks the watch counted; and whether the page asked for less motion at the start and asks now.
 */
export function motionReadSource(): string {
  return `(() => {
    ${SHOWN_PART}
    const watch = window.__e6Motion;
    if (!watch?.target)
      return { watch: 0, shown: false, running: 0, blinks: -1, reducedAtStart: false, reducedNow: false };
    const shown = watch.shownAtStart && watch.target.isConnected && shownPart(watch.target) !== null;
    const running = watch.target.getAnimations({ subtree: true })
      .filter((animation) => animation.animationName && animation.playState === "running").length;
    return { watch: watch.token, shown, running, blinks: watch.blinks, reducedAtStart: watch.reducedAtStart,
      reducedNow: ${ASKS_FOR_LESS} };
  })()`;
}

const MotionSchema = Schema.Struct({
  shown: Schema.Boolean,
  running: Schema.Number,
  blinks: Schema.Number,
  reducedAtStart: Schema.Boolean,
  reducedNow: Schema.Boolean,
});
export type MotionRead = typeof MotionSchema.Type;
const decodeStarted = Schema.decodeUnknownOption(Schema.Struct({ started: Schema.Number }));
const decodeWatched = Schema.decodeUnknownOption(Schema.Struct({ watch: Schema.Number, ...MotionSchema.fields }));

/**
 * What watch `token` read, or `null` unless the page said that it started that watch and the read is of that watch. A
 * start that never reached the page leaves the earlier watch there, whose read would say nothing about now.
 */
export function boundMotionRead(token: number, start: unknown, read: unknown): MotionRead | null {
  const started = Option.getOrNull(decodeStarted(start));
  const watched = Option.getOrNull(decodeWatched(read));
  if (started?.started !== token || watched?.watch !== token) return null;
  const { watch: _watch, ...rest } = watched;
  return rest;
}

export interface MotionReads {
  /** The window focused: the avatar blinks, which shows that the reads can see its motion at all. */
  focused: MotionRead | null;
  /** The window in the background. */
  background: MotionRead | null;
  /** The reader asks for less motion. */
  reduced: MotionRead | null;
}

export function motionVerdict(reads: MotionReads): StepVerdict {
  const failures: string[] = [];
  const named = Object.entries(reads).map(([condition, read]) => {
    if (read === null || read.blinks < 0) failures.push(`${condition}: nothing could be read`);
    else if (!read.shown) failures.push(`${condition}: the avatar was not shown`);
    else if (read.reducedAtStart !== (condition === "reduced") || read.reducedNow !== (condition === "reduced"))
      failures.push(
        `${condition}: the page ${condition === "reduced" ? "did not ask for less motion" : "asked for less motion"}`,
      );
    else if (condition === "focused" && read.blinks === 0) failures.push("focused: the avatar did not blink");
    else if (condition !== "focused" && read.running + read.blinks > 0) failures.push(`${condition}: motion went on`);
    return read === null
      ? `${condition} unread`
      : `${condition} ${read.shown ? "shown" : "not shown"}, ${read.running} loops running, ${read.blinks} blinks`;
  });
  return {
    ok: failures.length === 0,
    detail: `Motion state of the settings avatar only.${failures.length > 0 ? ` Failed: ${failures.join("; ")}.` : ""} ${named.join("; ")}.`,
  };
}
