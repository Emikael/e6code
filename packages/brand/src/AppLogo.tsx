import { createEffect, createSignal, flush, onCleanup, onSettled } from "solid-js";
import { AMBIENT_MOTION_PAUSED_ATTRIBUTE } from "./ambient-motion";
import { APP_LOGO_BODY_PATH, APP_LOGO_CORNER, APP_LOGO_EYE, APP_LOGO_SIZE } from "./app-logo-shape";

export type AppLogoAnimation = "none" | "blink" | "look-around" | "surprised";
export type AppLogoVariant = "production" | "dev" | "preview";

export type AppLogoProps = {
  variant: AppLogoVariant;
  animation?: AppLogoAnimation;
  pointerArea?: HTMLElement | undefined;
  class?: string;
} & (
  | { interactive?: false; label?: undefined }
  /** An interactive logo is a button, so its caller gives it a name in the reader's language. */
  | { interactive: true; label: string }
);

/** How far the iris follows the pointer, in percent of the tile. */
const EYE_RANGE = { x: 4.2, y: 3.6 };
const BLINK_PERIOD = 4_800;
const BLINK_DURATION = 192;
const FIRST_BLINK_DELAY = 2_112;

export function AppLogo(props: AppLogoProps) {
  const [clickReaction, setClickReaction] = createSignal(false);
  const [easterEgg, setEasterEgg] = createSignal(false);
  const [blinking, setBlinking] = createSignal(false);
  const [offscreen, setOffscreen] = createSignal(false);
  const className = () => ["app-logo", props.class].filter(Boolean).join(" ");
  const animation = () => props.animation ?? "none";
  let clickReactionTimer: number | undefined;
  let easterEggTimer: number | undefined;
  let logoElement: SVGSVGElement | undefined;
  let rapidClicks: number[] = [];
  // The signal marks the logo for the CSS; the blink timer reads this copy.
  let hidden = false;

  function shouldReduceMotion(): boolean {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  }

  /** The rest pose is in the CSS, so removing the properties brings the iris back to it. */
  function resetEyePosition(): void {
    logoElement?.style.removeProperty("--app-logo-eye-x");
    logoElement?.style.removeProperty("--app-logo-eye-y");
  }

  function lookAt(event: PointerEvent, area: Element): void {
    if (!props.interactive && !props.pointerArea) return;
    if (shouldReduceMotion()) return;
    if (event.pointerType && event.pointerType !== "mouse") return;
    const logo = logoElement?.getBoundingClientRect();
    if (!logo) return;
    const bounds = area.getBoundingClientRect();
    const centerX = logo.left + logo.width / 2;
    const centerY = logo.top + logo.height / 2;
    const reachX = Math.max(centerX - bounds.left, bounds.right - centerX);
    const reachY = Math.max(centerY - bounds.top, bounds.bottom - centerY);
    let x = (event.clientX - centerX) / reachX;
    let y = (event.clientY - centerY) / reachY;
    // The socket is round, so the direction is held inside the unit circle.
    const distance = Math.hypot(x, y);
    if (distance > 1) {
      x /= distance;
      y /= distance;
    }
    logoElement?.style.setProperty("--app-logo-eye-x", `${x * EYE_RANGE.x}%`);
    logoElement?.style.setProperty("--app-logo-eye-y", `${y * EYE_RANGE.y}%`);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!props.pointerArea && logoElement) lookAt(event, logoElement);
  }

  function handlePointerLeave(): void {
    if (!props.pointerArea) resetEyePosition();
  }

  function triggerClickReaction(): void {
    if (!props.interactive || shouldReduceMotion()) return;
    window.clearTimeout(clickReactionTimer);
    flush(() => setClickReaction(false));
    void logoElement?.getBoundingClientRect();
    flush(() => setClickReaction(true));
    clickReactionTimer = window.setTimeout(() => setClickReaction(false), 360);
  }

  function registerRapidClick(): void {
    if (!props.interactive || shouldReduceMotion()) return;
    const now = performance.now();
    rapidClicks = [...rapidClicks.filter((time) => now - time < 900), now];
    if (rapidClicks.length < 5) return;

    rapidClicks = [];
    window.clearTimeout(easterEggTimer);
    flush(() => setEasterEgg(false));
    void logoElement?.getBoundingClientRect();
    flush(() => setEasterEgg(true));
    easterEggTimer = window.setTimeout(() => setEasterEgg(false), 1200);
  }

  function handleClick(): void {
    triggerClickReaction();
    registerRapidClick();
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    triggerClickReaction();
  }

  createEffect(
    () => props.pointerArea,
    (area) => {
      if (!area) return;
      const handleAreaPointerMove = (event: PointerEvent) => lookAt(event, area);
      const handleAreaClick = (event: MouseEvent) => {
        if (event.target instanceof Node && logoElement?.contains(event.target)) return;
        handleClick();
      };
      area.addEventListener("pointermove", handleAreaPointerMove);
      area.addEventListener("pointerleave", resetEyePosition);
      area.addEventListener("click", handleAreaClick);
      return () => {
        area.removeEventListener("pointermove", handleAreaPointerMove);
        area.removeEventListener("pointerleave", resetEyePosition);
        area.removeEventListener("click", handleAreaClick);
      };
    },
  );

  // A local observer: this package cannot use the interface package's on-screen helper.
  onSettled(() => {
    if (!logoElement || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      const latest = entries.at(-1);
      if (!latest) return;
      hidden = !latest.isIntersecting;
      setOffscreen(hidden);
    });
    observer.observe(logoElement);
    return () => observer.disconnect();
  });

  createEffect(
    () => animation() === "blink",
    (blinks) => {
      if (!blinks) return;
      let blinkEndTimer: number | undefined;
      let blinkInterval: number | undefined;
      const blink = () => {
        if (hidden || shouldReduceMotion()) return;
        if (document.documentElement.hasAttribute(AMBIENT_MOTION_PAUSED_ATTRIBUTE)) return;
        setBlinking(true);
        blinkEndTimer = window.setTimeout(() => setBlinking(false), BLINK_DURATION);
      };
      const firstBlinkTimer = window.setTimeout(() => {
        blink();
        blinkInterval = window.setInterval(blink, BLINK_PERIOD);
      }, FIRST_BLINK_DELAY);
      return () => {
        window.clearTimeout(firstBlinkTimer);
        window.clearInterval(blinkInterval);
        window.clearTimeout(blinkEndTimer);
        setBlinking(false);
      };
    },
  );

  onCleanup(() => {
    globalThis.clearTimeout(clickReactionTimer);
    globalThis.clearTimeout(easterEggTimer);
  });

  return (
    <svg
      ref={(element) => (logoElement = element)}
      class={className()}
      data-animation={animation()}
      data-blink={blinking() ? "" : undefined}
      data-click-reaction={clickReaction() ? "wink" : undefined}
      data-easter-egg={easterEgg() ? "party" : undefined}
      data-interactive={props.interactive ? "true" : undefined}
      data-offscreen={offscreen() ? "" : undefined}
      data-variant={props.variant}
      viewBox={`0 0 ${APP_LOGO_SIZE} ${APP_LOGO_SIZE}`}
      aria-hidden={props.interactive ? undefined : "true"}
      aria-label={props.interactive ? props.label : undefined}
      role={props.interactive ? "button" : undefined}
      tabindex={props.interactive ? 0 : undefined}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onPointerLeave={handlePointerLeave}
      onPointerMove={handlePointerMove}
    >
      <rect
        class="app-logo-background"
        width={APP_LOGO_SIZE}
        height={APP_LOGO_SIZE}
        rx={APP_LOGO_CORNER}
        ry={APP_LOGO_CORNER}
      />
      {/* Each group owns one kind of transform, so no two animations write the same one. */}
      <g class="app-logo-mark">
        <path class="app-logo-body" d={APP_LOGO_BODY_PATH} />
        <g class="app-logo-eye-motion">
          <g class="app-logo-eye">
            <circle class="app-logo-sclera" cx={APP_LOGO_EYE.cx} cy={APP_LOGO_EYE.cy} r={APP_LOGO_EYE.sclera} />
            <g class="app-logo-iris-motion">
              <g class="app-logo-iris">
                <circle class="app-logo-iris-fill" cx={APP_LOGO_EYE.cx} cy={APP_LOGO_EYE.cy} r={APP_LOGO_EYE.iris} />
                <circle class="app-logo-pupil" cx={APP_LOGO_EYE.cx} cy={APP_LOGO_EYE.cy} r={APP_LOGO_EYE.pupil} />
                <circle
                  class="app-logo-glint"
                  cx={APP_LOGO_EYE.cx + APP_LOGO_EYE.glint.dx}
                  cy={APP_LOGO_EYE.cy + APP_LOGO_EYE.glint.dy}
                  r={APP_LOGO_EYE.glint.r}
                />
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
