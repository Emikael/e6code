import { type NativeImage, nativeImage } from "electron";

// The dev icon's tile is amber (`--openbot-logo-dev`). It is found by its hue, so that its darker gradient, its bright
// rim and its soft edge against the 6 are tint too. The 6 and the white of its eye have no hue to speak of, and the iris
// is violet.
const DEV_TILE_HUE_FROM = 25;
/** Just past yellow, for the bright rim where red and green are both full. */
const DEV_TILE_HUE_TO = 65;
const DEV_TILE_MIN_CHROMA = 24;
/** The green of the dev tile's own color: a tile pixel this green takes the tint as it is. */
const DEV_TILE_GREEN = 0xb8;

function isDevTile(red: number, green: number, blue: number): boolean {
  const max = Math.max(red, green, blue);
  const chroma = max - Math.min(red, green, blue);
  if (chroma < DEV_TILE_MIN_CHROMA || max === blue) return false;
  const hue = 60 * (max === red ? (green - blue) / chroma : 2 + (blue - red) / chroma);
  return hue >= DEV_TILE_HUE_FROM && hue <= DEV_TILE_HUE_TO;
}

/** Recolours the dev tile in a BGRA bitmap with premultiplied alpha, keeping its shading, and leaves the mark. */
export function tintDevelopmentPixels(bitmap: Buffer, color: string): Buffer {
  const pixels = Buffer.from(bitmap);
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3] ?? 0;
    if (alpha === 0) continue;
    const straight = (channel: number) => ((pixels[index + channel] ?? 0) * 255) / alpha;
    if (!isDevTile(straight(2), straight(1), straight(0))) continue;
    const scale = (pixels[index + 1] ?? 0) / DEV_TILE_GREEN;
    pixels[index] = Math.min(alpha, Math.round(blue * scale));
    pixels[index + 1] = Math.min(alpha, Math.round(green * scale));
    pixels[index + 2] = Math.min(alpha, Math.round(red * scale));
  }
  return pixels;
}

export function tintDevelopmentIcon(icon: NativeImage, color: string): NativeImage {
  const size = icon.getSize();
  return nativeImage.createFromBitmap(tintDevelopmentPixels(icon.toBitmap(), color), {
    width: size.width,
    height: size.height,
  });
}
