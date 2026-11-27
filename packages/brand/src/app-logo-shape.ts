// The Loop mark in the 240-unit AppLogo tile, from the Designer's handoff (T11). The iris is drawn at the eye centre;
// the rest pose and every motion move it with CSS.

export const APP_LOGO_SIZE = 240;
export const APP_LOGO_CORNER = 50;

/** The 6, one closed outline, filled with the logo's ink. */
export const APP_LOGO_BODY_PATH =
  "M60.48,139.2 A96,96 0 0 1 148.113,43.565 L150.958,76.081 A63.36,63.36 0 0 0 131.773,80.856 A59.52,59.52 0 1 1 60.48,139.2 Z";

/** Eye geometry: the sclera fills the 6's counter. */
export const APP_LOGO_EYE = {
  cx: 120,
  cy: 139.2,
  sclera: 26.88,
  iris: 16.128,
  pupil: 9.6,
  glint: { dx: -4.608, dy: -4.608, r: 2.88 },
} as const;

/** Where the iris rests, up and to the right of the eye centre, in viewBox units. `logo.css` holds it in percent. */
export const APP_LOGO_IRIS_REST = { dx: 4.608, dy: -4.224 } as const;

/** How far the iris may move from the eye centre, in viewBox units (sclera minus iris). */
export const APP_LOGO_IRIS_REACH = 10.752;

/** The 100-unit mark with the counter as a hole (even-odd): the source for the menu bar icon and 3D extrusion. */
export const LOOP_OUTLINE_WITH_COUNTER =
  "M19,60 A50,50 0 0 1 64.642,10.19 L66.124,27.126 A33,33 0 0 0 56.132,29.612 A31,31 0 1 1 19,60 Z M64,60 A14,14 0 1 0 36,60 A14,14 0 1 0 64,60 Z";
