import {
  contrastRatio,
  serverAppearanceChoice,
  serverMonogram,
  serverTileInk,
  serverTileLook,
} from "@openbot/brand/server-tile";
import {
  SERVER_APPEARANCE_SHAPES,
  type ServerAppearance,
  serverAppearanceOrNull,
} from "@openbot/contracts/team-protocol/host-appearance-v1";
import { describe, expect, it } from "vitest";

/**
 * T11 (11c): the server tile replaces the plush server picture. It is flat: the saved colour with the more readable of
 * a white or black monogram, or the neutral automatic tile. The saved shape is kept in the protocol and not shown.
 */

/** Every fill of the handoff's `contrast.json` with the ink and ratio that it names. */
const SWATCHES = [
  ["#e86d62", "dark", 6.79],
  ["#f8963a", "dark", 9.41],
  ["#e0d235", "dark", 13.44],
  ["#84e361", "dark", 13.14],
  ["#47c77d", "dark", 9.73],
  ["#0cc1d0", "dark", 9.55],
  ["#5e9efd", "dark", 7.79],
  ["#6c80f2", "dark", 6.01],
  ["#b66ae7", "dark", 6.2],
  ["#e173b3", "dark", 7.3],
  ["#f27ba5", "dark", 8.15],
  ["#38bdf8", "dark", 9.8],
  ["#34479c", "light", 8.31],
  ["#a8324e", "light", 6.5],
  ["#8b5e3c", "light", 5.58],
  ["#d6b98c", "dark", 11.18],
  ["#a3a3a3", "dark", 8.33],
  ["#e8483f", "dark", 5.43],
  ["#f08a24", "dark", 8.37],
  ["#f0b429", "dark", 11.27],
  ["#8ece34", "dark", 11.03],
  ["#3ecf8e", "dark", 10.52],
  ["#2fbfa0", "dark", 9.08],
  ["#3b93f0", "dark", 6.62],
  ["#5d67ee", "dark", 4.64],
  ["#8b5cf6", "dark", 4.96],
  ["#e152b0", "dark", 6.04],
] as const;

describe("the tile's ink", () => {
  it("is the handoff's ink for each of its fills, with the ratio it names", () => {
    for (const [fill, ink, ratio] of SWATCHES) {
      expect(serverTileInk(fill), fill).toBe(ink);
      expect(contrastRatio(ink === "light" ? "#ffffff" : "#000000", fill), fill).toBeCloseTo(ratio, 1);
    }
  });

  it("passes text contrast on every colour that can be saved", () => {
    // Every colour on a coarse grid of the cube, and its neighbourhood where the two inks are closest.
    const hex = (value: number) => value.toString(16).padStart(2, "0");
    let lowest = Number.POSITIVE_INFINITY;
    for (let red = 0; red < 256; red += 15)
      for (let green = 0; green < 256; green += 15)
        for (let blue = 0; blue < 256; blue += 15) {
          const fill = `#${hex(red)}${hex(green)}${hex(blue)}`;
          const ink = serverTileInk(fill) === "light" ? "#ffffff" : "#000000";
          lowest = Math.min(lowest, contrastRatio(ink, fill));
        }
    expect(lowest).toBeGreaterThanOrEqual(4.5);
  });

  it("refuses what is not a colour", () => {
    for (const bad of ["#fff", "red", "#gggggg", ""]) expect(() => contrastRatio(bad, "#000000"), bad).toThrow();
  });
});

describe("the tile's look", () => {
  it("is automatic without a colour, whatever shape was saved", () => {
    const records: readonly (ServerAppearance | null | undefined)[] = [
      null,
      undefined,
      { shape: "squircle", color: null },
      { shape: "hexagone", color: null },
      // Typed as a colour, and not one.
      { shape: "squircle", color: "#12" },
    ];
    for (const appearance of records)
      expect(serverTileLook(appearance), JSON.stringify(appearance)).toEqual({ kind: "automatic" });
  });

  it("takes the saved colour with its ink, and ignores the saved shape", () => {
    expect(serverTileLook({ shape: "triangle", color: "#34479C" })).toEqual({
      kind: "colored",
      fill: "#34479c",
      ink: "light",
    });
  });
});

describe("the tile's monogram", () => {
  it("is the first letter or digit of the name, upper-cased for the language", () => {
    expect(serverMonogram("studio mac")).toBe("S");
    expect(serverMonogram("  🚀 (build) 2")).toBe("B");
    expect(serverMonogram("42 servers")).toBe("4");
    expect(serverMonogram("éclair")).toBe("É");
    expect(serverMonogram("éclair")).toBe("É");
    expect(serverMonogram("istanbul", "tr")).toBe("İ");
    expect(serverMonogram("istanbul", "en")).toBe("I");
    expect(serverMonogram("東京")).toBe("東");
    expect(serverMonogram("مكتب")).toBe("م");
  });

  it("is nothing for a name without a letter or digit, so the tile shows the server icon", () => {
    for (const name of [null, undefined, "", "   ", "🚀✨", "--- !"])
      expect(serverMonogram(name), String(name)).toBeNull();
  });
});

describe("what the picker saves", () => {
  it("changes the colour only, so a saved shape stays, also for the automatic colour", () => {
    for (const shape of SERVER_APPEARANCE_SHAPES) {
      const saved: ServerAppearance = { shape, color: "#34479c" };
      expect(serverAppearanceChoice("#e0d235", saved), shape).toEqual({ shape, color: "#e0d235" });
      // What the protocol reads back from the automatic choice still has the shape; nothing saved means squircle.
      expect(serverAppearanceOrNull(serverAppearanceChoice(null, saved))?.shape ?? "squircle", shape).toBe(shape);
    }
    expect(serverAppearanceChoice(null, { shape: "triangle", color: "#34479c" })).toEqual({
      shape: "triangle",
      color: null,
    });
  });

  it("takes the squircle where no shape was saved, and saves nothing for an automatic squircle", () => {
    for (const none of [null, undefined]) {
      expect(serverAppearanceChoice("#34479c", none)).toEqual({ shape: "squircle", color: "#34479c" });
      expect(serverAppearanceChoice(null, none)).toBeNull();
    }
    expect(serverAppearanceChoice(null, { shape: "squircle", color: "#34479c" })).toBeNull();
  });
});
