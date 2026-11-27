import { isDeepStrictEqual } from "node:util";
import {
  AVATAR_COLOR_CHOICES,
  AVATAR_COLOR_PRESETS,
  renderVisorSvg,
  resolveVisor,
  VISOR_ACCESSORIES,
  VISOR_ACTIVITIES,
  VISOR_EXPRESSIONS,
  VISOR_HUE_COLORS,
  VISOR_SHAPES,
  visorHeadColor,
  visorParts,
  visorProfile,
  visorSeedForFace,
} from "@openbot/brand/visor-avatar";
import { AGENT_STEP_ACTIVITIES, AVATAR_HUES } from "@openbot/contracts/ipc";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import fixtures from "./visor-avatar.fixtures.json";

/**
 * T11 (11d, BRAND-2): the Visor avatar's data. The fixtures are the Designer's resolved choices for 19 identities in
 * 36 states at 64 and 16 px (a compact copy of the handoff's `fixtures/index.json`, which every golden SVG was drawn
 * from). The picture itself is compared with those SVGs once, outside the repository, since tests here assert no
 * markup.
 */

const Fixtures = Schema.Struct({
  identities: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      seed: Schema.String,
      hue: Schema.NullOr(Schema.Literals(AVATAR_HUES)),
      color: Schema.NullOr(Schema.String),
      profile: Schema.Record(Schema.String, Schema.String),
    }),
  ),
  /** What each state asks of the resolver, beyond the identity and the size. */
  states: Schema.Record(
    Schema.String,
    Schema.Struct({
      mood: Schema.optionalKey(
        Schema.Literals(["idle", "working", "connecting", "waiting", "failed", "responded", "asleep"]),
      ),
      activity: Schema.optionalKey(Schema.Literals(AGENT_STEP_ACTIVITIES)),
      face: Schema.optionalKey(Schema.Literals([...VISOR_EXPRESSIONS, "wink"])),
    }),
  ),
  rows: Schema.Array(
    Schema.Tuple([
      Schema.String,
      Schema.String,
      Schema.Number,
      Schema.String,
      Schema.NullOr(Schema.Array(Schema.String)),
      Schema.String,
      Schema.Number,
      Schema.Array(Schema.Number),
      Schema.Array(Schema.String),
      Schema.Number,
    ]),
  ),
});
const handoff = Schema.decodeUnknownSync(Fixtures)(fixtures);
const identities = new Map(handoff.identities.map((identity) => [identity.id, identity]));

describe("the resolved avatar", () => {
  it("is the handoff's for every identity, state and size: 1,368 of them", () => {
    const differing: string[] = [];
    for (const [id, state, size, face, eyes, mouth, cheek, look, extras, eyeScale] of handoff.rows) {
      const identity = identities.get(id);
      const asked = handoff.states[state];
      if (!identity || !asked) throw new Error(`The fixtures have no identity ${id} or state ${state}.`);
      const resolved = resolveVisor({
        seed: identity.seed,
        hue: identity.hue,
        color: identity.color,
        size,
        ...asked,
      });
      const small = size <= 24;
      const expected = { profile: identity.profile, small, face, eyes, mouth, cheek, look, extras, eyeScale };
      if (!isDeepStrictEqual(resolved, expected)) differing.push(`${id} ${state} ${size}`);
    }
    expect(handoff.rows).toHaveLength(1368);
    expect(differing).toEqual([]);
  });

  it("draws an activity for each of the app's step activities", () => {
    expect(Object.keys(VISOR_ACTIVITIES).sort()).toEqual([...AGENT_STEP_ACTIVITIES].sort());
  });
});

describe("the face picker", () => {
  const faces = VISOR_SHAPES.flatMap((shape) =>
    VISOR_ACCESSORIES.flatMap((accessory) => VISOR_EXPRESSIONS.map((expression) => ({ shape, accessory, expression }))),
  );

  it("reaches all 640 faces, and the seed it writes draws the chosen one", () => {
    expect(faces).toHaveLength(640);
    for (const agent of ["agent-7f3a", "first-bot"]) {
      const missed = faces.filter((face) => {
        const seed = visorSeedForFace(agent, face);
        const drawn = visorProfile(seed, null);
        return (
          !seed.startsWith(`${agent}:face:`) ||
          drawn.shape !== face.shape ||
          drawn.accessory !== face.accessory ||
          drawn.expression !== face.expression
        );
      });
      expect(missed, agent).toEqual([]);
    }
  });
});

describe("a colour from outside", () => {
  // An agent's colour can come from another computer, and the static avatar is built as SVG text.
  const hostile = ['"/><script>alert(1)</script><g fill="', "red", "#fff", "#12345g", "url(#x)", " #102030"];

  it("is used only when it is a #rrggbb colour; otherwise the hue or the seeded colour is", () => {
    for (const color of hostile) {
      expect(visorHeadColor("a", 215, color), color).toBe(VISOR_HUE_COLORS[215]);
      expect(visorProfile("a", null, color), color).toEqual(visorProfile("a", null));
      // One prefix for both, since each picture otherwise names its clip paths anew.
      const drawn = (given: string | null) =>
        renderVisorSvg({ seed: "a", hue: 215, color: given, size: 64, idPrefix: "p" });
      expect(drawn(color), color).toBe(drawn(null));
    }
  });
});

describe("the layers", () => {
  it("are the static picture's, so the app and the static avatar draw one geometry", () => {
    for (const mood of ["idle", "working", "connecting", "waiting", "failed", "responded", "asleep"] as const)
      for (const size of [16, 64]) {
        const resolved = resolveVisor({ seed: "layers", hue: 150, size, mood });
        const parts = visorParts(resolved, "p");
        const written = renderVisorSvg({ seed: "layers", hue: 150, size, mood, idPrefix: "p" });
        const inOrder = [
          parts.accessory,
          parts.head,
          parts.volume,
          parts.screen,
          parts.scan,
          ...(parts.eyes ?? []).map((eye) => eye.shapes),
          parts.dots,
          parts.cheeksAndMouth,
          parts.marks,
        ];
        let from = 0;
        for (const part of inOrder) {
          const at = written.indexOf(part, from);
          expect(at, `${mood} ${size}`).toBeGreaterThanOrEqual(0);
          from = at + part.length;
        }
        expect(parts.eyes === null, `${mood} ${size}`).toBe(mood === "connecting");
      }
  });
});

describe("the head colour", () => {
  it("is the chosen colour, else the chosen hue's, else a hue that the seed picks", () => {
    expect(visorHeadColor("a", 215, "#102030")).toBe("#102030");
    expect(visorHeadColor("a", 215)).toBe(VISOR_HUE_COLORS[215]);
    const seeded = new Set(Array.from({ length: 400 }, (_, index) => visorHeadColor(`agent-${index}`, null)));
    expect([...seeded].sort()).toEqual(AVATAR_HUES.map((hue) => VISOR_HUE_COLORS[hue]).sort());
  });

  it("gives each picker swatch the colour it draws", () => {
    expect(AVATAR_COLOR_CHOICES).toHaveLength(17);
    for (const choice of AVATAR_COLOR_CHOICES)
      expect(visorHeadColor("a", choice.hue, choice.color), choice.swatch).toBe(choice.swatch);
    expect(AVATAR_COLOR_CHOICES.flatMap((choice) => (choice.kind === "preset" ? [choice.swatch] : [])).sort()).toEqual(
      Object.values(AVATAR_COLOR_PRESETS).sort(),
    );
  });
});
