import { randomUUID } from "node:crypto";
import type { AppTranslate } from "@openbot/i18n";
import { bridge, errorText, type Page, sleep, waitForCompletedReply } from "./e6-app-driver";
import type { StepVerdict } from "./e6-paid-surfaces";
import {
  boundMotionRead,
  decodeFramingRead,
  decodeNeutralPoint,
  type FramingRead,
  framingProbeSource,
  framingVerdict,
  headAndTail,
  MOTION_WATCH_MS,
  type MotionRead,
  type MotionReads,
  motionPinSource,
  motionReadSource,
  motionStartSource,
  motionVerdict,
  namedFramingVerdict,
  neutralPointSource,
  screenshotVerdict,
  VISOR_MOTION_TARGET,
  VISOR_NAMED,
  VISOR_PROBE_SEED,
  VISOR_SELECTORS,
  type VisorNamed,
  type VisorScreenshot,
  type VisorStepId,
  type VisorTarget,
  whyCapturesStop,
} from "./e6-visor-surfaces";
import { PROVIDER_TOAST, PROVIDER_TOAST_CLOSE } from "./e6-visor-toast";

/**
 * T11 (11g): drives the running app to each place and takes its screenshot. It runs only on a profile that the run
 * created: it adds an agent, sets and removes a photo, changes the theme and sends a mention, and its whole-window
 * screenshots hold whatever that profile holds. Each step restores what it changed.
 */

const UI_TIMEOUT_MS = 20_000;
const TURN_TIMEOUT_MS = 180_000;
const SIDEBAR = "aside#agent-sidebar";
const CHAT = ".conversation-panel";
const HEADER_TITLE = "header.conversation-header button.conversation-title";
const SETTINGS_AVATAR = "button.agent-settings-avatar";
const PICKER = ".avatar-editor";
export const VISOR_PROBE_AGENT = "E6 Visor probe";

export interface VisorRun {
  page: Page;
  t: AppTranslate;
  step: (name: string, ok: boolean, detail: string) => void;
  /** Takes the whole window into the run's screen folder. */
  screenshot: (name: string) => Promise<string>;
  /** Makes every later screenshot of the run fail, once the window may not be as the run left it. */
  stopCaptures: (reason: string) => void;
  /** Waits until no animation with an end is running. */
  settle: () => Promise<void>;
  /** The names of the screenshots taken so far, for the last step. */
  taken: string[];
  /** Every measurement, numbers only, which the run writes beside its screenshots. */
  measurements: VisorMeasurements;
}

export interface VisorMeasurements {
  places: { place: string; read: FramingRead | null }[];
  motion: MotionReads | null;
  /** How many update pop-ups the steps closed, so that a run says whether it met one. */
  popUpsClosed: number;
}

/**
 * Closes each provider update pop-up and waits until it is gone. The event goes to the close button itself, so that no
 * pop-up stacked over it can take the click, and no pointer press closes an open picker.
 */
async function closeUpdateOffers(run: VisorRun): Promise<void> {
  const close = run.page.locator(PROVIDER_TOAST_CLOSE);
  for (let left = await close.count(); left > 0; left -= 1) {
    await close.first().dispatchEvent("click");
    run.measurements.popUpsClosed += 1;
  }
  await run.page.locator(PROVIDER_TOAST).first().waitFor({ state: "detached", timeout: UI_TIMEOUT_MS });
}

async function photograph(run: VisorRun, name: VisorScreenshot): Promise<void> {
  await closeUpdateOffers(run);
  await run.settle();
  await run.screenshot(name);
  // One that arrived in between may cover what the picture is of.
  if ((await run.page.locator(PROVIDER_TOAST).count()) > 0)
    throw new Error(`An update pop-up appeared while ${name} was taken.`);
  run.taken.push(name);
}

async function waitFor(run: VisorRun, selector: string, timeout = UI_TIMEOUT_MS): Promise<void> {
  await run.page.locator(selector).first().waitFor({ state: "visible", timeout });
}

/** Waits until the image has loaded: until then its box shows nothing, which a picture of the place would show too. */
async function waitForPhoto(run: VisorRun, selector: string): Promise<void> {
  const deadline = Date.now() + UI_TIMEOUT_MS;
  const loaded = `(() => { const image = document.querySelector(${JSON.stringify(selector)});
    return Boolean(image?.complete && image.naturalWidth > 0); })()`;
  for (;;) {
    const answer = await bridge(run.page, loaded);
    if (answer.ok && answer.value === true) return;
    if (Date.now() > deadline) throw new Error("The photo did not load.");
    await sleep(100);
  }
}

type Judged = StepVerdict & { heads: number[] };

