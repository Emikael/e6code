import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { tintDevelopmentPixels } from "./development-worktree-icon";

vi.mock("electron", () => ({ nativeImage: {} }));

/**
 * T11 (11b): the dev build tints its icon per worktree. Only the dev tile may change: the 6, the white of the eye and
 * the iris stay. The tint runs here on the rendered dev icon that the Dock gets, in the pixel layout that Electron's
 * `toBitmap` gives on macOS (BGRA, premultiplied alpha).
 */

/** The decoder of an 8-bit RGBA PNG with no interlace. */
function decodePng(file: Buffer): { width: number; height: number; rgba: Buffer } {
  let width = 0;
  let height = 0;
  const data: Buffer[] = [];
  for (let offset = 8; offset < file.length; ) {
    const length = file.readUInt32BE(offset);
    const type = file.toString("latin1", offset + 4, offset + 8);
    const body = file.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error("Not an 8-bit RGBA PNG.");
    } else if (type === "IDAT") data.push(body);
    offset += 12 + length;
  }
  const rows = inflateSync(Buffer.concat(data));
  const stride = width * 4;
  const rgba = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = rows[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 4 ? (rgba[y * stride + x - 4] ?? 0) : 0;
      const up = y > 0 ? (rgba[(y - 1) * stride + x] ?? 0) : 0;
      const upLeft = x >= 4 && y > 0 ? (rgba[(y - 1) * stride + x - 4] ?? 0) : 0;
      rgba[y * stride + x] = ((rows[y * (stride + 1) + 1 + x] ?? 0) + predicted(filter, left, up, upLeft)) & 255;
    }
  }
  return { width, height, rgba };
}

function predicted(filter: number, left: number, up: number, upLeft: number): number {
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  if (filter !== 4) return 0;
  const estimate = left + up - upLeft;
  const [toLeft, toUp, toUpLeft] = [left, up, upLeft].map((value) => Math.abs(estimate - value));
  if ((toLeft ?? 0) <= (toUp ?? 0) && (toLeft ?? 0) <= (toUpLeft ?? 0)) return left;
  return (toUp ?? 0) <= (toUpLeft ?? 0) ? up : upLeft;
}

const { width, height, rgba } = decodePng(
  readFileSync(join(import.meta.dirname, "../../build/icon-dev-macos-safe-area.png")),
);
const bitmap = Buffer.alloc(rgba.length);
for (let at = 0; at < rgba.length; at += 4) {
  const alpha = rgba[at + 3] ?? 0;
  const premultiplied = (channel: number) => Math.round(((rgba[at + channel] ?? 0) * alpha) / 255);
  bitmap.set([premultiplied(2), premultiplied(1), premultiplied(0), alpha], at);
}
/** A worktree colour far from the tile's amber. */
const TINT = "#5e9efd";
const tinted = tintDevelopmentPixels(bitmap, TINT);

// The tile is 824 of a 1024 canvas (compile-macos-icon.ts's ratio). The eye's white is where the dev icon's own layer
// puts it, on its 1024-point canvas.
const TILE = (width * 824) / 1024;
const INSET = (width - TILE) / 2;
/** A floor for a count of pixels, as a share of the canvas. */
const share = (part: number) => width * height * part;
const onCanvas = (points: number) => (points / 1024) * TILE;
const [, eyeX = "", eyeY = "", eyeRadius = ""] =
  /<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="#ffffff"\/>/u.exec(
    readFileSync(join(import.meta.dirname, "../../build/icon-dev.icon/Assets/sclera.svg"), "utf8"),
  ) ?? [];
const eye = { x: INSET + onCanvas(Number(eyeX)), y: INSET + onCanvas(Number(eyeY)) };

const straight = (pixels: Buffer, at: number) => {
  const alpha = pixels[at + 3] ?? 0;
  return [2, 1, 0].map((channel) => (alpha === 0 ? 0 : ((pixels[at + channel] ?? 0) * 255) / alpha));
};
const distance = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(...a.map((value, index) => value - (b[index] ?? 0)));
const same = (at: number) => tinted.readUInt32LE(at) === bitmap.readUInt32LE(at);

