import { renderVisorSvg } from "@openbot/brand/visor-avatar";
import type { AvatarColor, AvatarHue } from "@openbot/contracts/ipc";

/** When an avatar may move: while it is pointed at, whenever it can, or only while its agent is at work. */
export type AvatarMotion = "hover" | "always" | "idle";

export {
  AVATAR_COLOR_CHOICES,
  AVATAR_HUE_CHOICES,
  type AvatarColorChoice,
  type AvatarMood,
  avatarHueForColor,
  avatarMoodIsBusy,
  isAvatarColorChoice,
  VISOR_ACCESSORIES,
  VISOR_EXPRESSIONS,
  VISOR_HUE_COLORS,
  VISOR_SHAPES,
  type VisorAccessory,
  type VisorExpression,
  type VisorShape,
  visorHeadColor,
  visorProfile,
  visorSeedForFace,
} from "@openbot/brand/visor-avatar";

/** A still avatar of a known size, for text the user edits and for pictures drawn on a canvas. */
export function createStaticAvatarSvg(
  seed: string,
  hue: AvatarHue | null,
  color: AvatarColor | null,
  size: number,
): SVGSVGElement {
  const written = renderVisorSvg({ seed, hue, color, size });
  const svg = document.importNode(new DOMParser().parseFromString(written, "image/svg+xml").documentElement, true);
  if (!(svg instanceof SVGSVGElement)) throw new Error("The avatar's SVG could not be read.");
  svg.setAttribute("focusable", "false");
  return svg;
}
