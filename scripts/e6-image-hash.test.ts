import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { imageHash } from "./e6-image-hash";

/**
 * T11 (BRAND-1): old art is also found by its picture, so that a copy with changed metadata or another lossless
 * encoding does not pass. A PNG is compared by its decoded RGBA pixels, a WebP by its compressed picture data.
 */

const chunk = (type: string, data: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, check]);
};

interface PngShape {
  width?: number;
  height?: number;
  depth?: number;
  colorType?: number;
  interlace?: number;
  /** The scanlines, each one starting with its filter byte. */
  rows: number[][];
  palette?: number[];
  transparency?: number[];
  level?: number;
  extra?: Buffer[];
}

function png(shape: PngShape): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(shape.width ?? 2, 0);
  header.writeUInt32BE(shape.height ?? 2, 4);
  header.set([shape.depth ?? 8, shape.colorType ?? 6, 0, 0, shape.interlace ?? 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    ...(shape.extra ?? []),
    ...(shape.palette ? [chunk("PLTE", Buffer.from(shape.palette))] : []),
    ...(shape.transparency ? [chunk("tRNS", Buffer.from(shape.transparency))] : []),
    chunk("IDAT", deflateSync(Buffer.from(shape.rows.flat()), { level: shape.level ?? 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Red, half-clear green, blue and clear black, unfiltered. */
const PIXELS = [
  [0, 255, 0, 0, 255, 0, 255, 0, 128],
  [0, 0, 0, 255, 255, 0, 0, 0, 0],
];
const rgbaHash = createHash("sha256")
  .update("png-rgba 2x2\n")
  .update(Buffer.from([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 0, 0, 0, 0]))
  .digest("hex");

describe("a PNG's picture hash", () => {
  const plain = png({ rows: PIXELS });

  it("is the hash of its size and decoded RGBA pixels", () => {
    expect(imageHash(plain)).toBe(rgbaHash);
  });

  it("stays when only the metadata, the compression or the row filters change", () => {
    const others = {
      metadata: png({
        rows: PIXELS,
        extra: [chunk("tEXt", Buffer.from("Comment\0changed")), chunk("iCCP", Buffer.from("p\0\0x"))],
      }),
      compression: png({ rows: PIXELS, level: 0 }),
      // The same pixels with the Sub filter on the first row and the Up filter on the second.
      filters: png({
        rows: [
          [1, 255, 0, 0, 255, 1, 255, 0, 129],
          [2, 1, 0, 255, 0, 0, 1, 0, 128],
        ],
      }),
    };
    for (const [name, other] of Object.entries(others)) {
      expect(other.equals(plain), name).toBe(false);
      expect(imageHash(other), name).toBe(rgbaHash);
    }
  });

  it("is the same for every way that PNG stores these pixels", () => {
    const palette = png({
      colorType: 3,
      depth: 2,
      palette: [255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0],
      transparency: [255, 128, 255, 0],
      rows: [
        [0, 0b00_01_0000],
        [0, 0b10_11_0000],
      ],
    });
    const sixteen = png({
      depth: 16,
      rows: PIXELS.map(([filter = 0, ...samples]) => [filter, ...samples.flatMap((value) => [value, value])]),
    });
    expect(imageHash(palette)).toBe(rgbaHash);
    expect(imageHash(sixteen)).toBe(rgbaHash);
  });

  it("reads RGB, grey and grey with alpha, with a transparent colour where there is one", () => {
    const rgba = (pixels: number[]) =>
      createHash("sha256").update("png-rgba 2x1\n").update(Buffer.from(pixels)).digest("hex");
    expect(imageHash(png({ height: 1, colorType: 2, rows: [[0, 9, 9, 9, 1, 2, 3]] }))).toBe(
      rgba([9, 9, 9, 255, 1, 2, 3, 255]),
    );
    expect(
      imageHash(png({ height: 1, colorType: 2, transparency: [0, 9, 0, 9, 0, 9], rows: [[0, 9, 9, 9, 1, 2, 3]] })),
    ).toBe(rgba([9, 9, 9, 0, 1, 2, 3, 255]));
    expect(imageHash(png({ height: 1, colorType: 0, transparency: [0, 7], rows: [[0, 7, 200]] }))).toBe(
      rgba([7, 7, 7, 0, 200, 200, 200, 255]),
    );
    expect(imageHash(png({ height: 1, colorType: 4, rows: [[0, 7, 50, 200, 255]] }))).toBe(
      rgba([7, 7, 7, 50, 200, 200, 200, 255]),
    );
    // One bit per pixel is black or white.
    expect(imageHash(png({ height: 1, colorType: 0, depth: 1, rows: [[0, 0b01_000000]] }))).toBe(
      rgba([0, 0, 0, 255, 255, 255, 255, 255]),
    );
  });

  it("tells apart another pixel and another shape of the same bytes", () => {
    const other = png({ rows: [PIXELS[0] ?? [], [0, 0, 0, 254, 255, 0, 0, 0, 0]] });
    const tall = png({
      width: 1,
      height: 4,
      rows: [
        [0, 255, 0, 0, 255],
        [0, 0, 255, 0, 128],
        [0, 0, 0, 255, 255],
        [0, 0, 0, 0, 0],
      ],
    });
    expect(new Set([plain, other, tall].map(imageHash)).size).toBe(3);
  });

  it("refuses an animated PNG, whose other frames the hash would not see", () => {
    const control = (sequence: number) => {
      const data = Buffer.alloc(26);
      data.writeUInt32BE(sequence, 0);
      data.writeUInt32BE(2, 4);
      data.writeUInt32BE(2, 8);
      return chunk("fcTL", data);
    };
    const second = deflateSync(Buffer.from(PIXELS.flat()));
    // A blank first frame, and the picture as the second one.
    const blank = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const still = png({
      rows: [blank, blank],
      extra: [chunk("acTL", Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])), control(0)],
    });
    const animated = Buffer.concat([
      still.subarray(0, still.length - 12),
      control(1),
      chunk("fdAT", Buffer.concat([Buffer.from([0, 0, 0, 2]), second])),
      still.subarray(still.length - 12),
    ]);
    expect(() => imageHash(animated)).toThrow(/cannot be read: an animated PNG/u);
    // One frame, or the animation chunk alone, is refused the same way.
    expect(() => imageHash(still)).toThrow(/animated/u);
  });

  it("refuses a PNG that it cannot read, so that none passes unread", () => {
    const unreadable = {
      interlaced: png({ rows: PIXELS, interlace: 1 }),
      cut: plain.subarray(0, 40),
      short: png({ rows: [PIXELS[0] ?? []] }),
      long: png({ rows: [...PIXELS, ...PIXELS] }),
      "unknown colour type": png({ rows: PIXELS, colorType: 5 }),
      "unknown filter": png({ rows: [[9, ...(PIXELS[0] ?? []).slice(1)], PIXELS[1] ?? []] }),
      "palette index without a colour": png({
        colorType: 3,
        palette: [1, 2, 3],
        rows: [
          [0, 0, 1],
          [0, 0, 0],
        ],
      }),
      huge: png({ width: 100_000, height: 100_000, rows: PIXELS }),
    };
    for (const [name, bytes] of Object.entries(unreadable))
      expect(() => imageHash(bytes), name).toThrow(/cannot be read/u);
  });
});

const riff = (...chunks: [string, Buffer][]) => {
  const body = Buffer.concat(
    chunks.map(([type, data]) => {
      const length = Buffer.alloc(4);
      length.writeUInt32LE(data.length);
      return Buffer.concat([Buffer.from(type, "latin1"), length, data, Buffer.alloc(data.length % 2)]);
    }),
  );
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length + 4);
  return Buffer.concat([Buffer.from("RIFF"), size, Buffer.from("WEBP"), body]);
};

describe("a WebP's picture hash", () => {
  const frame: [string, Buffer] = ["VP8 ", Buffer.from("a lossy frame")];
  const alpha: [string, Buffer] = ["ALPH", Buffer.from("its alpha")];
  const header: [string, Buffer] = ["VP8X", Buffer.alloc(10, 1)];
  const plain = riff(header, alpha, frame);

  it("stays when only the container or the metadata change", () => {
    const tagged = riff(
      ["VP8X", Buffer.alloc(10, 2)],
      ["ICCP", Buffer.from("profile")],
      alpha,
      frame,
      ["EXIF", Buffer.from("exif")],
      ["XMP ", Buffer.from("<x/>")],
    );
    expect(tagged.equals(plain)).toBe(false);
    expect(imageHash(tagged)).toBe(imageHash(plain));
    expect(imageHash(riff(frame))).toBe(imageHash(riff(header, frame)));
  });

  it("changes with the picture data: frame, alpha, lossless data or animation frame", () => {
    const hashes = [
      plain,
      riff(header, alpha, ["VP8 ", Buffer.from("another frame")]),
      riff(header, ["ALPH", Buffer.from("other alpha")], frame),
      riff(header, frame),
      riff(["VP8L", Buffer.from("a lossy frame")]),
      riff(header, ["ANMF", Buffer.from("a lossy frame")]),
    ].map(imageHash);
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it("refuses a WebP with no picture data or a broken chunk", () => {
    expect(() => imageHash(riff(header))).toThrow(/cannot be read/u);
    expect(() => imageHash(plain.subarray(0, plain.length - 6))).toThrow(/cannot be read/u);
  });
});

describe("what is not a PNG or a WebP", () => {
  it("has no picture hash", () => {
    for (const other of ["", "<svg/>", "GIF89a", "RIFF\0\0\0\0WAVEfmt "])
      expect(imageHash(Buffer.from(other, "latin1")), other).toBeNull();
  });
});
