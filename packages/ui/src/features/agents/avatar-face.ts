import {
  VISOR_ACCESSORIES,
  VISOR_EXPRESSIONS,
  VISOR_SHAPES,
  type VisorAccessory,
  type VisorExpression,
  type VisorShape,
  visorProfile,
  visorSeedForFace,
} from "@openbot/brand/visor-avatar";

/** What the avatar picker chooses; an agent stores it as its avatar seed. */
export interface AvatarFace {
  shape: VisorShape;
  accessory: VisorAccessory;
  expression: VisorExpression;
}

/** The seed that draws this face for the agent: its own id for its own face, so that the choice reads as no choice. */
export function seedForAvatarFace(agentId: string, face: AvatarFace): string {
  const own = visorProfile(agentId, null);
  return own.shape === face.shape && own.accessory === face.accessory && own.expression === face.expression
    ? agentId
    : visorSeedForFace(agentId, face);
}

/** The shuffle button's face: another shape, another accessory and another expression. */
export function randomAvatarFace(current: AvatarFace, random: () => number = Math.random): AvatarFace {
  const other = <T>(items: readonly T[], taken: T): T => {
    const others = items.filter((item) => item !== taken);
    return others[Math.floor(random() * others.length)] ?? taken;
  };
  return {
    shape: other(VISOR_SHAPES, current.shape),
    accessory: other(VISOR_ACCESSORIES, current.accessory),
    expression: other(VISOR_EXPRESSIONS, current.expression),
  };
}