/** Reads one place, keeps the numbers, stops the pictures where they can no longer be trusted, and judges. */
async function readPlace(
  run: VisorRun,
  place: string,
  spec: Parameters<typeof framingProbeSource>[0],
  judge: (read: FramingRead | null) => StepVerdict,
): Promise<Judged> {
  const answer = await bridge(run.page, framingProbeSource(spec));
  const read = answer.ok ? decodeFramingRead(answer.value) : null;
  run.measurements.places.push({ place, read });
  const stop = whyCapturesStop(place, read);
  if (stop !== null) run.stopCaptures(stop);
  return { ...judge(read), heads: read?.avatars.map((avatar) => avatar.head) ?? [] };
}

/** Measures every target of one place. */
const measure = (
  run: VisorRun,
  place: string,
  root: string,
  target: VisorTarget,
  expected: { scale: number; atLeast: number },
): Promise<Judged> => readPlace(run, place, { root, target }, (read) => framingVerdict(place, read, expected));

/** Measures the one avatar that a place must show by name, inside the root that holds `containing` where given. */
const measureNamed = (run: VisorRun, named: VisorNamed, containing?: string): Promise<Judged> =>
  readPlace(
    run,
    named.place,
    { root: named.root, containing, target: { selector: named.selector, kind: "live" } },
    (read) => namedFramingVerdict(named.place, read, named.px),
  );

/** Runs one named step: what it throws fails that step alone. */
async function visorStep(run: VisorRun, name: VisorStepId, body: () => Promise<StepVerdict>): Promise<void> {
  try {
    const verdict = await body();
    run.step(name, verdict.ok, verdict.detail);
  } catch (error) {
    run.step(name, false, headAndTail(errorText(error)));
  }
}

const joined = (...verdicts: StepVerdict[]): StepVerdict => ({
  ok: verdicts.every((verdict) => verdict.ok),
  detail: verdicts.map((verdict) => verdict.detail).join(" "),
});

/**
 * A turn that is still running would draw under the next screenshot, keep the screen from settling and be cut by the
 * stop, so every turn that these steps start is awaited here.
 */
async function replied(run: VisorRun, agentId: string, marker: string): Promise<StepVerdict> {
  const turn = await waitForCompletedReply(run.page, agentId, marker, TURN_TIMEOUT_MS);
  return turn?.completed === true
    ? { ok: true, detail: "Its turn finished." }
    : { ok: false, detail: "Its turn did not finish in time." };
}

const newMarker = () => `ready-${randomUUID().slice(0, 6)}`;

/** The screen that creates an agent, which must be taken before the run creates its first agent itself. */
export async function runVisorFirstAgentStep(run: VisorRun): Promise<void> {
  await visorStep(run, "visor-first-agent", async () => {
    const panel = ".first-agent-setup-panel";
    if ((await run.page.locator(panel).count()) === 0)
      await run.page
        .getByText(run.t("sidebar.empty.firstAgent"), { exact: true })
        .first()
        .click({ timeout: UI_TIMEOUT_MS });
    await waitFor(run, panel);
    await photograph(run, "visor-first-agent");
    // The twelve faces to choose from and the live picture.
    const all = await measure(run, "The first-agent screen", panel, VISOR_SELECTORS.live, { scale: 1.2, atLeast: 13 });
    return joined(all, await measureNamed(run, VISOR_NAMED.preview));
  });
}

/** Numbers each motion watch, so that a read can be held to the start that it answers. */
let motionWatches = 0;

async function watchMotion(run: VisorRun): Promise<MotionRead | null> {
  await closeUpdateOffers(run);
  motionWatches += 1;
  const token = motionWatches;
  const start = await bridge(run.page, motionStartSource(token));
  if (!start.ok) return null;
  await sleep(MOTION_WATCH_MS);
  const answer = await bridge(run.page, motionReadSource());
  return answer.ok ? boundMotionRead(token, start.value, answer.value) : null;
}

/**
 * Closes agent settings with the side panel's toggle, since the header's title only opens them. The later screenshots
 * are of the window without them, and a later step of the run opens them itself.
 */
async function closeAgentSettings(run: VisorRun): Promise<void> {
  if ((await run.page.locator(SETTINGS_AVATAR).count()) === 0) return;
  try {
    await closeUpdateOffers(run);
    await run.page
      .getByRole("button", { name: run.t("conversation.sidePanel.close"), exact: true })
      .first()
      .click({ timeout: UI_TIMEOUT_MS });
    await run.page.locator(SETTINGS_AVATAR).first().waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });
  } catch (error) {
    run.stopCaptures("agent settings could not be closed");
    throw error;
  }
}

/**
 * Focus and the reader's motion setting are emulated through the debugging protocol, and the app's own focus and blur
 * listeners are told. Off-screen pausing needs a list long enough to scroll, which this profile does not have.
 */
