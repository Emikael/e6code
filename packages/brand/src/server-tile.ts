import type { ServerAppearance } from "@openbot/contracts/team-protocol/host-appearance-v1";

/**
 * The flat server tile (T11, the Designer's reference). A server's saved colour fills it, with the white or black
 * monogram that reads better; without a colour it is neutral. The saved shape is kept in the protocol and not shown.
 */

export type ServerTileInk = "light" | "dark";

export type ServerTileLook = { kind: "automatic" } | { kind: "colored"; fill: string; ink: ServerTileInk };

const INK_HEX: Readonly<Record<ServerTileInk, string>> = { light: "#ffffff", dark: "#000000" };
const HEX = /^#[0-9a-f]{6}$/iu;

function channel(value: number): number {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.x relative luminance of a `#rrggbb` colour. */
export function relativeLuminance(hex: string): number {
  if (!HEX.test(hex)) throw new Error(`Not a #rrggbb colour: ${hex}`);
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => channel(Number.parseInt(hex.slice(at, at + 2), 16)));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/**
 * The ink with the higher contrast on the fill; a tie goes to light. With pure black as the dark ink, no fill gets
 * less than 4.58:1, so the monogram always passes AA.
 */
export function serverTileInk(fill: string): ServerTileInk {
  return contrastRatio(INK_HEX.light, fill) >= contrastRatio(INK_HEX.dark, fill) ? "light" : "dark";
}

/** Automatic means no colour: no saved appearance, or any saved shape with no colour. */
export function serverTileLook(appearance: ServerAppearance | null | undefined): ServerTileLook {
  const color = appearance?.color ?? null;
  if (color === null || !HEX.test(color)) return { kind: "automatic" };
  const fill = color.toLowerCase();
  return { kind: "colored", fill, ink: serverTileInk(fill) };
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * The first grapheme of the name that holds a letter or a digit, upper-cased for the language, or null when there is
 * none: the tile then shows the server icon.
 */
export function serverMonogram(name: string | null | undefined, locale?: string): string | null {
  const segmenter = new Intl.Segmenter(locale, { granularity: "grapheme" });
  for (const { segment } of segmenter.segment(name ?? ""))
    if (LETTER_OR_DIGIT.test(segment)) return segment.toLocaleUpperCase(locale);
  return null;
}

/**
 * What the picker saves. It chooses a colour only, so a saved shape stays, also with the automatic colour: the tile
 * does not show it, but another app may. A server with no saved shape takes the squircle, and an automatic squircle is
 * the same as nothing saved.
 */
export function serverAppearanceChoice(
  color: ServerAppearance["color"],
  saved: ServerAppearance | null | undefined,
): ServerAppearance | null {
  const shape = saved?.shape ?? "squircle";
  return color === null && shape === "squircle" ? null : { shape, color };
}
