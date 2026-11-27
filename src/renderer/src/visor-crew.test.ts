import { crewFace, VISOR_CREW } from "@openbot/brand/visor-crew";
import { CrewPile } from "@openbot/ui/features/account/crew-pile";
import { describe, expect, it } from "vitest";

/**
 * T11 (11e, BRAND-2): the startup splash's pile is six Visor faces. This is the handoff's table (leftover art §5): who
 * they are, what the pile measures of each, and which face each shows. The physics and timing are unchanged.
 */

const CREW = [
  ["indigo", "circle", "antenna", 245, "neutre", 0.53, 0.68, 0.68],
  ["orange", "tile", "pins", 30, "fier", 0.525, 0.7, 0.65],
  ["cyan", "hex", "none", 185, "curieux", 0.53, 0.68, 0.66],
  ["green", "pill", "bolts", 150, "timide", 0.54, 0.82, 0.54],
  ["pink", "arch", "crest", 320, "attentif", 0.535, 0.68, 0.65],
  ["yellow", "bubble", "pins", 55, "neutre", 0.52, 0.68, 0.64],
] as const;

describe("the splash's crew", () => {
  it("is the handoff's six", () => {
    expect(
      VISOR_CREW.map(({ id, shape, accessory, hue, restFace, cy, w, h }) => [
        id,
        shape,
        accessory,
        hue,
        restFace,
        cy,
        w,
        h,
      ]),
    ).toEqual(CREW);
  });

  it("is happy after happy, surprised while wide, and otherwise shows its rest face", () => {
    for (const member of VISOR_CREW) {
      expect(crewFace(member, undefined), member.id).toBe(member.restFace);
      expect(crewFace(member, { state: "idle", happy: false }), member.id).toBe(member.restFace);
      expect(crewFace(member, { state: "wide", happy: false }), member.id).toBe("surpris");
      for (const state of ["idle", "wide"] as const)
        expect(crewFace(member, { state, happy: true }), member.id).toBe("heureux");
    }
  });

  it("is who the pile drops, each with its own measurements", () => {
    const measured = new Map<string, readonly number[]>(CREW.map(([id, , , , , cy, w, h]) => [id, [cy, w, h]]));
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed += 1) {
      const pile = new CrewPile(seed, false, { width: 1440, height: 900 });
      for (const member of pile.crew) {
        expect([member.cy, member.w, member.h], member.id).toEqual(measured.get(member.character));
        seen.add(member.character);
      }
    }
    expect([...seen].sort()).toEqual([...measured.keys()].sort());
  });
});
