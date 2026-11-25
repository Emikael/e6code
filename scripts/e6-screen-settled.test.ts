import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { SCREEN_SETTLED, waitUntilScreenSettled } from "./e6-screen-settled";

interface FakeAnimation {
  playState: string;
  effect: { getComputedTiming: () => { iterations: number } } | null;
}

const animation = (playState: string, iterations: number): FakeAnimation => ({
  playState,
  effect: { getComputedTiming: () => ({ iterations }) },
});

const settled = (animations: FakeAnimation[]): boolean =>
  runInNewContext(SCREEN_SETTLED, { document: { getAnimations: () => animations } }) === true;

describe("the condition that says an onboarding screen has finished opening", () => {
  it("holds when nothing is animating", () => {
    expect(settled([])).toBe(true);
  });

  it("does not hold while a finite animation is running or about to run", () => {
    expect(settled([animation("running", 1)])).toBe(false);
    expect(settled([animation("pending", 1)])).toBe(false);
    expect(settled([animation("finished", 1), animation("running", 3)])).toBe(false);
  });

  it("holds once the finite animations are finished, cancelled or paused", () => {
    expect(settled([animation("finished", 1), animation("idle", 1), animation("paused", 1)])).toBe(true);
  });

  it("ignores an animation that never ends, such as an idle blink of the logo, which would keep the screen busy for ever", () => {
    expect(settled([animation("running", Number.POSITIVE_INFINITY)])).toBe(true);
    expect(settled([animation("running", Number.POSITIVE_INFINITY), animation("running", 1)])).toBe(false);
  });

  it("does not hold for an animation whose timing cannot be read", () => {
    expect(settled([{ playState: "running", effect: null }])).toBe(false);
  });
});

type Evaluation = { ok: true; value: unknown } | { ok: false; text: string };

function poller(answers: Evaluation[]) {
  let clock = 0;
  const expressions: string[] = [];
  return {
    expressions,
    options: {
      evaluate: async (expression: string): Promise<Evaluation> => {
        expressions.push(expression);
        return answers[Math.min(expressions.length - 1, answers.length - 1)] ?? { ok: false, text: "no answer" };
      },
      sleep: async (milliseconds: number) => {
        clock += milliseconds;
      },
      now: () => clock,
      timeoutMs: 2_000,
    },
  };
}

describe("waiting for the screen to settle, through the page evaluation that the app allows", () => {
  it("returns as soon as the condition is true, asking the page for the settled expression", async () => {
    const { options, expressions } = poller([{ ok: true, value: true }]);
    await waitUntilScreenSettled(options);
    expect(expressions).toEqual([SCREEN_SETTLED]);
  });

  it("asks again while an animation is still running, and then returns", async () => {
    const { options, expressions } = poller([
      { ok: true, value: false },
      { ok: true, value: false },
      { ok: true, value: true },
    ]);
    await waitUntilScreenSettled(options);
    expect(expressions).toHaveLength(3);
  });

  it("keeps asking through an evaluation that fails, as when the page is changing, and then returns", async () => {
    const { options } = poller([
      { ok: false, text: "Execution context was destroyed" },
      { ok: true, value: true },
    ]);
    await expect(waitUntilScreenSettled(options)).resolves.toBeUndefined();
  });

  it("fails at its deadline, with the last thing the page said, so a screen that never settles is a failed step", async () => {
    const { options } = poller([{ ok: true, value: false }]);
    await expect(waitUntilScreenSettled(options)).rejects.toThrow(/did not finish opening.*false/u);
    const failing = poller([{ ok: false, text: "page.evaluate: boom" }]);
    await expect(waitUntilScreenSettled(failing.options)).rejects.toThrow(/boom/u);
  });

  it("does not wait past the deadline", async () => {
    const { options, expressions } = poller([{ ok: true, value: false }]);
    await expect(waitUntilScreenSettled({ ...options, pollMs: 500 })).rejects.toThrow();
    expect(expressions.length).toBeLessThanOrEqual(5);
  });
});

describe("the e2e against this app", () => {
  it("never uses waitForFunction, which evaluates a string that the app's content security policy forbids", () => {
    const source = readFileSync(join(import.meta.dirname, "e6-no-upstream-e2e.ts"), "utf8");
    expect(source).not.toMatch(/waitForFunction\(/u);
    expect(readFileSync(join(import.meta.dirname, "../src/main/content-security-policy.ts"), "utf8")).not.toContain(
      "unsafe-eval",
    );
  });
});
