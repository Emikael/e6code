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

type Evaluation = { ok: true; value: unknown } | { ok: false; text: string };

/**
 * Asks the page, through the page evaluation that the app allows, until the screen has settled. Playwright's own
 * waitForFunction is not used: it evaluates a string in the page, which the app's content security policy forbids
 * (no unsafe-eval). Fails at the deadline with what the page last said.
 */
export async function waitUntilScreenSettled(options: {
  evaluate: (expression: string) => Promise<Evaluation>;
  sleep: (milliseconds: number) => Promise<void>;
  now: () => number;
  timeoutMs: number;
  pollMs?: number;
}): Promise<void> {
  const deadline = options.now() + options.timeoutMs;
  const poll = options.pollMs ?? 200;
  let last = "no answer";
  for (;;) {
    const answer = await options.evaluate(SCREEN_SETTLED);
    if (answer.ok && answer.value === true) return;
    last = answer.ok ? String(answer.value) : answer.text;
    if (options.now() + poll > deadline) break;
    await options.sleep(poll);
  }
  throw new Error(
    `The screen did not finish opening within ${options.timeoutMs / 1000} s; the page last said: ${last}`,
  );
}
