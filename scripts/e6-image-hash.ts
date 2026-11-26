import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

/**
 * A hash of a picture rather than of its file, for the brand asset check (T11, ENG-345). A PNG is hashed by its size
 * and decoded RGBA pixels (16-bit samples by their high byte), so another encoding or other metadata gives the same
 * hash. A WebP cannot be decoded without a new dependency, so only its compressed picture data is hashed: that holds
 * through a change of metadata, not through another encoding. An animated PNG is refused as unreadable, since the hash
 * would see its first frame only.
 */

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
/** Far above any asset, and small enough that a made-up size cannot take the memory. */
const MAX_PIXELS = 64 * 1024 * 1024;
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Readonly<Record<number, readonly number[]>> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};
const WEBP_PICTURE = new Set(["VP8 ", "VP8L", "ALPH", "ANMF"]);

function unreadable(why: string): never {
  throw new Error(`The image cannot be read: ${why}.`);
}

function pngChunks(file: Buffer): Map<string, Buffer> {
  const chunks = new Map<string, Buffer[]>();
  for (let offset = PNG_SIGNATURE.length; ; ) {
    if (offset + 12 > file.length) unreadable("the PNG ends early");
    const length = file.readUInt32BE(offset);
    if (offset + 12 + length > file.length) unreadable("a PNG chunk ends early");
    const type = file.toString("latin1", offset + 4, offset + 8);
    if (type === "IEND") break;
    chunks.set(type, [...(chunks.get(type) ?? []), file.subarray(offset + 8, offset + 8 + length)]);
    offset += 12 + length;
  }
  return new Map(Array.from(chunks, ([type, parts]) => [type, Buffer.concat(parts)]));
}

/** What a PNG row filter added to a byte, from the bytes to its left, above and above left. */
function predicted(filter: number, left: number, up: number, upLeft: number): number {
  if (filter === 0) return 0;
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  if (filter !== 4) unreadable(`unknown PNG filter ${filter}`);
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}

function decodePng(file: Buffer): { width: number; height: number; rgba: Buffer } {
  const chunks = pngChunks(file);
  if (chunks.has("acTL")) unreadable("an animated PNG is not supported");
  const header = chunks.get("IHDR");
  if (header?.length !== 13) unreadable("no PNG header");
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const [depth = 0, colorType = 0, compression, filtering, interlace] = header.subarray(8);
  const channels = CHANNELS[colorType];
  if (channels === undefined || !DEPTHS[colorType]?.includes(depth)) unreadable("unknown PNG colour type or depth");
  if (compression !== 0 || filtering !== 0 || interlace !== 0) unreadable("interlaced or unknown PNG");
  if (width === 0 || height === 0 || width * height > MAX_PIXELS) unreadable("PNG size");

  const stride = Math.ceil((width * channels * depth) / 8);
  const compressed = chunks.get("IDAT") ?? unreadable("no PNG data");
  let rows: Buffer;
  try {
    rows = inflateSync(compressed, { maxOutputLength: (stride + 1) * height });
  } catch {
    unreadable("broken or oversized PNG data");
  }
  if (rows.length !== (stride + 1) * height) unreadable("PNG data of the wrong length");

  const step = Math.max(1, (channels * depth) >> 3);
  const lines = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = rows[y * (stride + 1)] ?? 0;
    const line = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= step ? (lines[line + x - step] ?? 0) : 0;
      const up = y > 0 ? (lines[line - stride + x] ?? 0) : 0;
      const upLeft = x >= step && y > 0 ? (lines[line - stride + x - step] ?? 0) : 0;
      lines[line + x] = ((rows[y * (stride + 1) + 1 + x] ?? 0) + predicted(filter, left, up, upLeft)) & 255;
    }
  }

  // Most assets are stored exactly as the pixels that the hash reads.
  if (colorType === 6 && depth === 8) return { width, height, rgba: lines };

  const sample = (y: number, index: number): number => {
    if (depth === 8) return lines[y * stride + index] ?? 0;
    if (depth === 16) return lines.readUInt16BE(y * stride + index * 2);
    const bit = index * depth;
    return ((lines[y * stride + (bit >> 3)] ?? 0) >> (8 - depth - (bit % 8))) & ((1 << depth) - 1);
  };
  const toByte = (value: number): number => (depth === 16 ? value >> 8 : value * (255 / ((1 << depth) - 1)));
  const palette = chunks.get("PLTE");
  const transparency = chunks.get("tRNS");
  const clear =
    transparency && (colorType === 0 || colorType === 2)
      ? Array.from({ length: channels }, (_, channel) => transparency.readUInt16BE(channel * 2))
      : null;

  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const raw = Array.from({ length: channels }, (_, channel) => sample(y, x * channels + channel));
      const [first = 0] = raw;
      let pixel: number[];
      if (colorType === 3) {
        if (!palette || first * 3 + 3 > palette.length) unreadable("a palette index with no colour");
        pixel = [...palette.subarray(first * 3, first * 3 + 3), transparency?.[first] ?? 255];
      } else {
        const [red = 0, second = 0, third = 0, fourth = 0] = raw.map(toByte);
        const alpha = clear?.every((value, channel) => value === raw[channel]) ? 0 : 255;
        if (colorType === 0) pixel = [red, red, red, alpha];
        else if (colorType === 4) pixel = [red, red, red, second];
        else if (colorType === 2) pixel = [red, second, third, alpha];
        else pixel = [red, second, third, fourth];
      }
      rgba.set(pixel, (y * width + x) * 4);
    }
  return { width, height, rgba };
}

function webpPicture(file: Buffer): Buffer {
  const parts: Buffer[] = [];
  for (let offset = 12; offset < file.length; ) {
    if (offset + 8 > file.length) unreadable("the WebP ends early");
    const length = file.readUInt32LE(offset + 4);
    if (offset + 8 + length > file.length) unreadable("a WebP chunk ends early");
    // The type and the length go in too, so that one picture's parts cannot pass for another's.
    if (WEBP_PICTURE.has(file.toString("latin1", offset, offset + 4)))
      parts.push(file.subarray(offset, offset + 8 + length));
    offset += 8 + length + (length % 2);
  }
  if (parts.every((part) => part.toString("latin1", 0, 4) === "ALPH")) unreadable("a WebP with no picture data");
  return Buffer.concat(parts);
}

/** The picture hash of a PNG or WebP file, or null for any other file. Throws for one that cannot be read. */
export function imageHash(file: Buffer): string | null {
  if (file.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    const { width, height, rgba } = decodePng(file);
    return createHash("sha256").update(`png-rgba ${width}x${height}\n`).update(rgba).digest("hex");
  }
  if (file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WEBP")
    return createHash("sha256").update("webp-picture\n").update(webpPicture(file)).digest("hex");
  return null;
}
