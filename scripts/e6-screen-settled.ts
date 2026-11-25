/**
 * A page expression that is true once the screen has finished opening: no animation that has an end is running or
 * waiting to run. An animation that never ends, such as the idle blink of the logo, is left out, because it would keep
 * the screen "busy" for ever. An animation whose timing cannot be read counts as not finished.
 */
export const SCREEN_SETTLED = `(() => document.getAnimations().every((animation) => {
  if (animation.playState !== "running" && animation.playState !== "pending") return true;
  const timing = animation.effect ? animation.effect.getComputedTiming() : null;
  return timing !== null && timing.iterations === Infinity;
}))()`;