describe("the dev worktree tint on the rendered dev icon", () => {
  it("reads the rendered 1024 px icon and keeps its size", () => {
    expect([width, height, tinted.length]).toEqual([1024, 1024, bitmap.length]);
  });

  it("leaves every pixel of the eye as it is: the white, the iris, the pupil and the glint", () => {
    const radius = onCanvas(Number(eyeRadius)) - 2;
    expect(radius).toBeGreaterThan(width / 16);
    let changed = 0;
    let white = 0;
    let coloured = 0;
    for (let y = Math.floor(eye.y - radius); y <= eye.y + radius; y += 1)
      for (let x = Math.floor(eye.x - radius); x <= eye.x + radius; x += 1) {
        if (Math.hypot(x - eye.x, y - eye.y) > radius) continue;
        const at = (y * width + x) * 4;
        if (!same(at)) changed += 1;
        const [red = 0, green = 0, blue = 0] = straight(bitmap, at);
        if (red > 245 && green > 245 && blue > 245) white += 1;
        if (blue > 180 && red < 130 && green < 130) coloured += 1;
      }
    expect(changed).toBe(0);
    // The circle really holds the white and the iris.
    expect(white).toBeGreaterThan(share(0.0039));
    expect(coloured).toBeGreaterThan(share(0.00195));
  });

  it("leaves every pixel of the 6 as it is", () => {
    let ink = 0;
    let changed = 0;
    for (let at = 0; at < bitmap.length; at += 4) {
      if ((bitmap[at + 3] ?? 0) !== 255 || distance(straight(bitmap, at), [3, 0, 6]) > 20) continue;
      ink += 1;
      if (!same(at)) changed += 1;
    }
    expect(ink).toBeGreaterThan(share(0.039));
    expect(changed).toBe(0);
  });

  it("tints the whole tile, keeps its shading, and leaves no amber", () => {
    let opaque = 0;
    let changed = 0;
    let amber = 0;
    for (let at = 0; at < bitmap.length; at += 4) {
      if ((bitmap[at + 3] ?? 0) === 255) {
        opaque += 1;
        if (!same(at)) changed += 1;
      }
      // An amber pixel anywhere that shows: the tile, its rim or its soft edge against the 6 or the Dock.
      if ((tinted[at + 3] ?? 0) < 128) continue;
      const [red = 0, green = 0, blue = 0] = straight(tinted, at);
      if (red > 90 && red >= green && green - blue > 30) amber += 1;
    }
    expect(changed / opaque).toBeGreaterThan(0.6);
    expect(amber).toBe(0);
    const sample = (x: number, y: number) =>
      straight(tinted, ((INSET + Math.round(onCanvas(y))) * width + INSET + Math.round(onCanvas(x))) * 4);
    const top = sample(512, 52);
    const low = sample(512, 960);
    // The top of the tile takes the colour as it is; the lower, darker part of the gradient stays darker.
    expect(distance(top, [0x5e, 0x9e, 0xfd])).toBeLessThan(6);
    expect(low[1]).toBeLessThan((top[1] ?? 0) - 10);
  });

  it("recolours nothing that is black, white, grey or violet", () => {
    let neutral = 0;
    let violet = 0;
    let changed = 0;
    for (let at = 0; at < bitmap.length; at += 4) {
      if ((bitmap[at + 3] ?? 0) !== 255) continue;
      const [red = 0, green = 0, blue = 0] = straight(bitmap, at);
      const isNeutral = Math.max(red, green, blue) - Math.min(red, green, blue) < 20;
      const isViolet = blue > red && blue > green + 20;
      if (isNeutral) neutral += 1;
      if (isViolet) violet += 1;
      if ((isNeutral || isViolet) && !same(at)) changed += 1;
    }
    expect(neutral).toBeGreaterThan(share(0.117));
    expect(violet).toBeGreaterThan(share(0.0039));
    expect(changed).toBe(0);
  });

  it("leaves what is transparent transparent", () => {
    let changed = 0;
    for (let at = 0; at < bitmap.length; at += 4) if ((bitmap[at + 3] ?? 0) === 0 && !same(at)) changed += 1;
    expect(changed).toBe(0);
  });
});