async function readMotion(run: VisorRun): Promise<StepVerdict> {
  if ((await run.page.locator(SETTINGS_AVATAR).count()) === 0) {
    await run.page.locator(HEADER_TITLE).first().click({ timeout: UI_TIMEOUT_MS });
    await waitFor(run, SETTINGS_AVATAR);
  }
  const protocol = await run.page.context().newCDPSession(run.page);
  const focus = async (on: boolean) => {
    await protocol.send("Emulation.setFocusEmulationEnabled", { enabled: on });
    await bridge(run.page, `window.dispatchEvent(new Event(${JSON.stringify(on ? "focus" : "blur")}))`);
    await sleep(500);
  };
  // An avatar also moves while it is hovered or holds the keyboard focus, whatever the window does: neither may be so
  // during a read. The pointer stays over the window, which the app counts as the window being used.
  const rest = async () => {
    await bridge(run.page, "document.activeElement instanceof HTMLElement && document.activeElement.blur()");
    const answer = await bridge(run.page, neutralPointSource());
    const point = answer.ok ? decodeNeutralPoint(answer.value) : null;
    if (point === null) throw new Error("No place to rest the pointer away from every avatar.");
    await run.page.mouse.move(point.x, point.y);
    await sleep(500);
  };
  try {
    await focus(true);
    await rest();
    await closeUpdateOffers(run);
    const pinned = await bridge(run.page, motionPinSource(VISOR_MOTION_TARGET));
    if (!pinned.ok || pinned.value !== true)
      return { ok: false, detail: "The settings avatar is not shown, so its motion cannot be read." };
    const focused = await watchMotion(run);
    await focus(false);
    const background = await watchMotion(run);
    await focus(true);
    await rest();
    await run.page.emulateMedia({ reducedMotion: "reduce" });
    await sleep(500);
    const reduced = await watchMotion(run);
    const reads = { focused, background, reduced };
    run.measurements.motion = reads;
    return motionVerdict(reads);
  } finally {
    await run.page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
    await focus(true).catch(() => undefined);
    await protocol.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => undefined);
    await protocol.detach().catch(() => undefined);
  }
}

/** Draws a plain picture in the page and saves it as the agent's photo; `null` removes the photo. */
const photoExpression = (agentId: string, set: boolean) => `(async () => {
  let image = null;
  if (${set}) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    context.fillStyle = "#f59e0b";
    context.fillRect(0, 0, 256, 256);
    context.fillStyle = "#ffffff";
    context.fillRect(96, 48, 64, 160);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    image = { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: "image/png" };
  }
  await window.openbot.agent.setAvatar({ agentId: ${JSON.stringify(agentId)}, image });
  return true;
})()`;

async function appearanceSetTo(run: VisorRun, appearance: string): Promise<void> {
  const answer = await bridge(
    run.page,
    `window.openbot.setAppAppearancePreference(${JSON.stringify({ appearance })}).then(() => true)`,
  );
  if (!answer.ok) throw new Error(`The appearance could not be set: ${answer.text}`);
}

/**
 * The steps after the run's first agent has answered. They add a second agent, whose face has an antenna, which costs one
 * more short provider turn, and the sent mention costs another.
 */
