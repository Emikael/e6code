import { APP_LOGO_BODY_PATH, APP_LOGO_EYE, APP_LOGO_IRIS_REST } from "@openbot/brand/app-logo-shape";

// The Loop mark alone, still, for the recovery window: it must show when little else of the app works, so it needs no
// file and no script. The view box crops the 240-unit logo tile to the mark; the page's style gives the two colours.
const { cx, cy, sclera, iris, pupil, glint } = APP_LOGO_EYE;
const irisX = cx + APP_LOGO_IRIS_REST.dx;
const irisY = cy + APP_LOGO_IRIS_REST.dy;

export const RECOVERY_MARK_SVG = `<svg class="mark" viewBox="24 24 192 192" aria-hidden="true" focusable="false">
<path class="mark-ink" d="${APP_LOGO_BODY_PATH}"/>
<circle class="mark-sclera" cx="${cx}" cy="${cy}" r="${sclera}"/>
<circle class="mark-iris" cx="${irisX}" cy="${irisY}" r="${iris}"/>
<circle class="mark-ink" cx="${irisX}" cy="${irisY}" r="${pupil}"/>
<circle class="mark-glint" cx="${irisX + glint.dx}" cy="${irisY + glint.dy}" r="${glint.r}"/>
</svg>`;
