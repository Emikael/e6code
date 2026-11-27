import {
  type AgentStepActivity,
  AVATAR_HUES,
  type AvatarColor,
  type AvatarHue,
  isAvatarColor,
  nearestAvatarHue,
} from "@openbot/contracts/ipc";

/**
 * The Visor avatar (T11, ENG-345, BRAND-2): choices, colours, the face search and a static SVG, ported from the
 * Designer's normative reference (`avatars/reference/visor-avatar.ts` in the brand handoff), whose golden SVGs this
 * code draws byte for byte. The picker's colour choices move here from the avatar module that Visor replaces.
 *
 * Units: one 100 × 100 viewBox per avatar. Every coordinate below is in that box.
 */

// ---------------------------------------------------------------- choices and colours
export const VISOR_SHAPES = ["tile", "circle", "hex", "pill", "shield", "arch", "oct", "bubble"] as const;
export type VisorShape = (typeof VISOR_SHAPES)[number];

// Ids kept from draft 1; the look is softer: pins = ears, bolts = ear-muffs, crest = tuft.
export const VISOR_ACCESSORIES = ["none", "antenna", "pins", "bolts", "crest"] as const;
export type VisorAccessory = (typeof VISOR_ACCESSORIES)[number];

// The same 16 ids as today's ExpressionId, so saved choices and i18n keys keep working.
export const VISOR_EXPRESSIONS = [
  "neutre",
  "attentif",
  "surpris",
  "excite",
  "heureux",
  "hilare",
  "colere",
  "triste",
  "effraye",
  "mefiant",
  "confus",
  "curieux",
  "fier",
  "timide",
  "blase",
  "somnolent",
] as const;
export type VisorExpression = (typeof VISOR_EXPRESSIONS)[number];

// The head colour of each of the app's avatar hues (approved values).
export const VISOR_HUE_COLORS: Readonly<Record<AvatarHue, string>> = {
  0: "#e86d62",
  30: "#f8963a",
  55: "#e0d235",
  100: "#84e361",
  150: "#47c77d",
  185: "#0cc1d0",
  215: "#5e9efd",
  245: "#6c80f2",
  280: "#b66ae7",
  320: "#e173b3",
};
export const AVATAR_COLOR_PRESETS = {
  pink: "#f27ba5",
  sky: "#38bdf8",
  navy: "#34479c",
  wine: "#a8324e",
  brown: "#8b5e3c",
  sand: "#d6b98c",
  grey: "#a3a3a3",
} as const satisfies Record<string, AvatarColor>;
export type AvatarColorPresetId = keyof typeof AVATAR_COLOR_PRESETS;

export const AVATAR_HUE_CHOICES: ReadonlyArray<{ hue: AvatarHue; label: string }> = [
  { hue: 0, label: "Red" },
  { hue: 30, label: "Orange" },
  { hue: 55, label: "Yellow" },
  { hue: 100, label: "Lime" },
  { hue: 150, label: "Green" },
  { hue: 185, label: "Cyan" },
  { hue: 215, label: "Blue" },
  { hue: 245, label: "Indigo" },
  { hue: 280, label: "Violet" },
  { hue: 320, label: "Magenta" },
];

export type AvatarColorChoice =
  | { kind: "hue"; hue: AvatarHue; color: null; swatch: string }
  | { kind: "preset"; preset: AvatarColorPresetId; hue: AvatarHue | null; color: AvatarColor; swatch: string };

function hueChoice(hue: AvatarHue): AvatarColorChoice {
  return { kind: "hue", hue, color: null, swatch: VISOR_HUE_COLORS[hue] };
}

function presetChoice(preset: AvatarColorPresetId): AvatarColorChoice {
  const color = AVATAR_COLOR_PRESETS[preset];
  return { kind: "preset", preset, hue: nearestAvatarHue(color), color, swatch: color };
}

/** The picker's swatches, in the order it shows them. */
export const AVATAR_COLOR_CHOICES: readonly AvatarColorChoice[] = [
  hueChoice(0),
  hueChoice(30),
  hueChoice(55),
  hueChoice(100),
  hueChoice(150),
  hueChoice(185),
  presetChoice("sky"),
  hueChoice(215),
  presetChoice("navy"),
  hueChoice(245),
  hueChoice(280),
  hueChoice(320),
  presetChoice("pink"),
  presetChoice("wine"),
  presetChoice("brown"),
  presetChoice("sand"),
  presetChoice("grey"),
];

/** The hue whose head colour this is, if it is one. */
export function avatarHueForColor(color: string): AvatarHue | null {
  return AVATAR_HUES.find((hue) => VISOR_HUE_COLORS[hue] === color) ?? null;
}

