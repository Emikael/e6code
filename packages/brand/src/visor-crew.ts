/**
 * The startup splash's crew: six Visor faces in a pile (T11, leftover art §5). The metrics are the head path's box in
 * the picture's 100-unit view box, accessories left out, so that ears and antennae may overlap a neighbour a little.
 */
import type { AvatarHue } from "@openbot/contracts/ipc";
import { type FaceId, renderVisorSvg, type VisorAccessory, type VisorShape } from "./visor-avatar";

export type VisorCrewId = "indigo" | "orange" | "cyan" | "green" | "pink" | "yellow";

export interface VisorCrewMember {
  /** Also the avatar's seed, so nothing else depends on it. */
  id: VisorCrewId;
  shape: VisorShape;
  accessory: VisorAccessory;
  hue: AvatarHue;
  restFace: FaceId;
  /** Vertical centre of the head, as a share of the box: the transform origin. */
  cy: number;
  /** Head width and height, as a share of the box: the collision circle is 0.25 * (w + h) * size. */
  w: number;
  h: number;
}

export const VISOR_CREW = [
  { id: "indigo", shape: "circle", accessory: "antenna", hue: 245, restFace: "neutre", cy: 0.53, w: 0.68, h: 0.68 },
  { id: "orange", shape: "tile", accessory: "pins", hue: 30, restFace: "fier", cy: 0.525, w: 0.7, h: 0.65 },
  { id: "cyan", shape: "hex", accessory: "none", hue: 185, restFace: "curieux", cy: 0.53, w: 0.68, h: 0.66 },
  { id: "green", shape: "pill", accessory: "bolts", hue: 150, restFace: "timide", cy: 0.54, w: 0.82, h: 0.54 },
  { id: "pink", shape: "arch", accessory: "crest", hue: 320, restFace: "attentif", cy: 0.535, w: 0.68, h: 0.65 },
  { id: "yellow", shape: "bubble", accessory: "pins", hue: 55, restFace: "neutre", cy: 0.52, w: 0.68, h: 0.64 },
] as const satisfies readonly VisorCrewMember[];

/** The pile's two reactions: wide while falling or startled, happy when it hops out. */
export interface CrewFaceState {
  state: "idle" | "wide";
  happy: boolean;
}

export function crewFace(member: VisorCrewMember, face: CrewFaceState | undefined): FaceId {
  if (face?.happy) return "heureux";
  if (face?.state === "wide") return "surpris";
  return member.restFace;
}

/**
 * A still picture: no blink, breathing or hover, since the pile moves the box around it. `idPrefix` must be unique for
 * each picture on screen, or their clip paths collide.
 */
export function renderCrewSvg(
  member: VisorCrewMember,
  face: CrewFaceState | undefined,
  size: number,
  idPrefix: string,
): string {
  return renderVisorSvg({
    seed: `crew-${member.id}`,
    hue: member.hue,
    size,
    mood: "idle",
    face: crewFace(member, face),
    shape: member.shape,
    accessory: member.accessory,
    idPrefix,
  });
}
