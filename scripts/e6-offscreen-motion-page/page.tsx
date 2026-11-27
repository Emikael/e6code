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

// The planted fault that shows the check can fail: nothing is ever told that it left the screen.
if (new URLSearchParams(location.search).get("plant") === "never-off-screen")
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
    const scan = () => {
      const track = element.querySelector(".visor-regular .visor-scan-track");
      return track ? getComputedStyle(track).translate : "";
    };
    return { name, element, count, observer, scan, scanAtStart: scan() };
  });
  await new Promise((done) => setTimeout(done, milliseconds));
  return watched.map(({ name, element, count, observer, scan, scanAtStart }) => {
    observer.disconnect();
    // The small layer set is not shown at these sizes.
    const loops = element
      .getAnimations({ subtree: true })
      .filter((animation) => animation instanceof CSSAnimation)
      .filter(({ effect }) => !(effect instanceof KeyframeEffect && effect.target?.closest(".visor-small")));
    return {
      name,
      running: loops.filter((animation) => animation.playState === "running").length,
      paused: loops.filter((animation) => animation.playState === "paused").length,
      scanMoved: scan() !== scanAtStart,
      ...count,
    };
  });
}

window.e6Offscreen = { watch };
