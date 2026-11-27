/// <reference types="vite/client" />
/**
 * The page of scripts/e6-offscreen-motion-e2e.ts: the app's real logo and avatars with the renderer's real stylesheet,
 * in a list that scrolls, since the renderer's page does not scroll. tsconfig.web.json checks it, as it does the
 * interface that it draws.
 */
import "../../src/renderer/src/styles.css";
import "../../packages/brand/src/logo.css";
import { AppLogo } from "@openbot/brand/AppLogo";
import { AmbientMotion } from "@openbot/ui/ambient-motion";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { render } from "@solidjs/web";
import type { OffscreenItem } from "../e6-offscreen-motion";

declare global {
  interface Window {
    e6Offscreen?: { watch: (milliseconds: number) => Promise<OffscreenItem[]> };
  }
}

// The planted faults that show the check can fail. In this one nothing is ever told that it left the screen.
const plant = new URLSearchParams(location.search).get("plant");
if (plant === "never-off-screen")
  window.IntersectionObserver = class extends IntersectionObserver {
    override observe(): void {}
  };

const SELECTORS = [
  ["logo loop", ".e6-logo-loop"],
  ["logo blink", ".e6-logo-blink"],
  ["working avatar", ".e6-working"],
  ["blinking avatar", ".e6-blinking"],
  ["face-changing avatar", ".e6-faces"],
] as const satisfies readonly (readonly [OffscreenItem["name"], string])[];

const scroller = document.getElementById("scroller");
if (!scroller) throw new Error("The page has no scroller.");
render(
  () => (
    <AmbientMotion when={true}>
      <AppLogo variant="production" animation="look-around" class="e6-logo-loop" />
      <AppLogo variant="production" animation="blink" class="e6-logo-blink" />
      <AgentAvatar seed="agent-a" hue={215} mood="working" motion="always" animationOffset={0.3} class="e6-working" />
      <AgentAvatar seed="agent-b" hue={150} motion="always" animationOffset={0.3} class="e6-blinking" />
      <AgentAvatar seed="agent-e" hue={55} mood="working" workingFaces class="e6-faces" />
    </AmbientMotion>
  ),
  scroller,
);
for (const logo of scroller.querySelectorAll<SVGElement>(".app-logo")) {
  logo.style.width = "64px";
  logo.style.height = "64px";
}
const spacer = document.createElement("div");
spacer.style.height = "4000px";
scroller.append(spacer);

const styled = (selector: string) => {
  const element = scroller.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`The page drew no ${selector}.`);
  return element;
};
// One loop that is held all through, on screen too, while the avatar's other loop runs.
if (plant === "paused-breathe") styled(".e6-working").style.animationPlayState = "paused";

// Two more planted faults, both once the list is scrolled away: a loop that runs for a moment in the middle of a watch
// and is gone before its end, and a loop of the working avatar that is gone instead of held.
let away = false;
scroller.addEventListener("scroll", () => {
  const nowAway = scroller.scrollTop > 1000;
  if (nowAway === away) return;
  away = nowAway;
  if (plant === "lost-loop") styled(".e6-working").style.animation = away ? "none" : "";
  if (plant === "brief-motion" && away)
    window.setTimeout(() => {
      styled(".e6-blinking").style.animation = "agent-avatar-breathe 0.4s infinite";
      window.setTimeout(() => {
        styled(".e6-blinking").style.animation = "";
      }, 1200);
    }, 2500);
});

/** How often a watch looks, so that what starts and stops inside it is seen. */
const LOOK_EVERY_MS = 100;

async function watch(milliseconds: number): Promise<OffscreenItem[]> {
  const watched = SELECTORS.map(([name, selector]) => {
    const element = document.querySelector(selector);
    if (!element) throw new Error(`The page drew no ${name}.`);
    const count = { blinks: 0, newFaces: 0 };
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        if (change.type === "attributes" && change.target === element && element.hasAttribute("data-blink"))
          count.blinks += 1;
        for (const added of change.addedNodes)
          if (added instanceof Element && added.classList.contains("visor-face")) count.newFaces += 1;
      }
    });
    observer.observe(element, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-blink"] });
    const look = () => {
      // The small layer set is not shown at these sizes.
      const animations = element
        .getAnimations({ subtree: true })
        .filter((animation) => animation instanceof CSSAnimation)
        .filter(({ effect }) => !(effect instanceof KeyframeEffect && effect.target?.closest(".visor-small")));
      const track = element.querySelector(".visor-regular .visor-scan-track");
      const endless = animations.filter(
        ({ effect }) => effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY,
      );
      return {
        loops: endless.map(({ animationName }) => animationName).sort(),
        states: endless.map(({ animationName, playState }) => ({ name: animationName, state: playState })),
        running: animations.filter((animation) => animation.playState === "running").length,
        track: track !== null,
        scan: track ? getComputedStyle(track).translate : "",
      };
    };
    return { name, count, observer, look, looks: [look()] };
  });
  const looking = window.setInterval(() => {
    for (const each of watched) each.looks.push(each.look());
  }, LOOK_EVERY_MS);
  await new Promise((done) => setTimeout(done, milliseconds));
  window.clearInterval(looking);
  return watched.map(({ name, count, observer, look, looks }) => {
    observer.disconnect();
    looks.push(look());
    const seen = [...new Set(looks.flatMap((each) => each.loops))].sort();
    return {
      name,
      running: Math.max(...looks.map((each) => each.running)),
      scanMoved: new Set(looks.map((each) => each.scan)).size > 1,
      loops: seen.filter((loop) => looks.every((each) => each.loops.includes(loop))),
      loopsSeen: seen,
      // Each loop on its own: every state that any of its animations was in, in any look.
      loopStates: seen.map((loop) => ({
        name: loop,
        states: [
          ...new Set(looks.flatMap((each) => each.states.filter((one) => one.name === loop).map((one) => one.state))),
        ].sort(),
      })),
      track: looks.every((each) => each.track),
      samples: looks.length,
      ...count,
    };
  });
}

window.e6Offscreen = { watch };