export function isAvatarColorChoice(
  choice: AvatarColorChoice,
  hue: AvatarHue | null,
  color: AvatarColor | null | undefined,
): boolean {
  return choice.color === null ? (color ?? null) === null && hue === choice.hue : color === choice.color;
}

export const VISOR_INK = "#2a2233"; // eyes and mouth: a warm near-black
export const VISOR_CHEEK = "#ff8fa3";
export const VISOR_GLINT = "#ffffff";

/** The app's own seed hash: 32-bit FNV-1a over UTF-16 code units. */
export function stableHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Index into a list of `length` items, from the HIGH bits of the hash.
 * Do not use `hash % length` (today's stableIndex) here: with 8 shapes and 16 expressions, both
 * moduli read the same low 4 bits, which FNV-1a mixes poorly. The resting shape and expression then
 * lock together (16 of 128 pairs) and the picker can reach only 80 of the 640 faces.
 */
export function visorIndex(value: string, length: number): number {
  return Math.floor((stableHash(value) * length) / 4294967296);
}

/** A list item by index; throws instead of returning undefined. */
function pick<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error("Visor list index out of range.");
  return item;
}

// ---------------------------------------------------------------- OKLCH helpers (Ottosson's matrices)
type Rgb = [number, number, number];
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const delin = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const cbrt = (v: number) => Math.sign(v) * Math.abs(v) ** (1 / 3);

function hexToRgb(hex: string): Rgb {
  const v = hex.replace("#", "");
  const channel = (i: number) => Number.parseInt(v.slice(i, i + 2), 16) / 255;
  return [channel(0), channel(2), channel(4)];
}

