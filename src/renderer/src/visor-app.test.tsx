import { AVATAR_COLOR_CHOICES, VISOR_HUE_COLORS, visorProfile } from "@openbot/brand/visor-avatar";
import { isAvatarColor } from "@openbot/contracts/ipc";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { randomAvatarFace, seedForAvatarFace } from "@openbot/ui/features/agents/avatar-face";
import { FIRST_AGENT_AVATAR_SEEDS } from "@openbot/ui/features/agents/FirstAgentSetup";
import { solidBubbleTakesDarkText } from "@openbot/ui/features/conversation/own-bubble";
import { render } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";

/** T11 (11e, BRAND-2): what the app decides about Visor avatars, as data. */

const faceOf = (seed: string) => {
  const { shape, accessory, expression } = visorProfile(seed, null);
  return [shape, accessory, expression];
};

describe("the first agent's faces", () => {
  it("are the handoff's twelve", () => {
    expect(FIRST_AGENT_AVATAR_SEEDS.map(faceOf)).toEqual([
      ["circle", "antenna", "attentif"],
      ["tile", "pins", "curieux"],
      ["shield", "none", "neutre"],
      ["hex", "crest", "surpris"],
      ["pill", "bolts", "attentif"],
      ["bubble", "none", "curieux"],
      ["arch", "antenna", "neutre"],
      ["oct", "pins", "attentif"],
      ["circle", "crest", "curieux"],
      ["bubble", "bolts", "surpris"],
      ["tile", "antenna", "neutre"],
      ["arch", "pins", "curieux"],
    ]);
    expect(new Set(FIRST_AGENT_AVATAR_SEEDS).size).toBe(12);
  });
});

describe("the avatar picker", () => {
  const own = visorProfile("agent-1", null);

  it("saves the agent's own id for its own face, and a seed that draws the chosen face otherwise", () => {
    const face = { shape: own.shape, accessory: own.accessory, expression: own.expression };
    expect(seedForAvatarFace("agent-1", face)).toBe("agent-1");
    for (const change of [
      { shape: own.shape === "hex" ? ("oct" as const) : ("hex" as const) },
      { accessory: own.accessory === "crest" ? ("pins" as const) : ("crest" as const) },
      { expression: own.expression === "fier" ? ("blase" as const) : ("fier" as const) },
    ]) {
      const chosen = { ...face, ...change };
      const seed = seedForAvatarFace("agent-1", chosen);
      expect(seed).not.toBe("agent-1");
      expect(faceOf(seed)).toEqual([chosen.shape, chosen.accessory, chosen.expression]);
    }
  });

  it("shuffles to another shape, another accessory and another expression", () => {
    const face = { shape: own.shape, accessory: own.accessory, expression: own.expression };
    for (const random of [() => 0, () => 0.5, () => 0.999]) {
      const next = randomAvatarFace(face, random);
      expect(next.shape).not.toBe(face.shape);
      expect(next.accessory).not.toBe(face.accessory);
      expect(next.expression).not.toBe(face.expression);
    }
  });
});

describe("the text on a solid bubble of the agent's colour", () => {
  const channel = (value: number) =>
    value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4;
  const luminance = (hex: string) =>
    [1, 3, 5]
      .map((at) => channel(Number.parseInt(hex.slice(at, at + 2), 16)))
      .reduce((sum, value, index) => sum + value * ([0.2126, 0.7152, 0.0722][index] ?? 0), 0);
  const contrast = (a: string, b: string) =>
    (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
  /** The dark text is `--openbot-paper-text`. */
  const DARK = "#141414";

  it("is the one that reads better, and reads at 4.5:1 or more on all 17 colours", () => {
    const white: string[] = [];
    for (const choice of AVATAR_COLOR_CHOICES) {
      if (!isAvatarColor(choice.swatch)) throw new Error(`Not a colour: ${choice.swatch}`);
      const dark = solidBubbleTakesDarkText(choice.swatch);
      if (!dark) white.push(choice.swatch);
      expect(contrast(dark ? DARK : "#ffffff", choice.swatch), choice.swatch).toBeGreaterThanOrEqual(5.27);
    }
    // The handoff's table: only navy, wine and brown keep white text.
    expect(white.sort()).toEqual(["#34479c", "#8b5e3c", "#a8324e"]);
    for (const hue of [0, 245, 280] as const) {
      const color = VISOR_HUE_COLORS[hue];
      expect(isAvatarColor(color) && solidBubbleTakesDarkText(color), color).toBe(true);
    }
  });
});

describe("two avatars on one page", () => {
  it("declare their own clip ids, and each points to its own", () => {
    // The same agent twice, at work, so that both clip to the head and to the screen.
    const view = render(() => (
      <>
        <AgentAvatar seed="agent-a" hue={215} mood="working" />
        <AgentAvatar seed="agent-a" hue={215} mood="working" />
      </>
    ));
    const pictures = [...view.container.getElementsByTagName("svg")].map((picture) => {
      const all = [...picture.getElementsByTagName("*")];
      return {
        declared: all.flatMap((element) => element.getAttribute("id") ?? []).sort(),
        referenced: [
          ...new Set(
            all.flatMap((element) => /^url\(#(.*)\)$/u.exec(element.getAttribute("clip-path") ?? "")?.[1] ?? []),
          ),
        ].sort(),
      };
    });
    expect(pictures).toHaveLength(2);
    for (const picture of pictures) {
      expect(picture.declared).toHaveLength(2);
      expect(picture.referenced).toEqual(picture.declared);
    }
    expect(new Set(pictures.flatMap((picture) => picture.declared)).size).toBe(4);
  });
});