export async function runVisorSteps(run: VisorRun, firstAgent: { id: string; name: string }): Promise<void> {
  const { page } = run;
  let probeId: string | null = null;
  await visorStep(run, "visor-sidebar", async () => {
    const marker = newMarker();
    const created = await bridge(
      page,
      `window.openbot.agent.createAgent(${JSON.stringify({
        name: VISOR_PROBE_AGENT,
        description: "Throwaway agent for the avatar screenshots.",
        avatarSeed: VISOR_PROBE_SEED,
        avatarHue: null,
        initialMessage: `Reply with only the word ${marker}.`,
        provider: "claude",
      })}).then((value) => value.id)`,
    );
    if (!created.ok) throw new Error(`createAgent failed: ${created.text}`);
    probeId = String(created.value);
    const turn = await replied(run, probeId, marker);
    await page.locator(SIDEBAR).getByText(firstAgent.name, { exact: true }).first().click({ timeout: UI_TIMEOUT_MS });
    await waitFor(run, `${SIDEBAR} ${VISOR_SELECTORS.live.selector}`);
    await photograph(run, "visor-sidebar");
    const sidebar = await measure(run, "The sidebar", SIDEBAR, VISOR_SELECTORS.live, { scale: 1.2, atLeast: 2 });
    return joined(sidebar, turn);
  });

  await visorStep(run, "visor-chat", async () => {
    await waitFor(run, HEADER_TITLE);
    await photograph(run, "visor-chat");
    const all = await measure(run, "The conversation", CHAT, VISOR_SELECTORS.live, { scale: 1.2, atLeast: 1 });
    return joined(all, await measureNamed(run, VISOR_NAMED.header));
  });

  await visorStep(run, "visor-mention", async () => {
    const composer = page.locator(`${CHAT} .composer-editor-surface[role="textbox"]`).first();
    try {
      await composer.click({ timeout: UI_TIMEOUT_MS });
      await page.keyboard.type("@E6 Visor");
      await waitFor(run, ".mention-picker-option");
      await page.keyboard.press("Enter");
      await waitFor(run, `${VISOR_SELECTORS.still.selector} svg`);
      const marker = newMarker();
      // A mention alone may not be a message: it goes with words, which keep the other agent out of the turn.
      const words = `reply with only the word ${marker}. Do not message any agent.`;
      await page.keyboard.type(` ${words}`);
      await photograph(run, "visor-mention-draft");
      const draft = await measure(run, "The composer mention", CHAT, VISOR_SELECTORS.still, { scale: 1.2, atLeast: 1 });
      await page.keyboard.press("Enter");
      await waitFor(run, VISOR_SELECTORS.sentMention.selector);
      const turn = await replied(run, firstAgent.id, marker);
      await photograph(run, "visor-mention-sent");
      // Only the message that was just sent holds these words: the reply holds the marker alone.
      const sent = await measureNamed(run, VISOR_NAMED.sentMention, words);
      const [before, after] = [draft.heads[0] ?? 0, sent.heads[0] ?? 0];
      const same = before > 0 && Math.abs(before - after) <= 0.6;
      return joined(draft, sent, turn, { ok: same, detail: `Head ${before} px before sending, ${after} px after.` });
    } finally {
      // Whatever failed, no open list and no draft stays over the later steps.
      await page.keyboard.press("Escape").catch(() => undefined);
      if ((await page.locator(VISOR_SELECTORS.still.selector).count()) > 0) {
        await composer.click({ timeout: UI_TIMEOUT_MS }).catch(() => undefined);
        await page.keyboard.press("ControlOrMeta+A").catch(() => undefined);
        await page.keyboard.press("Backspace").catch(() => undefined);
      }
    }
  });

  await visorStep(run, "visor-settings-avatar", async () => {
    await page.locator(HEADER_TITLE).first().click({ timeout: UI_TIMEOUT_MS });
    await waitFor(run, SETTINGS_AVATAR);
    await photograph(run, "visor-settings-avatar");
    const large = await measureNamed(run, VISOR_NAMED.settings);
    try {
      await closeUpdateOffers(run);
      await page.locator(SETTINGS_AVATAR).first().click({ timeout: UI_TIMEOUT_MS });
      await waitFor(run, PICKER);
      await photograph(run, "visor-picker");
      const choices = await measure(run, "The avatar picker", PICKER, VISOR_SELECTORS.live, {
        scale: 1.2,
        atLeast: 13,
      });
      return joined(large, choices);
    } finally {
      const open = await page
        .locator(PICKER)
        .first()
        .isVisible()
        .catch(() => false);
      if (open) await page.keyboard.press("Escape").catch(() => undefined);
    }
  });

  // The settings avatar stays on screen and moves whenever the window is used.
  await visorStep(run, "visor-motion", async () => {
    try {
      return await readMotion(run);
    } finally {
      // A failure to close fails this step.
      await closeAgentSettings(run);
    }
  });

  await visorStep(run, "visor-photo", async () => {
    if (probeId === null) throw new Error("The probe agent was not created.");
    try {
      const set = await bridge(page, photoExpression(probeId, true));
      if (!set.ok) throw new Error(`The photo could not be set: ${set.text}`);
      await waitFor(run, `${SIDEBAR} ${VISOR_SELECTORS.photo.selector} img`);
      await waitForPhoto(run, `${SIDEBAR} ${VISOR_SELECTORS.photo.selector} img`);
      await photograph(run, "visor-photo");
      return await measure(run, "The photo avatar", SIDEBAR, VISOR_SELECTORS.photo, { scale: 1, atLeast: 1 });
    } finally {
      await bridge(page, photoExpression(probeId, false));
    }
  });

  await visorStep(run, "visor-light", async () => {
    const before = await bridge(page, "window.openbot.getAppAppearancePreference().then((value) => value.appearance)");
    if (!before.ok) throw new Error(`The appearance could not be read: ${before.text}`);
    try {
      await appearanceSetTo(run, "light");
      await waitFor(run, 'html[data-openbot-color-scheme="light"]');
      await photograph(run, "visor-light");
      return await measure(run, "The sidebar in light", SIDEBAR, VISOR_SELECTORS.live, { scale: 1.2, atLeast: 2 });
    } finally {
      await appearanceSetTo(run, String(before.value));
    }
  });

  const screens = screenshotVerdict(run.taken);
  run.step("visor-screens" satisfies VisorStepId, screens.ok, screens.detail);
}