function rgbToHex(rgb: Rgb): string {
  return `#${rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c * 255)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function toOklab(hex: string): Rgb {
  const [red, green, blue] = hexToRgb(hex);
  const [r, g, b] = [lin(red), lin(green), lin(blue)];
  const l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab(L: number, a: number, b: number): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const display = (c: number) => (c >= 0 ? delin(c) : -delin(-c));
  return [
    display(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    display(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    display(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Lightness, chroma, hue (degrees) of a hex colour. */
export function okLch(hex: string): Rgb {
  const [L, a, b] = toOklab(hex);
  return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}

/** OKLCH to hex; lowers chroma in 0.002 steps until the colour fits sRGB. */
export function oklch(L: number, C: number, h: number): string {
  for (let chroma = C; chroma >= 0; chroma -= 0.002) {
    const rad = (h * Math.PI) / 180;
    const rgb = fromOklab(L, chroma * Math.cos(rad), chroma * Math.sin(rad));
    if (rgb.every((c) => c >= -0.0005 && c <= 1.0005)) return rgbToHex(rgb);
  }
  return rgbToHex(fromOklab(L, 0, 0));
}

// ---------------------------------------------------------------- profile: seed + hue -> choices
export interface VisorProfile {
  shape: VisorShape;
  accessory: VisorAccessory;
  expression: VisorExpression; // the resting face
  head: string;
  visor: string; // the light face screen
  visorEdge: string; // its 1.4 hairline
  visorSmall: string; // the screen at 24 px and below
  trim: string; // accessories, z
  shade: string; // bottom volume shade
}

/**
 * A chosen colour wins over the hue; with neither, the seed picks the hue. An agent's colour can come from another
 * computer and is written into SVG text, so only a `#rrggbb` colour is used; anything else counts as no colour.
 */
export function visorHeadColor(seed: string, hue: AvatarHue | null, color: string | null = null): string {
  if (color !== null && isAvatarColor(color)) return color;
  const chosen = hue ?? pick(AVATAR_HUES, visorIndex(`${seed}:color`, AVATAR_HUES.length));
  return VISOR_HUE_COLORS[chosen];
}

export function visorProfile(seed: string, hue: AvatarHue | null, color: string | null = null): VisorProfile {
  const head = visorHeadColor(seed, hue, color);
  const [L, C, h] = okLch(head);
  return {
    shape: pick(VISOR_SHAPES, visorIndex(`${seed}:shape`, VISOR_SHAPES.length)),
    accessory: pick(VISOR_ACCESSORIES, visorIndex(`${seed}:accessory`, VISOR_ACCESSORIES.length)),
    expression: pick(VISOR_EXPRESSIONS, visorIndex(`${seed}:expression`, VISOR_EXPRESSIONS.length)),
    head,
    visor: oklch(0.975, Math.min(C * 0.12, 0.022), h),
    visorEdge: oklch(0.86, Math.min(C * 0.35, 0.06), h),
    visorSmall: oklch(0.94, Math.min(C * 0.3, 0.06), h),
    trim: oklch(Math.max(0.45, L - 0.16), Math.min(C * 0.95, 0.15), h),
    shade: oklch(Math.max(0.3, L - 0.22), Math.min(C, 0.14), h),
  };
}

/**
 * The picker writes the chosen face into the seed.
 * 640 faces (8 × 5 × 16); measured worst case about 5,700 tries, so 20,000 leaves a wide margin.
 * Only the three indices are computed per try (no colours), so a full search costs a few milliseconds.
 */
export const FACE_SEED_TRIES = 20_000;
export function visorSeedForFace(
  agentId: string,
  face: { shape: VisorShape; accessory: VisorAccessory; expression: VisorExpression },
): string {
  const shape = VISOR_SHAPES.indexOf(face.shape);
  const accessory = VISOR_ACCESSORIES.indexOf(face.accessory);
  const expression = VISOR_EXPRESSIONS.indexOf(face.expression);
  for (let index = 0; index < FACE_SEED_TRIES; index += 1) {
    const candidate = `${agentId}:face:${index}`;
    if (
      visorIndex(`${candidate}:shape`, VISOR_SHAPES.length) === shape &&
      visorIndex(`${candidate}:accessory`, VISOR_ACCESSORIES.length) === accessory &&
      visorIndex(`${candidate}:expression`, VISOR_EXPRESSIONS.length) === expression
    ) {
      return candidate;
    }
  }
  throw new Error("No avatar seed draws this face.");
}

// ---------------------------------------------------------------- geometry
function roundedPoly(points: Array<[number, number]>, radius: number): string {
  const n = points.length;
  const parts: string[] = [];
  const toward = (a: [number, number], b: [number, number], dist: number): [number, number] => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = length ? Math.min(dist / length, 0.5) : 0;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  for (let i = 0; i < n; i += 1) {
    const p = pick(points, (i - 1 + n) % n);
    const v = pick(points, i);
    const q = pick(points, (i + 1) % n);
    const a = toward(v, p, radius);
    const b = toward(v, q, radius);
    parts.push(`${i === 0 ? "M" : "L"}${a[0].toFixed(2)},${a[1].toFixed(2)}`);
    parts.push(`Q${v[0].toFixed(2)},${v[1].toFixed(2)} ${b[0].toFixed(2)},${b[1].toFixed(2)}`);
  }
  return `${parts.join(" ")} Z`;
}

/** Head outline as one SVG element string (fill comes from the parent group). */
export const VISOR_HEADS: Readonly<Record<VisorShape, string>> = {
  tile: '<rect x="15" y="20" width="70" height="65" rx="27"/>',
  circle: '<circle cx="50" cy="53" r="34"/>',
  hex: `<path d="${roundedPoly(
    [
      [31, 20],
      [69, 20],
      [87, 53],
      [69, 86],
      [31, 86],
      [13, 53],
    ],
    13,
  )}"/>`,
  pill: '<rect x="9" y="27" width="82" height="54" rx="27"/>',
  shield: '<path d="M31,20 H69 Q84,20 84,35 V53 C84,73 68,88 50,88 C32,88 16,73 16,53 V35 Q16,20 31,20 Z"/>',
  arch: '<path d="M16,71 V55 A34,34 0 0 1 84,55 V71 Q84,86 69,86 H31 Q16,86 16,71 Z"/>',
  oct: `<path d="${roundedPoly(
    [
      [37, 19],
      [63, 19],
      [84, 40],
      [84, 66],
      [63, 87],
      [37, 87],
      [16, 66],
      [16, 40],
    ],
    11,
  )}"/>`,
  bubble: '<path d="M39,20 H61 Q84,20 84,43 V62 Q84,84 61,84 H22 Q16,84 16,78 V43 Q16,20 39,20 Z"/>',
};
/** Top edge y and side x of each head: accessory anchors. */
export const VISOR_TOPS: Readonly<Record<VisorShape, number>> = {
  tile: 20,
  circle: 19,
  hex: 20,
  pill: 27,
  shield: 20,
  arch: 21,
  oct: 19,
  bubble: 20,
};
export const VISOR_SIDES: Readonly<Record<VisorShape, [number, number]>> = {
  tile: [15, 85],
  circle: [16, 84],
  hex: [13, 87],
  pill: [9, 91],
  shield: [16, 84],
  arch: [16, 84],
  oct: [16, 84],
  bubble: [16, 84],
};
/** Face screen: centre x, centre y, width, height (corner radius = height / 2.2). */
export const VISOR_SCREENS: Readonly<Record<VisorShape, [number, number, number, number]>> = {
  tile: [50, 53, 58, 38],
  circle: [50, 54, 58, 38],
  hex: [50, 54, 60, 38],
  pill: [50, 54, 66, 34],
  shield: [50, 50, 56, 36],
  arch: [50, 58, 58, 36],
  oct: [50, 54, 58, 38],
  bubble: [50, 52, 58, 38],
};

function accessory(kind: VisorAccessory, shape: VisorShape, trim: string): string {
  const top = VISOR_TOPS[shape];
  const [left, right] = VISOR_SIDES[shape];
  switch (kind) {
    case "antenna":
      return (
        `<rect x="47.8" y="${top - 11}" width="4.4" height="14" rx="2.2" fill="${trim}"/>` +
        `<circle cx="50" cy="${top - 12}" r="5.4" fill="${trim}"/>` +
        `<circle cx="48.4" cy="${top - 13.6}" r="1.6" fill="#ffffff" fill-opacity="0.45"/>`
      );
    case "pins": // ears
      return `<circle cx="29" cy="${top + 3}" r="8.5" fill="${trim}"/><circle cx="71" cy="${top + 3}" r="8.5" fill="${trim}"/>`;
    case "bolts": {
      // ear-muffs
      const mid = VISOR_SCREENS[shape][1] + 2;
      return (
        `<rect x="${left - 6}" y="${mid - 9}" width="11" height="18" rx="5.5" fill="${trim}"/>` +
        `<rect x="${right - 5}" y="${mid - 9}" width="11" height="18" rx="5.5" fill="${trim}"/>`
      );
    }
    case "crest": // tuft
      return `<path d="M48,${top + 4} C40,${top - 6} 47,${top - 15} 57,${top - 12} C52,${top - 8} 54,${top - 2} 54,${top + 4} Z" fill="${trim}"/>`;
    default:
      return "";
  }
}

const stroke = (d: string, color: string, w: number) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

export type EyeKind =
  | "round"
  | "big"
  | "small"
  | "tiny"
  | "spark"
  | "tall"
  | "happy"
  | "content"
  | "squeeze_l"
  | "squeeze_r"
  | "line"
  | "x"
  | "half"
  | "half_low"
  | "angry_l"
  | "angry_r"
  | "sad_l"
  | "sad_r";
export type MouthKind =
  | "smile"
  | "smile_small"
  | "open"
  | "o"
  | "o_small"
  | "flat"
  | "flat_small"
  | "frown"
  | "frown_small"
  | "wobble"
  | "squiggle"
  | "smirk";

/** One eye on the screen. `look` (−3…3) shifts the eye by 0.6 × look. `s` scales sizes, not positions. */
function eye(kind: EyeKind, x0: number, y0: number, s: number, screen: string, look: [number, number]): string {
  const x = x0 + look[0] * 0.6;
  const y = y0 + look[1] * 0.6;
  const D = VISOR_INK;
  const dot = (r: number, glint = 1.7, second = true) =>
    `<circle cx="${x}" cy="${y}" r="${r * s}" fill="${D}"/>` +
    `<circle cx="${x - r * 0.33 * s}" cy="${y - r * 0.36 * s}" r="${glint * s}" fill="${VISOR_GLINT}"/>` +
    (second
      ? `<circle cx="${x + r * 0.34 * s}" cy="${y + r * 0.3 * s}" r="${0.8 * s}" fill="${VISOR_GLINT}" fill-opacity="0.85"/>`
      : "");
  switch (kind) {
    case "round":
      return dot(5.4);
    case "big":
      return dot(6.4, 2.0);
    case "small":
      return dot(3.8, 1.2, false);
    case "tiny": // wide-eyed: a ring around a small pupil
      return `<circle cx="${x}" cy="${y}" r="${6.2 * s}" fill="${D}"/><circle cx="${x}" cy="${y}" r="${3.9 * s}" fill="${screen}"/><circle cx="${x}" cy="${y}" r="${1.9 * s}" fill="${D}"/>`;
    case "spark":
      return dot(6.2, 2.4) + `<circle cx="${x + 2.6 * s}" cy="${y - 2.8 * s}" r="${1.0 * s}" fill="${VISOR_GLINT}"/>`;
    case "tall":
      return `<ellipse cx="${x}" cy="${y}" rx="${4.3 * s}" ry="${6.2 * s}" fill="${D}"/><circle cx="${x - 1.4 * s}" cy="${y - 2.4 * s}" r="${1.5 * s}" fill="${VISOR_GLINT}"/>`;
    case "happy":
      return stroke(`M${x - 5.2 * s},${y + 2.2} Q${x},${y - 5.4 * s} ${x + 5.2 * s},${y + 2.2}`, D, 3.4 * s);
    case "content":
      return stroke(`M${x - 5.0 * s},${y - 1} Q${x},${y + 4.4 * s} ${x + 5.0 * s},${y - 1}`, D, 3.4 * s);
    case "squeeze_l":
      return stroke(`M${x - 3.4 * s},${y - 3.8 * s} L${x + 3.0 * s},${y} L${x - 3.4 * s},${y + 3.8 * s}`, D, 3.4 * s);
    case "squeeze_r":
      return stroke(`M${x + 3.4 * s},${y - 3.8 * s} L${x - 3.0 * s},${y} L${x + 3.4 * s},${y + 3.8 * s}`, D, 3.4 * s);
    case "line":
      return stroke(`M${x - 4.8 * s},${y + 1} Q${x},${y + 2.6} ${x + 4.8 * s},${y + 1}`, D, 3.2 * s);
    case "x": {
      const a = 3.6 * s;
      return stroke(`M${x - a},${y - a} L${x + a},${y + a} M${x + a},${y - a} L${x - a},${y + a}`, D, 3.2 * s);
    }
    case "half":
    case "half_low": {
      const r = 5.6 * s;
      const drop = kind === "half_low" ? 1.4 : 0;
      return `<path d="M${x - r},${y - 0.5 + drop} A${r},${r} 0 0 0 ${x + r},${y - 0.5 + drop} Z" fill="${D}"/><circle cx="${x - 1.6 * s}" cy="${y + 1.6 + drop}" r="${1.1 * s}" fill="${VISOR_GLINT}"/>`;
    }
    default: {
      // angry_* and sad_*: a round eye with a lid in the screen colour
      const r = 5.6;
      const inner = kind.endsWith("_l") ? 1 : -1;
      const lid = kind.startsWith("angry")
        ? `M${x - inner * (r + 2)},${y - r - 2} L${x + inner * (r + 2)},${y - r - 2} L${x + inner * (r + 2)},${y - 0.6} Z`
        : `M${x - inner * (r + 2)},${y - r - 2} L${x + inner * (r + 2)},${y - r - 2} L${x - inner * (r + 2)},${y - 0.6} Z`;
      return `${dot(r)}<path d="${lid}" fill="${screen}"/>`;
    }
  }
}

function mouth(kind: MouthKind, x: number, y: number, color: string): string {
  switch (kind) {
    case "smile":
      return stroke(`M${x - 6},${y} Q${x},${y + 5.5} ${x + 6},${y}`, color, 3);
    case "smile_small":
      return stroke(`M${x - 4},${y + 0.4} Q${x},${y + 3.6} ${x + 4},${y + 0.4}`, color, 2.8);
    case "open":
      return `<path d="M${x - 6.5},${y - 0.5} Q${x},${y + 10} ${x + 6.5},${y - 0.5} Z" fill="${color}" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/><ellipse cx="${x}" cy="${y + 4.6}" rx="3" ry="1.7" fill="${VISOR_CHEEK}"/>`;
    case "o":
      return `<ellipse cx="${x}" cy="${y + 1.5}" rx="2.6" ry="3" fill="${color}"/>`;
    case "o_small":
      return `<circle cx="${x}" cy="${y + 1.4}" r="1.9" fill="${color}"/>`;
    case "flat":
      return stroke(`M${x - 4.5},${y + 1.5} H${x + 4.5}`, color, 2.8);
    case "flat_small":
      return stroke(`M${x - 3},${y + 1.5} H${x + 3}`, color, 2.8);
    case "frown":
      return stroke(`M${x - 5},${y + 3.4} Q${x},${y - 1.6} ${x + 5},${y + 3.4}`, color, 2.8);
    case "frown_small":
      return stroke(`M${x - 3.6},${y + 2.6} Q${x},${y - 0.4} ${x + 3.6},${y + 2.6}`, color, 2.8);
    case "wobble":
      return stroke(`M${x - 6},${y + 1.6} q1.5,-2.4 3,0 t3,0 t3,0 t3,0`, color, 2.4);
    case "squiggle":
      return stroke(`M${x - 5},${y + 2} q2.5,-3 5,0 t5,0`, color, 2.6);
    case "smirk":
      return stroke(`M${x - 4.5},${y + 1.6} Q${x + 1},${y + 3.8} ${x + 5},${y - 0.6}`, color, 2.8);
  }
}

// ---------------------------------------------------------------- faces, moods, activities
export type FaceId = VisorExpression | "wink" | "failed" | "running" | "editing";
/** [left eye, right eye, mouth, cheek strength 0–1, default look] */
export const VISOR_FACES: Readonly<Record<FaceId, [EyeKind, EyeKind, MouthKind, number, [number, number]]>> = {
  neutre: ["round", "round", "smile_small", 0.35, [0, 0]],
  attentif: ["tall", "tall", "flat_small", 0.3, [0, 0]],
  surpris: ["tiny", "tiny", "o", 0.3, [0, 0]],
  excite: ["spark", "spark", "open", 0.6, [0, 0]],
  heureux: ["happy", "happy", "smile", 0.65, [0, 0]],
  hilare: ["squeeze_l", "squeeze_r", "open", 0.65, [0, 0]],
  colere: ["angry_l", "angry_r", "frown_small", 0.15, [0, 0]],
  triste: ["sad_l", "sad_r", "frown", 0.25, [0, 1.5]],
  effraye: ["tiny", "tiny", "wobble", 0.15, [0, 0]],
  mefiant: ["half", "half", "smirk", 0.2, [2.5, 0]],
  confus: ["round", "small", "squiggle", 0.3, [0, -1.5]],
  curieux: ["big", "round", "o_small", 0.35, [2.5, -2.5]],
  fier: ["content", "content", "smirk", 0.5, [0, 0]],
  timide: ["round", "round", "smile_small", 0.9, [-2.5, 2.5]],
  blase: ["half_low", "half_low", "flat", 0.2, [0, 0]],
  somnolent: ["line", "line", "o_small", 0.3, [0, 0]],
  wink: ["round", "happy", "smile", 0.55, [0, 0]],
  failed: ["x", "x", "frown", 0.15, [0, 0]],
  running: ["tall", "tall", "flat_small", 0.3, [3, 0]],
  editing: ["round", "round", "smile_small", 0.35, [2.5, 2.5]],
};

export type AvatarMood = "idle" | "working" | "connecting" | "waiting" | "failed" | "responded" | "asleep";

/** The moods in which the agent is at work: the avatar breathes and may move without being pointed at. */
export function avatarMoodIsBusy(mood: AvatarMood): boolean {
  return mood === "working" || mood === "connecting";
}

/** When an avatar first blinks, 0 to 1.4 s after it starts to move, so that avatars in a list do not blink as one. */
export function avatarAnimationPhase(seed: string): number {
  return (stableHash(seed) / 4294967296) * 1.4;
}
export type Extra = "scan" | "badge" | "z";
/** Mood -> face (null = the seeded resting face; "dots3" = three dots) and extras. Rings become the scan line. */
export const VISOR_MOODS: Readonly<Record<AvatarMood, [FaceId | "dots3" | null, Extra[]]>> = {
  idle: [null, []],
  working: ["attentif", ["scan"]],
  connecting: ["dots3", ["scan"]],
  waiting: ["curieux", ["badge"]],
  failed: ["failed", []],
  responded: ["heureux", []],
  asleep: ["somnolent", ["z"]],
};

/** Activity (shown only while the mood is working) -> face, look, extras. */
export const VISOR_ACTIVITIES: Readonly<Record<AgentStepActivity, [FaceId, [number, number], Extra[]]>> = {
  searching: ["curieux", [-3, -1], ["scan"]],
  browsing: ["surpris", [0, 0], []],
  reading: ["neutre", [0, 3], []],
  running: ["running", [3, 0], ["scan"]],
  editing: ["editing", [2.5, 2.5], []],
  delegating: ["wink", [0, 0], []],
  working: ["attentif", [0, 0], ["scan"]],
  reviewing: ["attentif", [3, 0], ["scan"]],
};

/** Dot-type eyes blink (motion.md); stroke eyes (happy, content, squeeze, line, x) do not. */
export const BLINKING_EYES: ReadonlySet<EyeKind> = new Set<EyeKind>([
  "round",
  "big",
  "small",
  "tiny",
  "spark",
  "tall",
  "half",
  "half_low",
  "angry_l",
  "angry_r",
  "sad_l",
  "sad_r",
]);

/** Hover and focus faces, picked at random, never the previous one or the resting face. */
export const VISOR_HOVER_FACES: readonly FaceId[] = ["wink", "surpris", "excite", "attentif", "curieux"];

// ---------------------------------------------------------------- resolve and render
export interface VisorOptions {
  seed: string;
  hue: AvatarHue | null;
  color?: string | null | undefined;
  /** Rendered pixel size. 24 and below draws the small variant. */
  size: number;
  mood?: AvatarMood | undefined;
  activity?: AgentStepActivity | null | undefined;
  /** A forced face (expression prop, hover face, working-face cycle). Ignored while an activity shows; keeps the mood's extras. */
  face?: FaceId | undefined;
  shape?: VisorShape | undefined;
  accessory?: VisorAccessory | undefined;
  /** Pointer follow: −3…3 on each axis. Replaces the face's default look. */
  look?: [number, number] | null | undefined;
  eyeScale?: number | undefined;
  /**
   * Names the two clip paths. Left out, each picture gets its own. A caller's prefix must be unique on the page: a
   * letter, then letters, digits, "-" or "_".
   */
  idPrefix?: string | undefined;
}

export interface ResolvedVisor {
  profile: VisorProfile;
  small: boolean;
  face: FaceId | "dots3";
  eyes: [EyeKind, EyeKind] | null;
  mouth: MouthKind;
  cheek: number;
  look: [number, number];
  extras: Extra[];
  eyeScale: number;
}

export function resolveVisor(options: VisorOptions): ResolvedVisor {
  const base = visorProfile(options.seed, options.hue, options.color ?? null);
  const profile: VisorProfile = {
    ...base,
    shape: options.shape ?? base.shape,
    accessory: options.accessory ?? base.accessory,
  };
  const extras = new Set<Extra>();
  let face: FaceId | "dots3";
  let look: [number, number] | null = options.look ?? null;
  if (options.activity) {
    const [activityFace, activityLook, activityExtras] = VISOR_ACTIVITIES[options.activity];
    face = activityFace;
    look = look ?? activityLook;
    for (const extra of activityExtras) extras.add(extra);
  } else {
    // A forced face (expression prop, hover face, working-face cycle) replaces the mood's face
    // but keeps the mood's extras (scan line, badge, z).
    const [moodFace, moodExtras] = VISOR_MOODS[options.mood ?? "idle"];
    face = options.face ?? moodFace ?? profile.expression;
    for (const extra of moodExtras) extras.add(extra);
  }
  const small = options.size <= 24;
  if (face === "dots3") {
    return {
      profile,
      small,
      face,
      eyes: null,
      mouth: "o_small",
      cheek: 0.3,
      look: [0, 0],
      extras: [...extras],
      eyeScale: options.eyeScale ?? (small ? 1.25 : 1),
    };
  }
  const [left, right, mouthKind, cheek, faceLook] = VISOR_FACES[face];
  return {
    profile,
    small,
    face,
    eyes: [left, right],
    mouth: mouthKind,
    cheek,
    look: look ?? faceLook,
    extras: [...extras],
    eyeScale: options.eyeScale ?? (small ? 1.25 : 1),
  };
}

/** The static SVG for one known size (fixtures; createStaticAvatarSvg when the size is known). */
export function renderVisorSvg(options: VisorOptions, title?: string): string {
  const r = resolveVisor(options);
  const id = clipPrefix(options.idPrefix);
  return `${svgOpen(`width="${options.size}" height="${options.size}"`, title)}${clipDefs(r, id)}${renderLayers(r, id)}</svg>`;
}

/**
 * Size-independent SVG: both layer sets, and CSS on the avatar container picks one (spec §4,
 * "Choosing the variant"). Use this in AgentAvatar, which never knows its rendered size.
 */
export function renderVisorSvgResponsive(options: Omit<VisorOptions, "size">, title?: string): string {
  const id = clipPrefix(options.idPrefix);
  const regular = resolveVisor({ ...options, size: 64 });
  const small = resolveVisor({ ...options, size: 16 });
  return (
    `${svgOpen('width="100%" height="100%"', title)}${clipDefs(regular, id)}` +
    `<g class="visor-regular">${renderLayers(regular, id)}</g><g class="visor-small">${renderLayers(small, id)}</g></svg>`
  );
}

// An id in one picture is an id of the whole page, so pictures that share one would clip with each other's outline.
let pictures = 0;

function clipPrefix(given: string | undefined): string {
  if (given !== undefined) return checkedPrefix(given);
  pictures += 1;
  return `visor-picture-${pictures}`;
}

/** The prefix goes into attributes and into `url()`, so only what is safe in both is taken. */
function checkedPrefix(prefix: string): string {
  if (!/^[A-Za-z][\w-]*$/.test(prefix)) throw new Error("An avatar's id prefix must be a plain id.");
  return prefix;
}

/**
 * Text for an attribute: a label can be an agent's name, which is what a person typed. The characters that XML cannot
 * hold are dropped; tabs and line breaks are written as references, which a reader would otherwise turn into spaces.
 */
function attributeText(text: string): string {
  return text
    .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/[&<>"'\t\n\r]/g, (character) => `&#${character.charCodeAt(0)};`);
}

function svgOpen(sizeAttrs: string, title?: string): string {
  const attrs = title ? `role="img" aria-label="${attributeText(title)}"` : 'aria-hidden="true"';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="visor-avatar-svg" viewBox="0 0 100 100" ${sizeAttrs} ${attrs}>`;
}

function clipDefs(r: ResolvedVisor, id: string): string {
  const parts = visorParts(r, id);
  return `<defs><clipPath id="${id}-head">${parts.head}</clipPath><clipPath id="${id}-screen">${parts.screenClip}</clipPath></defs>`;
}

/**
 * The layers of one resolved avatar, each as the SVG text of its shapes. The static picture is these parts in order,
 * and the app draws the same parts into its own groups, which its motion moves. Every value in them is a constant of
 * this module or a checked colour.
 */
export interface VisorParts {
  /** Behind the head. At 24 px and below only the antenna is drawn. */
  accessory: string;
  /** The head's outline, which is also the head clip. */
  head: string;
  /** The screen's outline, for the screen clip. */
  screenClip: string;
  /** The top highlight and bottom shade, clipped to the head. */
  volume: string;
  screen: string;
  /** The scan band, drawn inside the screen clip; empty when there is none. */
  scan: string;
  /** Null for the three dots, which are no eyes. */
  eyes: readonly { blinks: boolean; shapes: string }[] | null;
  dots: string;
  cheeksAndMouth: string;
  /** The waiting badge and the asleep "z". */
  marks: string;
}

export function visorParts(r: ResolvedVisor, id: string): VisorParts {
  checkedPrefix(id);
  const p = r.profile;
  const [cx, cy, screenW, screenH] = VISOR_SCREENS[p.shape];
  const head = VISOR_HEADS[p.shape];
  const s = r.eyeScale;
  // The face screen is smaller and tinted at small sizes, so the head colour dominates.
  const w = r.small ? screenW - 12 : screenW;
  const h = r.small ? screenH - 12 : screenH;
  const screen = r.small ? p.visorSmall : p.visor;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const eyeY = cy - (r.small ? 0 : 4);
  const gap = r.small ? 10.5 : 12;
  const mouthY = cy + 8;

  const eyes =
    r.eyes === null
      ? null
      : [
          { kind: r.eyes[0], x: cx - gap },
          { kind: r.eyes[1], x: cx + gap },
        ].map((one) => ({
          blinks: BLINKING_EYES.has(one.kind),
          shapes: eye(one.kind, one.x, eyeY, s, screen, r.look),
        }));
  const dots =
    r.eyes === null
      ? [-1, 0, 1]
          .map(
            (i) =>
              `<circle cx="${cx + i * 9}" cy="${eyeY}" r="${3 * s}" fill="${VISOR_INK}" fill-opacity="${0.45 + 0.25 * (i + 1)}"/>`,
          )
          .join("")
      : "";
  const cheeks =
    r.cheek > 0
      ? [cx - 19, cx + 19]
          .map(
            (cheekX) =>
              `<ellipse cx="${cheekX}" cy="${mouthY - 2}" rx="4.6" ry="2.8" fill="${VISOR_CHEEK}" fill-opacity="${(r.cheek * 0.75).toFixed(2)}"/>`,
          )
          .join("")
      : "";
  const badge = r.extras.includes("badge")
    ? `<circle cx="80" cy="${VISOR_TOPS[p.shape] + 3}" r="${r.small ? 9.5 : 7}" fill="#ffffff" stroke="${VISOR_INK}" stroke-width="3"/>`
    : "";
  const zy = VISOR_TOPS[p.shape] - 3;
  const asleep =
    r.extras.includes("z") && !r.small
      ? `<path d="M75,${zy} h7 l-7,7 h7" fill="none" stroke="${p.trim}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`
      : "";

  return {
    accessory: !r.small || p.accessory === "antenna" ? accessory(p.accessory, p.shape, p.trim) : "",
    head,
    screenClip: `<rect x="${cx - screenW / 2}" y="${cy - screenH / 2}" width="${screenW}" height="${screenH}" rx="${screenH / 2.2}"/>`,
    volume: r.small
      ? ""
      : `<g clip-path="url(#${id}-head)"><ellipse cx="40" cy="22" rx="34" ry="14" fill="#ffffff" fill-opacity="0.22"/>` +
        `<ellipse cx="50" cy="96" rx="48" ry="16" fill="${p.shade}" fill-opacity="0.28"/></g>`,
    screen: `<rect class="visor-screen" x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2.2}" fill="${screen}"${r.small ? "" : ` stroke="${p.visorEdge}" stroke-width="1.4"`}/>`,
    // A skewed band in the head colour, for the busy states.
    scan:
      r.extras.includes("scan") && !r.small
        ? `<rect class="visor-scan" x="${cx + 4}" y="${y}" width="10" height="${h}" fill="${p.head}" fill-opacity="0.38" transform="skewX(-18)"/>`
        : "",
    eyes,
    dots,
    cheeksAndMouth: r.small ? "" : cheeks + mouth(r.mouth, cx, mouthY, VISOR_INK),
    marks: badge + asleep,
  };
}

/** The parts of one avatar, in the order they are drawn. */
function renderLayers(r: ResolvedVisor, id: string): string {
  const parts = visorParts(r, id);
  const scan = parts.scan ? `<g clip-path="url(#${id}-screen)"><g class="visor-scan-track">${parts.scan}</g></g>` : "";
  const eyes = (parts.eyes ?? [])
    .map((one) => `<g class="visor-eye"${one.blinks ? ' data-blinks=""' : ""}>${one.shapes}</g>`)
    .join("");
  return (
    `${parts.accessory}<g class="visor-head" fill="${r.profile.head}">${parts.head}</g>${parts.volume}` +
    `${parts.screen}${scan}<g class="visor-face">${eyes}${parts.dots}${parts.cheeksAndMouth}</g>${parts.marks}`
  );
}
