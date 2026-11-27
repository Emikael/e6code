import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { isAppLanguage } from "@openbot/contracts/app-language";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { translateFor } from "@openbot/i18n";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { TRANSLATED_LOCALES } from "../packages/i18n/src/locale";
import { isInstalledOpenBotPath } from "../src/backend/app-home-folder";
import { ipcCallLogFile, REQUEST_LOG_ENV } from "../src/main/request-log-config";
import { readAllDevStackRecords } from "./dev-automation/stack-registry";
import { resolveDevelopmentAppDataRoot } from "./development-state-paths";
import {
  bridge,
  connectWhenReady,
  errorText,
  type Page,
  PROJECT_ROOT,
  pidState,
  processEnvironmentHas,
  processRows,
  realStopDeps,
  sleep,
  snapshotStack,
  waitForCompletedReply,
  waitForInstance,
} from "./e6-app-driver";
import {
  APPEARANCE_TAB,
  BRAND_SCREENS,
  type BrandScreenId,
  brandClick,
  brandPhase,
  brandProbeSource,
  brandScreenshot,
  brandStepVerdict,
  brandWaitForGone,
  decodeScreenRead,
  OPEN_MENU,
  runBrandStep,
  SETTINGS_OPENER,
  SPLASH,
  type StepRead,
} from "./e6-brand-surfaces";
import { type FreshProfile, freshProfileNames, removeFreshProfile, reserveFreshProfile } from "./e6-fresh-profile";
import {
  exerciseLocalOwner,
  probeRemoteOperations,
  proveSavedStateIsLoadedAndAsleep,
  REMOTE_PROBE_STEPS,
  walkRealFirstRun,
} from "./e6-gate-driver";
import { readGitState } from "./e6-git-state";
import {
  marketplaceAppsVerdict,
  railVerdict,
  serverSettingsVerdict,
  VAULT_COPY_SELECTORS,
  vaultCopyVerdict,
  vaultTabsVerdict,
} from "./e6-hidden-surfaces";
import { chainBelow, isDescendant, RunLifecycle, requireOwnership } from "./e6-isolation-control";
import { ForkSampler } from "./e6-isolation-sampler";
import { redactDiagnostic, summarizeCommand } from "./e6-isolation-verdicts";
import { type LsofRun, listListeners, mergeListeners } from "./e6-listeners";
import {
  APPS_LIST_SHOWN,
  catalogIconHosts,
  combineIconVerdicts,
  FIRST_PLUGIN_ROW_TARGET,
  type IconVerdict,
  MARKETPLACE_ICON_PROBE,
  marketplaceIconVerdict,
  marketplaceRequestVerdict,
  pluginPageShown,
  readRowTarget,
  type SurfaceVerdict,
  waitForPage,
} from "./e6-marketplace-icons";
import { DuringRunDns, withTimeout } from "./e6-no-upstream-dns";
import {
  appListenerVerdict,
  countClasses,
  crossCheckPeers,
  devServiceListenerVerdict,
  forbiddenHosts,
  noCentralIpcVerdict,
  parseListeners,
  parseRequestLog,
  peerGaps,
  type RunReport,
  reanalyze,
  recordedAuthApiPort,
  safeOverrides,
  sanitizeSavedReport,
  serializeDiagnosticFile,
  serializeReport,
  summarizeHosts,
} from "./e6-no-upstream-report";
import { findSurvivors, type StackCapture, stopOwnedApp } from "./e6-owned-stop";
import {
  ARM_POINTER_PROBE,
  LAYOUT_PROBE,
  layoutVerdict,
  PAGE_REGIONS,
  type PointerResult,
  pointerVerdict,
  READ_POINTER_PROBE,
  readPointer,
  readRegionPoint,
  regionPoint,
  regionShown,
} from "./e6-page-pointer";
import {
  addMenuVerdict,
  languageVerdict,
  oldPreferences,
  oldPreferencesVerdict,
  paidTextVerdict,
  parseKeyValues,
  plantExpression,
  readExpression,
  restoreExpression,
  SETTINGS_TABS_CENTRAL_OFF,
  type StepVerdict,
  type Surface,
  settingsPanelVerdict,
  settingsTabsVerdict,
} from "./e6-paid-surfaces";
import { PLANTED_SERVER_NAME, plantSavedState } from "./e6-plant-state";
import { type PhaseResult, runGate, selectMode } from "./e6-release-gate";
import { closeQuietly, runOrClose } from "./e6-release-on-failure";
import {
  createRunDirectory,
  REPORT_FILE,
  REQUEST_LOG_FILE,
  RUNNER_LOG_FILE,
  resolveRunInput,
  writeExclusive,
  writeNewFile,
} from "./e6-run-files";
import { finishRun } from "./e6-run-finish";
import { waitUntilScreenSettled } from "./e6-screen-settled";
import { startTripwire, type Tripwire } from "./e6-tripwire";
import { runVisorFirstAgentStep, runVisorSteps, type VisorRun } from "./e6-visor-steps";
import { VISOR_REQUIRED_STEPS } from "./e6-visor-surfaces";

const logger = createOpenBotLogger("e6-no-upstream", (line) => process.stderr.write(`${line}\n`), "info");

async function uiTranslator(page: Page): Promise<{ t: ReturnType<typeof translateFor>; lang: string }> {
  const answer = await bridge(page, "document.documentElement.lang");
  const lang = answer.ok ? String(answer.value) : "";
  const locale = TRANSLATED_LOCALES.find((candidate) => lang === candidate || lang.startsWith(`${candidate}-`));
  return { t: translateFor(locale ?? "en"), lang };
}

/** The windows that may no longer be as the run left them, each with why. No more pictures are taken of them. */
const stoppedCaptures = new WeakMap<Page, string>();

async function shot(page: Page, directory: string, name: string): Promise<string> {
  const stopped = stoppedCaptures.get(page);
  if (stopped !== undefined) throw new Error(`No screenshot ${name}: ${stopped}.`);
  const path = join(directory, `${name}.png`);
  await page.screenshot({ path });
  return path;
}

/** Sets the language of the window when `--language=` is given, and waits until the page has taken it. */
async function applyLanguageOverride(page: Page): Promise<void> {
  if (LANGUAGE_OVERRIDE === null) return;
  if (!isAppLanguage(LANGUAGE_OVERRIDE)) throw new Error(`--language=${LANGUAGE_OVERRIDE} is not an app language.`);
  const set = await bridge(
    page,
    `window.openbot.setAppLanguagePreference(${JSON.stringify({ language: LANGUAGE_OVERRIDE })}).then((value) => value.language)`,
  );
  if (!set.ok) throw new Error(`The language could not be set: ${set.text}`);
  const deadline = Date.now() + START_TIMEOUT_MS / 4;
  for (;;) {
    const lang = await bridge(page, "document.documentElement.lang");
    if (lang.ok && String(lang.value).startsWith(LANGUAGE_OVERRIDE)) return;
    if (Date.now() > deadline) throw new Error(`The window did not switch to "${LANGUAGE_OVERRIDE}".`);
    await sleep(500);
  }
}

/** The direction of the window and whether the page scrolls sideways: for the right-to-left and CJK runs. */
async function layoutNote(page: Page): Promise<string> {
  const answer = await bridge(
    page,
    "JSON.stringify({ dir: document.documentElement.dir || getComputedStyle(document.body).direction, overflow: document.documentElement.scrollWidth > window.innerWidth })",
  );
  if (!answer.ok) return "Layout unreadable.";
  const layout = JSON.parse(String(answer.value));
  if (!isDynamicRecord(layout)) return "Layout unreadable.";
  return `Direction ${String(layout.dir)}, sideways overflow: ${layout.overflow === true ? "YES" : "no"}.`;
}

/** T10 (10f): checks the anchors of one screen in the page; `null` when the page could not answer. */
async function readBrandScreen(
  page: Page,
  screen: BrandScreenId,
  t: ReturnType<typeof translateFor>,
): Promise<StepRead> {
  // An anchor below the fold is scrolled to, as a person would; one that is missing is left to the check to report.
  for (const selector of BRAND_SCREENS[screen].anchors.flatMap((anchor) => anchor.selectors)) {
    const element = page.locator(`${BRAND_SCREENS[screen].root} ${selector}`);
    if ((await element.count()) === 1)
      await element.scrollIntoViewIfNeeded({ timeout: UI_TIMEOUT_MS }).catch(() => undefined);
  }
  const answer = await bridge(page, brandProbeSource(screen, t));
  return { screen, read: answer.ok ? decodeScreenRead(answer.value) : null };
}

// The startup splash covers the window until it has played out; wait for it to leave the page. It is found by its
// element, so that no text on the page is read.
async function waitForSplashToLeave(page: Page): Promise<void> {
  await page
    .locator(SPLASH)
    .first()
    .waitFor({ state: "detached", timeout: START_TIMEOUT_MS / 4 });
}

// A screen is ready to be photographed when no animation that has an end is still running.
async function waitForScreenToSettle(page: Page): Promise<void> {
  await waitUntilScreenSettled({
    evaluate: (expression) => bridge(page, expression),
    sleep,
    now: () => Date.now(),
    timeoutMs: UI_TIMEOUT_MS,
  });
}

async function clickLabel(page: Page, label: string): Promise<void> {
  await page.getByText(label, { exact: true }).first().click({ timeout: UI_TIMEOUT_MS });
}

const FRESH_PROFILE = process.argv.includes("--fresh-profile");
const NARROW_WINDOW = process.argv.includes("--narrow-window");
/** `--language=ar` sets the app language right after launch, for the focused right-to-left and CJK runs (T10, 10f). */
const LANGUAGE_OVERRIDE =
  process.argv.find((value) => value.startsWith("--language="))?.slice("--language=".length) ?? null;
const START_TIMEOUT_MS = 480_000;
const CONNECT_TIMEOUT_MS = 180_000;
const TURN_TIMEOUT_MS = 180_000;
const UI_TIMEOUT_MS = 20_000;
const SETTLE_MS = 8_000;
const DEFAULT_AUTH_API_PORT = 3_100;
const CONFIGURED_AUTH_API_PORT = Number(process.env.OPENBOT_API_PORT);
const AUTH_API_PORT =
  Number.isInteger(CONFIGURED_AUTH_API_PORT) && CONFIGURED_AUTH_API_PORT > 0
    ? CONFIGURED_AUTH_API_PORT
    : DEFAULT_AUTH_API_PORT;
const MIN_FREE_KB = 5 * 1024 * 1024;

function freeKilobytes(path: string): number {
  const result = spawnSync("df", ["-k", path], { encoding: "utf8" });
  const columns = result.stdout.trim().split("\n").at(-1)?.split(/\s+/u) ?? [];
  return Number(columns[3] ?? 0);
}

async function startAnalyticsSink(): Promise<{ url: string; requests: string[]; close: () => Promise<void> }> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method ?? "?"} ${(request.url ?? "/").split("?")[0]}`);
    request.resume();
    response.writeHead(204).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

function count(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

const SCREEN_PROBE = `JSON.stringify({
  buttons: [...document.querySelectorAll("button")].slice(0, 40).map((item) => item.getAttribute("aria-label") || item.textContent.trim().slice(0, 30)),
  dialogs: document.querySelectorAll('[role="dialog"], [aria-modal="true"]').length,
  text: document.body.innerText.replace(/\\s+/g, " ").slice(0, 160),
})`;

async function clickByName(page: Page, name: string): Promise<string> {
  const button = page.getByRole("button", { name, exact: true }).first();
  try {
    await button.click({ timeout: UI_TIMEOUT_MS });
  } catch (error) {
    const screen = await bridge(page, SCREEN_PROBE);
    throw new Error(`${errorText(error)} On screen: ${screen.ok ? String(screen.value) : screen.text}`);
  }
  return `Clicked the "${name}" button.`;
}

/** The button of the row of the first app whose mark was generated here (the one FIRST_PLUGIN_ROW_TARGET names). */
function appRowButton(page: Page) {
  return page
    .locator("li.marketplace-app-row", { has: page.locator(".marketplace-icon-placeholder") })
    .first()
    .locator("button.marketplace-app-row-hit");
}

async function measureLayout(page: Page): Promise<string | null> {
  const answer = await bridge(page, LAYOUT_PROBE);
  return answer.ok ? String(answer.value) : null;
}

/** Opens a page from the rail: its own button when it is pinned, and otherwise its row in the More menu. */
async function openRailPage(page: Page, moreLabel: string, label: string): Promise<void> {
  const button = page.getByRole("button", { name: label, exact: true }).first();
  if ((await button.count()) > 0) {
    await button.click({ timeout: UI_TIMEOUT_MS });
    return;
  }
  await clickByName(page, moreLabel);
  await page.getByRole("menuitem", { name: label, exact: true }).first().click({ timeout: UI_TIMEOUT_MS });
}

let openSink: { close: () => Promise<void> } | null = null;

async function walkFreshOnboarding(
  page: Page,
  screens: string,
  realFirstRun: boolean,
  brand: StepRead[],
): Promise<{ ok: boolean; detail: string }> {
  const seen: string[] = [];
  try {
    await waitForSplashToLeave(page);
    await applyLanguageOverride(page);
    const first = await uiTranslator(page);
    // The language step is photographed as it is, before it is left: after the startup splash has gone and its own
    // opening animation has ended. Both are waited for on the page, not on the clock.
    await waitForSplashToLeave(page);
    const continueButton = page
      .getByRole("button", { name: first.t("account.language.continue"), exact: true })
      .first();
    await continueButton.waitFor({ state: "visible", timeout: START_TIMEOUT_MS });
    await waitForScreenToSettle(page);
    await shot(page, screens, "onboarding-1-language");
    brand.push(await readBrandScreen(page, "language", first.t));
    await continueButton.click({ timeout: UI_TIMEOUT_MS });
    seen.push("language");
    const ui = await uiTranslator(page);
    const field = page.getByRole("textbox").first();
    await field.waitFor({ timeout: UI_TIMEOUT_MS });
    await waitForScreenToSettle(page);
    await shot(page, screens, "onboarding-2-name");
    brand.push(await readBrandScreen(page, "name", ui.t));
    await field.fill("E6 Test");
    await page
      .getByRole("button", { name: ui.t("onboarding.profile.continue"), exact: true })
      .first()
      .click({ timeout: UI_TIMEOUT_MS });
    seen.push("name");
    const settingsButton = page.getByRole("button", { name: ui.t("app.rail.settings"), exact: true }).first();
    const workspaceDeadline = Date.now() + START_TIMEOUT_MS / 4;
    let firstRunSeen = false;
    for (;;) {
      if ((await settingsButton.count()) > 0 && (await settingsButton.isVisible())) break;
      const setup = await bridge(page, "window.openbot.getSetupState().then((value) => value.completed === true)");
      if (setup.ok && setup.value === false && !firstRunSeen && realFirstRun) {
        firstRunSeen = true;
        seen.push("first-run");
        const probe = await bridge(page, SCREEN_PROBE);
        const flow = await walkRealFirstRun(page, ui.t, (name) => shot(page, screens, name), SCREEN_PROBE);
        if (!flow.ok) throw new Error(`${flow.detail} ${probe.ok ? "" : probe.text}`.trim());
        seen.push(`first-run clicked (${flow.detail})`);
      } else if (setup.ok && setup.value === false && !firstRunSeen) {
        firstRunSeen = true;
        seen.push("first-run");
        await sleep(SETTLE_MS / 2);
        await shot(page, screens, "onboarding-3-first-run");
        const saved = await bridge(
          page,
          'window.openbot.saveSetup({ preferredProvider: "claude", preferredModel: null }).then((value) => value.completed === true)',
        );
        if (!saved.ok || saved.value !== true) {
          throw new Error(`The first-run setup was not saved: ${saved.ok ? String(saved.value) : saved.text}`);
        }
        // The window keeps its own copy of the setup state, which this call does not update: reload to read it again.
        await page.reload({ waitUntil: "domcontentloaded" });
      }
      if (Date.now() > workspaceDeadline) throw new Error("The workspace did not appear after the name step.");
      await sleep(1_000);
    }
    seen.push("workspace");
    await shot(page, screens, "onboarding-4-workspace");
    const note = !firstRunSeen
      ? ""
      : realFirstRun
        ? " The first-run screens were clicked through, as a person does; saveSetup was not called by the script."
        : " The first-run provider step was completed through the app saveSetup call and a reload, not by clicking through it.";
    return { ok: true, detail: `A fresh unseeded profile showed ${seen.join(" -> ")}.${note}` };
  } catch (error) {
    return { ok: false, detail: `Reached ${seen.join(" -> ") || "nothing"}; ${errorText(error)}` };
  }
}

const PROBE_AGENT_NAME = "E6 no-upstream probe";

async function startVisorRun(page: Page, step: VisorRun["step"], screens: string): Promise<VisorRun> {
  mkdirSync(screens, { mode: 0o700, recursive: true });
  return {
    page,
    t: (await uiTranslator(page)).t,
    step,
    screenshot: (name) => shot(page, screens, name),
    stopCaptures: (reason) => stoppedCaptures.set(page, reason),
    settle: () => waitForScreenToSettle(page),
    taken: [],
    measurements: { places: [], motion: null, popUpsClosed: 0 },
  };
}

interface ScenarioContext {
  page: Page;
  step: (name: string, ok: boolean, detail: string) => void;
  runDirectory: string;
  home: string;
  report: RunReport;
  freshProfile: boolean;
  /** What a scenario hands to the next phase, and to the checks of the run. */
  outputs: { agentId: string | null; marketplaceWindow: { from: string; to: string } | null };
}

interface LaunchSpec {
  /** The profile of this launch: reserved and removed by the launch itself, or reserved by the caller and kept. */
  profile: { kind: "own"; fresh: boolean } | { kind: "shared"; names: ReturnType<typeof freshProfileNames> };
  scenario: (context: ScenarioContext) => Promise<void>;
  /** Steps that must pass, besides the ones every launch has. */
  required: readonly string[];
  label?: string;
}

interface LaunchOutcome {
  report: RunReport;
  reportPath: string;
  runDirectory: string;
  ownershipEstablished: boolean;
  stopOk: boolean;
  survivorsClear: boolean;
  outputs: ScenarioContext["outputs"];
}

async function checkServerMenu(
  page: Page,
  ui: { t: ReturnType<typeof translateFor> },
  screens: string,
  step: (name: string, ok: boolean, detail: string) => void,
  mustBeAbsent: readonly string[],
): Promise<void> {
  try {
    await waitForSplashToLeave(page);
    const trigger = page.locator(".window-rail-server, .sidebar-server-name").first();
    await trigger.click({ timeout: UI_TIMEOUT_MS });
    const menu = page.getByRole("menu").first();
    await menu.waitFor({ timeout: UI_TIMEOUT_MS });
    const items = await bridge(
      page,
      `JSON.stringify([...document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] [role="menuitemradio"]')].map((item) => item.textContent.trim()))`,
    );
    const labels: string[] = items.ok ? JSON.parse(String(items.value)) : [];
    const shotMenu = await shot(page, screens, "server-menu");
    const forbidden = [
      ui.t("server.install.title"),
      ui.t("server.rail.addRemote"),
      ui.t("server.rail.add"),
      ui.t("server.menu.layout"),
      ...mustBeAbsent,
    ];
    const found = forbidden.filter((text) => labels.some((label) => label.includes(text)));
    const hasCreate = labels.some((label) => label.includes(ui.t("server.local.createTitle")));
    await page.keyboard.press("Escape");
    step(
      "server-menu",
      hasCreate && found.length === 0,
      `Menu entries: ${labels.join(" | ") || "none read"}; has "${ui.t("server.local.createTitle")}": ${hasCreate}; remote, layout or saved-server entries found: ${found.join(", ") || "none"}. Screenshot: ${shotMenu}.`,
    );
  } catch (error) {
    step("server-menu", false, errorText(error));
  }
}

async function defaultScenario(context: ScenarioContext, options: { realFirstRun: boolean }): Promise<void> {
  const { page, step, runDirectory, report } = context;
  const fresh = context.freshProfile;
  if (fresh) {
    const screens = join(runDirectory, "screens");
    mkdirSync(screens, { mode: 0o700, recursive: true });
    const brandReads: StepRead[] = [];
    const walk = await walkFreshOnboarding(page, screens, options.realFirstRun, brandReads);
    step("fresh-onboarding", walk.ok, walk.detail);
    // This branch runs only on a profile that the run created; its two screens were photographed during the walk.
    const onboardingBrand = brandStepVerdict("brand-onboarding", brandReads);
    const photographed = brandReads.map((read) =>
      read.screen === "name" ? "onboarding-2-name" : "onboarding-1-language",
    );
    step(
      "brand-onboarding",
      onboardingBrand.ok,
      `${onboardingBrand.detail} ${await layoutNote(page)} Screenshots: ${photographed.join(", ") || "none taken"}.`,
    );
    if (!walk.ok) throw new Error(walk.detail);
  }
  // T11 (11g): the Visor steps change the profile and photograph the whole window, so they need a new profile.
  const visor: VisorRun | null = fresh ? await startVisorRun(page, step, join(runDirectory, "screens")) : null;
  if (visor !== null) await runVisorFirstAgentStep(visor);
  const setup = await bridge(page, "window.openbot.getSetupState().then((value) => JSON.stringify(value))");
  report.setup.state = setup.ok ? String(setup.value) : setup.text;
  step(
    "onboarding",
    setup.ok,
    setup.ok
      ? `Setup state (${fresh ? "fresh unseeded profile" : "seeded profile"}, nothing signed in): ${String(setup.value)}.`
      : setup.text,
  );

  const agent = await bridge(
    page,
    `window.openbot.agent.createAgent(${JSON.stringify({
      name: PROBE_AGENT_NAME,
      description: "Throwaway agent for the no-upstream check.",
      avatarSeed: "e6-no-upstream",
      avatarHue: null,
      initialMessage: "Reply with only the word ok.",
      provider: "claude",
    })}).then((value) => value.id)`,
  );
  if (!agent.ok) throw new Error(`createAgent failed: ${agent.text}`);
  const agentId = String(agent.value);
  context.outputs.agentId = agentId;
  step("create-agent", true, `agent ${agentId}`);

  const marker = `ready-${randomUUID().slice(0, 6)}`;
  const sent = await bridge(
    page,
    `window.openbot.agent.sendMessage(${JSON.stringify({ agentId, text: `Reply with only the word ${marker}.` })})`,
  );
  if (!sent.ok) throw new Error(`sendMessage failed: ${sent.text}`);
  const turn = await waitForCompletedReply(page, agentId, marker, TURN_TIMEOUT_MS);
  step("claude-turn", turn?.completed === true, turn === null ? "No reply in time." : `Completed: ${turn.completed}.`);

  // Before the steps below, one of which ends the scenario early when the window is laid out wrong.
  if (visor !== null) {
    await runVisorSteps(visor, { id: agentId, name: PROBE_AGENT_NAME });
    writeExclusive(join(runDirectory, "visor-measurements.json"), `${JSON.stringify(visor.measurements, null, 2)}\n`);
  }

  const ui = await uiTranslator(page);
  const screens = join(runDirectory, "screens");
  mkdirSync(screens, { mode: 0o700, recursive: true });
  const shots: string[] = [];
  await checkServerMenu(page, ui, screens, step, []);
  // Whole-window screenshots hold whatever the profile holds: only on a profile that this run created.
  const photograph = async (name: string) => {
    if (context.freshProfile) shots.push(await shot(page, screens, name));
  };
  const shotsNote = () =>
    context.freshProfile
      ? `Screenshots: ${shots.join(", ")}.`
      : "Screenshots skipped: this run did not create the profile.";
  // The brand steps report fixed diagnostics only, also on a reused profile: see runBrandStep.
  const sidebarStep = await runBrandStep("brand-sidebar", async () => {
    await brandWaitForGone(page, SPLASH, START_TIMEOUT_MS / 4);
    // The server menu of the step before hides the rest of the window while it is open: wait for it to be gone.
    await brandWaitForGone(page, OPEN_MENU, UI_TIMEOUT_MS);
    await brandPhase("the wait for the screen to settle", () => waitForScreenToSettle(page));
    await brandPhase("the whole-window screenshot", () => photograph("sidebar"));
    const sidebarBrand = brandStepVerdict("brand-sidebar", [
      await brandPhase(`the read of ${BRAND_SCREENS.sidebar.root}`, () => readBrandScreen(page, "sidebar", ui.t)),
    ]);
    const sidebarShot = await brandScreenshot(context.freshProfile, "brand-sidebar", (name) =>
      shot(page, screens, name),
    );
    return { ok: sidebarBrand.ok, detail: `${sidebarBrand.detail} ${await layoutNote(page)} ${sidebarShot}` };
  });
  step("brand-sidebar", sidebarStep.ok, sidebarStep.detail);
  let settingsOpened = false;
  const settingsStep = await runBrandStep("brand-settings", async () => {
    await brandClick(page, SETTINGS_OPENER, UI_TIMEOUT_MS);
    settingsOpened = true;
    await sleep(SETTLE_MS);
    const root = BRAND_SCREENS["settings-general"].root;
    // The General tab first, which is the one that Settings opens on; the interface-size row is on Appearance.
    const settingsReads = [
      await brandPhase(`the read of ${root} (General)`, () => readBrandScreen(page, "settings-general", ui.t)),
    ];
    const generalShot = await brandScreenshot(context.freshProfile, "brand-settings", (name) =>
      shot(page, screens, name),
    );
    await brandClick(page, APPEARANCE_TAB, UI_TIMEOUT_MS);
    await sleep(SETTLE_MS / 4);
    settingsReads.push(
      await brandPhase(`the read of ${root} (Appearance)`, () => readBrandScreen(page, "settings-appearance", ui.t)),
    );
    const appearanceShot = await brandScreenshot(context.freshProfile, "brand-settings-appearance", (name) =>
      shot(page, screens, name),
    );
    const settingsBrand = brandStepVerdict("brand-settings", settingsReads);
    return {
      ok: settingsBrand.ok,
      detail: `${settingsBrand.detail} ${await layoutNote(page)} ${generalShot} ${appearanceShot}`,
    };
  });
  step("brand-settings", settingsStep.ok, settingsStep.detail);
  try {
    const detail = settingsOpened
      ? `Clicked the "${ui.t("app.rail.settings")}" button.`
      : await clickByName(page, ui.t("app.rail.settings"));
    if (!settingsOpened) await sleep(SETTLE_MS);
    await page
      .getByRole("tab", { name: ui.t("settings.tab.general.title"), exact: true })
      .click({ timeout: UI_TIMEOUT_MS });
    await sleep(SETTLE_MS / 4);
    await photograph("settings");
    await clickLabel(page, ui.t("settings.tab.profile.title"));
    await sleep(SETTLE_MS / 4);
    await photograph("settings-profile");
    await clickLabel(page, ui.t("settings.tab.updates.title"));
    await sleep(SETTLE_MS / 4);
    await photograph("settings-updates");
    step("settings", true, `${detail} Language "${ui.lang}". ${shotsNote()}`);
  } catch (error) {
    step("settings", false, `${errorText(error)} Language "${ui.lang}". ${shotsNote()}`);
  }
  await checkPaidSurfaces(page, ui, screens, step, context.freshProfile);
  await checkHiddenSurfaces(page, ui, screens, step);
  try {
    const windowFrom = new Date().toISOString();
    const detail = await clickByName(page, ui.t("app.rail.marketplace"));
    await page.getByText(ui.t("marketplace.title"), { exact: true }).first().waitFor({ timeout: UI_TIMEOUT_MS });
    await sleep(SETTLE_MS);
    const nav = await bridge(
      page,
      `JSON.stringify([...document.querySelectorAll(".marketplace-nav nav button")].map((item) => ({ text: item.textContent.trim(), current: item.getAttribute("aria-current") })))`,
    );
    const tabs: { text: string; current: string | null }[] = nav.ok ? JSON.parse(String(nav.value)) : [];
    const shot1 = await shot(page, screens, "marketplace");
    const onlyApps = tabs.length === 1 && tabs[0]?.text.startsWith(ui.t("marketplace.tab.apps")) === true;
    const onApps = tabs[0]?.current === "page";
    step(
      "marketplace",
      onlyApps && onApps,
      `${detail} Tabs: ${tabs.map((tab) => `${tab.text}${tab.current ? " (current)" : ""}`).join(", ") || "none read"}; expected the Apps tab alone, open on it. Screenshot: ${shot1}.`,
    );
    // Three surfaces: the Apps list, the page of an app, and the list again. Pressing Connect would reach the vendor's
    // MCP server, so the connect dialogs are covered by unit tests, not by this run.
    const surfaces: SurfaceVerdict[] = [];
    const probeSurface = async (label: string) => {
      const loaded = await bridge(page, MARKETPLACE_ICON_PROBE);
      surfaces.push({ label, ...marketplaceIconVerdict(loaded.ok ? String(loaded.value) : null) });
    };
    await probeSurface("The Apps list");
    const located = await bridge(page, FIRST_PLUGIN_ROW_TARGET);
    const target = readRowTarget(located.ok ? String(located.value) : null);
    const picked = target?.name ?? null;
    if (target === null || picked === null) {
      surfaces.push({ label: "An app page", ok: false, detail: "No app with a generated mark could be opened." });
    } else {
      // A pressed button proves nothing: wait for the page of that app, then for the list to come back, and fail if
      // either does not appear (an unchanged list would otherwise satisfy every probe).
      const wait = (expression: string, what: string) =>
        waitForPage({
          evaluate: (code) => bridge(page, code),
          sleep,
          now: () => Date.now(),
          timeoutMs: UI_TIMEOUT_MS,
          expression,
          what,
        });
      try {
        // A Playwright press: it waits until the button is stable and checks that it is what the mouse would hit, so it
        // fails where no mouse could press; a DOM click() would open the page anyway.
        await appRowButton(page).click({ timeout: UI_TIMEOUT_MS });
        await wait(pluginPageShown(picked), `the page of ${picked}`);
        await probeSurface(`The page of ${picked}`);
        await page.locator(".marketplace-nav nav button").first().click({ timeout: UI_TIMEOUT_MS });
        await wait(APPS_LIST_SHOWN, "the list again");
        await probeSurface("The Apps list again");
      } catch (error) {
        surfaces.push({ label: `The page of ${picked}`, ok: false, detail: errorText(error) });
      }
    }
    const icons = combineIconVerdicts(surfaces);
    step("marketplace-icons", icons.ok, icons.detail);
    context.outputs.marketplaceWindow = { from: windowFrom, to: new Date(Date.now() + 1_000).toISOString() };
  } catch (error) {
    step("marketplace", false, errorText(error));
  }
  // The titled pages take no mouse input of their own at desktop widths: a rule gives it back to their controls. A real
  // mouse press on each of them (Marketplace, Schedule, Usage) is the proof; a DOM click() skips hit testing.
  try {
    // A narrow window (a test of this step: pass --narrow-window) must fail the step, so the layout is measured first.
    if (NARROW_WINDOW) await page.setViewportSize({ width: 600, height: 800 });
    const layout = layoutVerdict(await measureLayout(page));
    if (!layout.ok) {
      step("page-pointer", false, layout.detail);
      return;
    }
    const results: PointerResult[] = [];
    const rails: Readonly<Record<string, string>> = {
      Marketplace: ui.t("app.rail.marketplace"),
      Schedule: ui.t("app.rail.schedule"),
      Usage: ui.t("app.rail.usage"),
    };
    for (const [pageName, regions] of Object.entries(PAGE_REGIONS)) {
      await openRailPage(page, ui.t("app.rail.more"), rails[pageName] ?? pageName);
      for (const region of regions) {
        const shown = await waitForPage({
          evaluate: (code) => bridge(page, code),
          sleep,
          now: () => Date.now(),
          timeoutMs: UI_TIMEOUT_MS,
          expression: regionShown(region),
          what: `${pageName} ${region}`,
        }).then(
          () => true,
          () => false,
        );
        const pointAnswer = shown ? await bridge(page, regionPoint(region)) : null;
        const at = pointAnswer?.ok ? readRegionPoint(String(pointAnswer.value)) : null;
        if (at === null) {
          results.push({ page: pageName, region, reached: false, landedOn: null });
          continue;
        }
        await bridge(page, ARM_POINTER_PROBE);
        await page.mouse.click(at.x, at.y);
        const read = await bridge(page, READ_POINTER_PROBE(region));
        results.push({ page: pageName, region, ...readPointer(read.ok ? String(read.value) : null) });
      }
    }
    const pointer = pointerVerdict(results);
    step("page-pointer", pointer.ok, `${layout.detail} ${pointer.detail}`);
  } catch (error) {
    step("page-pointer", false, errorText(error));
  }
}

/** What a locator reads as text, or null when it cannot be read. */
async function textOf(locator: { innerText: () => Promise<string> }): Promise<string | null> {
  try {
    return await locator.innerText();
  } catch {
    return null;
  }
}

/**
 * T9 (LIC-1): no plan, credit, purchase, referral or hosted-server offer on Settings, the workflow step menus or the
 * agent settings. The required run is in English (`paid-language`); other languages only get the amount checks.
 *
 * Two checks write to the profile: the old localStorage keys, and a probe step in a workflow. They run only on a
 * profile that this run created and owns (`owned`), and put everything back in a `finally`.
 */
async function checkPaidSurfaces(
  page: Page,
  ui: { t: ReturnType<typeof translateFor>; lang: string },
  directory: string,
  step: (name: string, ok: boolean, detail: string) => void,
  owned: boolean,
): Promise<void> {
  const record = (name: string, verdicts: readonly StepVerdict[], extra: string) =>
    step(
      name,
      verdicts.every((verdict) => verdict.ok),
      `${verdicts.map((verdict) => verdict.detail).join(" ")} ${extra}`.trim(),
    );
  const skipped = (name: string, why: string) =>
    step(
      name,
      true,
      `Skipped: ${why} This check writes to the profile, so it runs only on a profile that the run created (--fresh-profile, or phase 1 of --release-gate).`,
    );
  const language = languageVerdict(ui.lang);
  step("paid-language", language.ok, language.detail);

  if (owned) {
    const seeded = oldPreferences(Date.now());
    let previous: Readonly<Record<string, string | null>> = Object.fromEntries(seeded.map(([key]) => [key, null]));
    try {
      const planted = await bridge(page, plantExpression(seeded));
      if (!planted.ok) throw new Error(`Could not plant the old preferences: ${planted.text}`);
      previous = parseKeyValues(String(planted.value)) ?? previous;
      await page.reload();
      await waitForSplashToLeave(page).catch(() => undefined);
      await waitForWorkspace(page, ui);
      const read = await bridge(page, readExpression(seeded.map(([key]) => key)));
      const after = read.ok ? parseKeyValues(String(read.value)) : null;
      const verdict = oldPreferencesVerdict(seeded, after);
      const shot1 = await shot(page, directory, "paid-after-old-preferences");
      record(
        "old-preferences",
        [verdict],
        `The window reloaded with them and reached the workspace. Screenshot: ${shot1}.`,
      );
    } catch (error) {
      step("old-preferences", false, errorText(error));
    } finally {
      await bridge(page, restoreExpression(previous));
    }
  } else {
    skipped("old-preferences", "The profile is not one that this run created.");
  }

  try {
    await clickByName(page, ui.t("app.rail.settings"));
    await sleep(SETTLE_MS / 2);
    const expected = SETTINGS_TABS_CENTRAL_OFF.map((tab) => ui.t(tab.titleKey));
    const tabs = page
      .getByRole("tablist")
      .filter({ has: page.getByRole("tab", { name: expected[0] ?? "", exact: true }) });
    const listed = (await tabs.getByRole("tab").allInnerTexts()).map((title) => title.trim());
    const listVerdict = settingsTabsVerdict(listed, expected);
    const verdicts: StepVerdict[] = [listVerdict];
    const surfaces: Surface[] = [];
    const shots: string[] = [];
    for (const [index, title] of expected.entries()) {
      await tabs.getByRole("tab", { name: title, exact: true }).click({ timeout: UI_TIMEOUT_MS });
      await sleep(SETTLE_MS / 8);
      const selected = await tabs.getByRole("tab", { selected: true }).allInnerTexts();
      const panel = page.getByRole("tabpanel", { name: title, exact: true });
      const text = (await panel.count()) === 1 ? await textOf(panel) : null;
      verdicts.push(
        settingsPanelVerdict({
          title,
          selectedTitle: selected.length === 1 ? (selected[0]?.trim() ?? null) : null,
          panelName: (await panel.count()) === 1 ? title : null,
          text,
        }),
      );
      surfaces.push({ name: `Settings > ${title}`, text, creditsAreOffers: true });
      shots.push(await shot(page, directory, `paid-settings-${String(index + 1).padStart(2, "0")}`));
    }
    verdicts.push(paidTextVerdict(surfaces, ui.lang));
    const failed = verdicts.filter((verdict) => !verdict.ok);
    step(
      "paid-settings",
      failed.length === 0,
      failed.length === 0
        ? `${listVerdict.detail} Each of the ${expected.length} tabs opened its own panel. ${verdicts.at(-1)?.detail ?? ""} Screenshots: ${shots.join(", ")}.`
        : `${failed.map((verdict) => verdict.detail).join(" ")} Screenshots: ${shots.join(", ")}.`,
    );
  } catch (error) {
    step("paid-settings", false, errorText(error));
  }

  const addNode = ui.t("workflow.canvas.add.node");
  const openAddMenu = async () => {
    await openRailPage(page, ui.t("app.rail.more"), ui.t("app.rail.workflows"));
    await sleep(SETTLE_MS / 4);
    await page.getByRole("button", { name: addNode, exact: true }).first().click({ timeout: UI_TIMEOUT_MS });
    const menu = page.getByRole("menu", { name: addNode });
    await menu.waitFor({ timeout: UI_TIMEOUT_MS });
    return menu;
  };
  try {
    const menu = await openAddMenu();
    const items = await menu.getByRole("menuitem").allInnerTexts();
    const groups = await menu.getByRole("group").count();
    const menuShot = await shot(page, directory, "paid-workflow-step-menu");
    const menuVerdict = addMenuVerdict(items, groups);
    const textVerdict = paidTextVerdict(
      [{ name: "Add node menu", text: await textOf(menu), creditsAreOffers: true }],
      ui.lang,
    );
    await page.keyboard.press("Escape");
    record("paid-step-menu", [menuVerdict, textVerdict], `Screenshot: ${menuShot}.`);
  } catch (error) {
    step("paid-step-menu", false, errorText(error));
  }

  if (owned) {
    // A new image step shows its models in the composer: no model that is paid for with credits may be listed.
    const steps = page.locator("article.wfn-node");
    let nodesBefore = -1;
    let verdicts: StepVerdict[] = [];
    let shotPath = "";
    let failure: string | null = null;
    try {
      const menu = await openAddMenu();
      nodesBefore = await steps.count();
      await menu
        .getByRole("menuitem", { name: ui.t("workflow.image.title"), exact: true })
        .click({ timeout: UI_TIMEOUT_MS });
      await sleep(SETTLE_MS / 4);
      await steps.last().click({ timeout: UI_TIMEOUT_MS });
      await sleep(SETTLE_MS / 8);
      // The step has two model buttons: a display-only one on the card (it takes no pointer input) and the one in the
      // composer under the selected card, which is the last in the page.
      await page.locator("button.wfn-media-pill").last().click({ timeout: UI_TIMEOUT_MS });
      const picker = page.getByRole("dialog").last();
      await picker.waitFor({ timeout: UI_TIMEOUT_MS });
      shotPath = await shot(page, directory, "paid-workflow-model-picker");
      verdicts = [
        paidTextVerdict([{ name: "Image model picker", text: await textOf(picker), creditsAreOffers: false }], ui.lang),
      ];
      const viewport = page.viewportSize();
      await page.mouse.click((viewport?.width ?? 1200) - 12, Math.round((viewport?.height ?? 800) / 2));
      await sleep(SETTLE_MS / 8);
    } catch (error) {
      failure = errorText(error);
    } finally {
      // Whatever happened, the probe step must not stay in the profile (autosave keeps it).
      let removed = nodesBefore < 0;
      for (let attempt = 0; attempt < 3 && !removed; attempt += 1) {
        try {
          await page.keyboard.press("Escape");
          await steps.last().click({ timeout: UI_TIMEOUT_MS });
          await page
            .getByRole("button", {
              name: new RegExp(`^${ui.t("workflow.node.toolbar.delete").replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}`, "u"),
            })
            .first()
            .click({ timeout: UI_TIMEOUT_MS });
          await sleep(SETTLE_MS / 8);
        } catch {}
        removed = (await steps.count()) <= nodesBefore;
      }
      const leftover = removed
        ? ""
        : ` The probe step is still in the workflow (${await steps.count()} steps, ${nodesBefore} before).`;
      const detail = `${failure ?? ""}${leftover} Screenshot: ${shotPath}.`;
      record(
        "paid-model-list",
        [
          {
            ok: failure === null && removed && verdicts.length > 0,
            detail:
              failure === null && removed
                ? "The image step's model list was read and the probe step was removed again."
                : detail,
          },
          ...verdicts,
        ],
        failure === null && removed ? `Screenshot: ${shotPath}.` : "",
      );
    }
  } else {
    skipped("paid-model-list", "The profile is not one that this run created.");
  }

  try {
    await openRailPage(page, ui.t("app.rail.more"), ui.t("app.rail.agents"));
    await sleep(SETTLE_MS / 4);
    await page
      .getByRole("button", { name: /^E6 no-upstream probe\./u })
      .first()
      .click({ timeout: UI_TIMEOUT_MS });
    await page
      .getByRole("button", { name: ui.t("conversation.header.settings"), exact: true })
      .click({ timeout: UI_TIMEOUT_MS });
    const panel = page.getByRole("complementary", { name: ui.t("agentSettings.label"), exact: true });
    await panel.waitFor({ timeout: UI_TIMEOUT_MS });
    await sleep(SETTLE_MS / 4);
    const agentShot = await shot(page, directory, "paid-agent-settings");
    const verdict = paidTextVerdict(
      [{ name: "Agent settings", text: await textOf(panel), creditsAreOffers: true }],
      ui.lang,
    );
    step("paid-agent-settings", verdict.ok, `${verdict.detail} Screenshot: ${agentShot}.`);
  } catch (error) {
    step("paid-agent-settings", false, errorText(error));
  }
}

/**
 * T14 (HIDE-1): what the window shows of the features that are hidden: the sections of the Server Settings modal (opened
 * with a real pointer from the footer's server menu), the pages of the rail and its More menu, the connector apps of
 * the Marketplace Apps list, and the item types of the Vault panel. Each is compared with an exact list from
 * `e6-hidden-surfaces.ts`. The steps only read, so they run on any profile.
 */
async function checkHiddenSurfaces(
  page: Page,
  ui: { t: ReturnType<typeof translateFor> },
  directory: string,
  step: (name: string, ok: boolean, detail: string) => void,
): Promise<void> {
  const tabsOf = async (list: ReturnType<Page["getByRole"]>) =>
    (await list.getByRole("tab").allInnerTexts()).map((text) => text.trim()).filter((text) => text !== "");
  // textContent, not innerText: the rows of the tabs that are not open are not rendered, and their innerText is empty.
  const copyTexts = (selector: string) =>
    page.locator(selector).evaluateAll((elements) => elements.map((element) => (element.textContent ?? "").trim()));
  try {
    await waitForSplashToLeave(page);
    await page.locator(".window-rail-server, .sidebar-server-name").first().click({ timeout: UI_TIMEOUT_MS });
    await page
      .getByRole("menuitem", { name: ui.t("server.rail.settings"), exact: true })
      .first()
      .click({ timeout: UI_TIMEOUT_MS });
    const sections = page.getByRole("tablist", { name: ui.t("server.settings.sections"), exact: true });
    await sections.waitFor({ timeout: UI_TIMEOUT_MS });
    await sleep(SETTLE_MS / 4);
    const listed = await tabsOf(sections);
    const settingsShot = await shot(page, directory, "hidden-server-settings");
    const verdict = serverSettingsVerdict(listed, ui.t);
    step("hidden-server-settings", verdict.ok, `${verdict.detail} Screenshot: ${settingsShot}.`);
    try {
      await sections
        .getByRole("tab", { name: ui.t("server.settings.vaultTitle"), exact: true })
        .click({ timeout: UI_TIMEOUT_MS });
      const types = page.getByRole("tablist", { name: ui.t("vault.filter.label"), exact: true });
      await types.waitFor({ timeout: UI_TIMEOUT_MS });
      await sleep(SETTLE_MS / 4);
      const vaultShot = await shot(page, directory, "hidden-vault-tabs");
      const typeTabs = await tabsOf(types);
      const vault = vaultTabsVerdict(typeTabs, ui.t);
      const allCount = Number(/\s(\d+)$/u.exec(typeTabs[0] ?? "")?.[1] ?? Number.NaN);
      const copy = vaultCopyVerdict(
        {
          // Only the intro and the empty-state rows: never an item row, which holds the user's own text.
          intro: await copyTexts(VAULT_COPY_SELECTORS.intro),
          empty: await copyTexts(VAULT_COPY_SELECTORS.empty),
          allCount: Number.isNaN(allCount) ? null : allCount,
          headerNew: await page.getByText(ui.t("server.settings.vaultDescriptionNoCards"), { exact: true }).count(),
          headerOld: await page.getByText(ui.t("server.settings.vaultDescription"), { exact: true }).count(),
        },
        ui.t,
      );
      step("hidden-vault-tabs", vault.ok && copy.ok, `${vault.detail} ${copy.detail} Screenshot: ${vaultShot}.`);
    } catch (error) {
      step("hidden-vault-tabs", false, errorText(error));
    }
  } catch (error) {
    step("hidden-server-settings", false, errorText(error));
  } finally {
    await page.keyboard.press("Escape").catch(() => undefined);
    await sleep(SETTLE_MS / 8);
  }

  try {
    const names = async (locator: ReturnType<Page["locator"]>) =>
      locator.evaluateAll((elements) =>
        elements.map((element) => (element.getAttribute("aria-label") ?? element.textContent ?? "").trim()),
      );
    const rail = page.getByRole("navigation", { name: ui.t("app.rail.label"), exact: true });
    const railNames = await names(rail.getByRole("button"));
    const more = rail.getByRole("button", { name: ui.t("app.rail.more"), exact: true });
    let moreNames: string[] = [];
    if ((await more.count()) > 0) {
      await more.first().click({ timeout: UI_TIMEOUT_MS });
      const menu = page.getByRole("menu").first();
      await menu.waitFor({ timeout: UI_TIMEOUT_MS });
      moreNames = await names(menu.getByRole("menuitem"));
      await page.keyboard.press("Escape");
    }
    const railShot = await shot(page, directory, "hidden-rail");
    const verdict = railVerdict([...railNames, ...moreNames], ui.t);
    step("hidden-rail", verdict.ok, `${verdict.detail} Screenshot: ${railShot}.`);
  } catch (error) {
    step("hidden-rail", false, errorText(error));
  }

  try {
    await clickByName(page, ui.t("app.rail.marketplace"));
    await page.getByText(ui.t("marketplace.title"), { exact: true }).first().waitFor({ timeout: UI_TIMEOUT_MS });
    await sleep(SETTLE_MS);
    const apps = await page.locator(".marketplace-app-row-name").allInnerTexts();
    const appsShot = await shot(page, directory, "hidden-marketplace-apps");
    const verdict = marketplaceAppsVerdict(apps, ui.t);
    step("hidden-marketplace-apps", verdict.ok, `${verdict.detail} Screenshot: ${appsShot}.`);
  } catch (error) {
    step("hidden-marketplace-apps", false, errorText(error));
  }
}

async function runLaunch(spec: LaunchSpec): Promise<LaunchOutcome> {
  const home = homedir();
  const runId = randomUUID();
  const runDirectory = createRunDirectory(PROJECT_ROOT, runId);
  const requestLogPath = join(runDirectory, REQUEST_LOG_FILE);
  const reportPath = join(runDirectory, REPORT_FILE);
  const runnerLogPath = join(runDirectory, RUNNER_LOG_FILE);
  const ipcLogPath = ipcCallLogFile(requestLogPath);
  writeExclusive(requestLogPath, "");
  const sink = await startAnalyticsSink();
  openSink = sink;
  const appDataRoot = resolveDevelopmentAppDataRoot();
  const freshNames =
    spec.profile.kind === "shared"
      ? spec.profile.names
      : spec.profile.fresh
        ? freshProfileNames(PROJECT_ROOT, runId, appDataRoot)
        : null;
  const ownsProfile = spec.profile.kind === "own";
  let fresh: FreshProfile | null = null;
  const overrides = {
    ...(freshNames?.env ?? {}),
    OPENBOT_API_PORT: String(AUTH_API_PORT),
    OPENBOT_DEV_STRIPE_API_BASE: "http://127.0.0.1:9",
    OPENBOT_ANALYTICS_CAPTURE_URL: sink.url,
    [REQUEST_LOG_ENV]: requestLogPath,
  };
  const report: RunReport = {
    git: readGitState(PROJECT_ROOT),
    startedAt: new Date().toISOString(),
    finishedAt: null,
    runId,
    worktree: PROJECT_ROOT,
    outcome: "failed",
    passed: false,
    interrupted: null,
    steps: [],
    ownership: { runnerPid: null, instancePid: null, descendantOfRunner: false, tokenSeenInPid: null },
    setup: { state: "not read" },
    runDirectory,
    requestLog: {
      path: REQUEST_LOG_FILE,
      headerSeen: false,
      entries: 0,
      skippedLines: 0,
      droppedEntries: 0,
      invalidHosts: 0,
      byInitiator: {},
      byVia: {},
      hosts: [],
    },
    lsof: {
      forkProcesses: 0,
      samples: 0,
      pathsChecked: 0,
      emptySamples: 0,
      failedSamples: 0,
      peers: [],
      peerClasses: {},
      electronGaps: [],
      openFilesUnderOpenBotRoots: [],
      processes: {},
    },
    listeners: { all: [], allInterfaces: [] },
    analytics: { sink: sink.url, requests: 0 },
    environment: { overrides: safeOverrides(overrides), freeKbBefore: freeKilobytes(home), freeKbAfter: 0 },
    stopError: null,
    collectError: null,
    redactions: { invalidHostsInText: 0 },
    survivors: { checked: 0, pids: [] },
    limits: [
      "The request log lists the host of what the main process and the app windows ask for through Chromium, fetch, node:http and ws, with the path only for a short list of fixed routes; every other path is left out. Utility processes (the database and voice hosts) and the embedded browser's tab sessions are not logged.",
      "Requests from child processes (claude, codex, opencode, cursor-agent, git, ssh, uv, python) never appear in the request log; they show up only in the lsof peers, with their command names.",
      "lsof samples every 1.5 s, so a connection that opens and closes between two samples is missed.",
      "An Electron peer is attributed only by Chromium's own remote address in the request log (proof) or by an exact DNS answer for a logged host that the run recorded while the app ran (corroboration, not proof). A lookup made after the run, or an address in the same network block, counts for nothing.",
      "This run reports only. No host is judged here.",
    ],
  };
  const step = (name: string, ok: boolean, detail: string) => {
    report.steps.push({ name, ok, detail: redactDiagnostic(detail, home, 400) });
    logger.info(`${ok ? "ok" : "FAILED"} ${name}: ${redactDiagnostic(detail, home, 400)}`);
  };

  if (report.environment.freeKbBefore < MIN_FREE_KB) {
    step(
      "disk",
      false,
      `Only ${Math.round(report.environment.freeKbBefore / 1024 / 1024)} GiB free; at least 5 GiB are needed.`,
    );
    report.finishedAt = new Date().toISOString();
    writeExclusive(reportPath, serializeReport(report, home));
    await sink.close();
    return {
      report,
      reportPath,
      runDirectory,
      ownershipEstablished: false,
      stopOk: false,
      survivorsClear: true,
      outputs: { agentId: null, marketplaceWindow: null },
    };
  }

  if (freshNames !== null && ownsProfile) {
    fresh = await runOrClose(sink, () => reserveFreshProfile(PROJECT_ROOT, runId, appDataRoot));
    step(
      "fresh-profile",
      true,
      `Reserved ${fresh.userDataDir} (device ${fresh.identity.dev}, inode ${fresh.identity.ino}); it is removed only after a clean, owned stop.`,
    );
  }
  writeExclusive(runnerLogPath, "");
  const logFile = openSync(runnerLogPath, "a");
  const runner = spawn("bun", ["run", "dev"], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, ...overrides, E6_NO_UPSTREAM_RUN: runId },
    stdio: ["ignore", logFile, logFile],
    detached: false,
  });
  closeSync(logFile);
  const runnerPid = runner.pid;
  if (runnerPid === undefined) throw new Error("bun run dev did not start.");
  report.ownership.runnerPid = runnerPid;
  step("start", true, `bun run dev, runner pid ${runnerPid}, log ${runnerLogPath}`);

  const dns = new DuringRunDns(
    () => readFileSync(requestLogPath, "utf8"),
    withTimeout(async (name) => (await lookup(name, { all: true })).map((item) => item.address)),
  );
  let devStopLog: string[] = [];
  let stackSnapshot: StackCapture | undefined;
  const lifecycle = new RunLifecycle(
    async () => {
      dns.seal();
      const result = await stopOwnedApp(runnerPid, realStopDeps(runnerPid), 15_000, stackSnapshot);
      devStopLog = result.log;
      return result;
    },
    async () => [],
  );
  const sampler = new ForkSampler({
    rootPid: runnerPid,
    ownPid: process.pid,
    isProtected: (path) => isInstalledOpenBotPath(path),
    skipPrefixes: [`${PROJECT_ROOT}/node_modules/`],
  });
  sampler.start();
  dns.start();

  const collect = async () => {
    await sampler.stop();
    const answers = await dns.stop();
    await sampler.resolveNames();
    const parsed = parseRequestLog(readFileSync(requestLogPath, "utf8"));
    if (outputs.marketplaceWindow !== null) {
      marketplaceRequests = marketplaceRequestVerdict({
        entries: parsed.entries,
        window: outputs.marketplaceWindow,
        iconHosts: catalogIconHosts(readFileSync(MARKETPLACE_CATALOG_SOURCE, "utf8")),
      });
    }
    report.requestLog = {
      path: REQUEST_LOG_FILE,
      headerSeen: parsed.header !== null,
      entries: parsed.entries.length,
      skippedLines: parsed.skippedLines,
      droppedEntries: parsed.droppedEntries,
      invalidHosts: parsed.invalidHosts,
      byInitiator: count(parsed.entries.map((entry) => entry.initiator)),
      byVia: count(parsed.entries.map((entry) => entry.via)),
      hosts: summarizeHosts(parsed.entries),
    };
    const peers = crossCheckPeers(
      sampler.peers.map((peer) => ({
        host: peer.host,
        port: peer.port,
        pids: peer.pids,
        commands: peer.commands.map((command) => summarizeCommand(command, home)),
        name: peer.name,
      })),
      parsed.entries,
      answers,
    );
    report.lsof = {
      forkProcesses: sampler.pids.length,
      samples: sampler.samples,
      pathsChecked: sampler.pathsChecked,
      emptySamples: sampler.emptySamples,
      failedSamples: sampler.failedSamples,
      peers,
      peerClasses: countClasses(peers),
      electronGaps: peers
        .filter((peer) => peer.classification === "gap: Electron peer with no log entry")
        .map((peer) => `${peer.host}:${peer.port}${peer.name ? ` (${peer.name})` : ""}`),
      openFilesUnderOpenBotRoots: sampler.openFileHits,
      processes: Object.fromEntries(
        Object.entries(sampler.commands).map(([pid, command]) => [pid, summarizeCommand(command, home)]),
      ),
    };
    report.analytics.requests = sink.requests.length;
    report.environment.freeKbAfter = freeKilobytes(home);
  };

  const confirmStop = async (stop: { ok: boolean; detail: string }) => {
    // The step keeps the error lines; everything that dev:stop printed goes to a file of the run.
    if (devStopLog.some((entry) => entry.trim() !== "")) {
      const file = writeNewFile(runDirectory, "dev-stop", serializeDiagnosticFile({ runs: devStopLog }, home));
      stop = { ...stop, detail: `${stop.detail} Full dev:stop output: ${file}.` };
    }
    report.survivors.checked = sampler.pids.length;
    report.survivors.pids = await findSurvivors(sampler.pids, realStopDeps(runnerPid));
    const clear = report.survivors.pids.length === 0;
    step(
      "stop",
      stop.ok && clear,
      clear
        ? `${stop.detail} All ${report.survivors.checked} sampled fork processes are gone.`
        : `${stop.detail} ${report.survivors.pids.length} of ${report.survivors.checked} sampled fork processes still run: ${report.survivors.pids.join(", ")}.`,
    );
    if (fresh !== null && ownsProfile) {
      const cleanup = removeFreshProfile(fresh, appDataRoot, {
        ownershipEstablished,
        stopSucceeded: stop.ok,
        survivorsClear: clear,
      });
      step("fresh-profile-cleanup", cleanup.removed, cleanup.detail);
    }
  };

  const signalHandlers: Array<[NodeJS.Signals, () => void]> = [];
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    const handler = () => {
      void lifecycle.interrupt(
        signal,
        async (interrupted) => {
          report.interrupted = { signal: interrupted.signal };
          report.outcome = "interrupted";
          report.stopError = interrupted.stop.error;
          step("interrupted", false, `Received ${interrupted.signal}; the run was stopped.`);
          try {
            await collect();
          } catch (error) {
            step("collect", false, errorText(error));
          }
          await confirmStop(interrupted.stop);
          report.finishedAt = new Date().toISOString();
          const written = writeNewFile(runDirectory, "report-interrupted", serializeReport(report, home));
          logger.info(`INTERRUPTED. Report: ${written}`);
        },
        (code) => process.exit(code),
      );
    };
    signalHandlers.push([signal, handler]);
    process.on(signal, handler);
  }

  const outputs: ScenarioContext["outputs"] = { agentId: null, marketplaceWindow: null };
  let marketplaceRequests: IconVerdict | null = null;
  let ownershipEstablished = false;
  let finished: Awaited<ReturnType<typeof lifecycle.finish>> | null = null;
  let recordedApiPort: number | null = null;
  try {
    const instance = await waitForInstance(runnerPid, START_TIMEOUT_MS);
    const rows = processRows();
    recordedApiPort = recordedAuthApiPort(readAllDevStackRecords(), {
      projectRoot: PROJECT_ROOT,
      owns: (pid) => isDescendant(pid, runnerPid, rows),
    });
    const holder = (chainBelow(instance.pid, runnerPid, rows) ?? []).find((pid) => processEnvironmentHas(pid, runId));
    report.ownership.instancePid = instance.pid;
    report.ownership.descendantOfRunner = isDescendant(instance.pid, runnerPid, rows);
    report.ownership.tokenSeenInPid = holder ?? null;
    requireOwnership({
      rows,
      ownPid: process.pid,
      runnerPid,
      instancePid: instance.pid,
      instanceProjectRoot: instance.projectRoot,
      projectRoot: PROJECT_ROOT,
      tokenSeen: holder !== undefined,
    });
    ownershipEstablished = true;
    // The stack is alive: its identity and service process groups are kept now, because its supervisor removes the
    // registry while it shuts down, and the stop is judged by these groups.
    stackSnapshot = snapshotStack(runnerPid) ?? undefined;
    step(
      "instance",
      true,
      `debugging port ${instance.remoteDebuggingPort}, renderer ${instance.rendererPort}; runner ${runnerPid} started by this run, app ${instance.pid} below it, token seen in pid ${holder}.`,
    );
    const session = await connectWhenReady(instance, CONNECT_TIMEOUT_MS);
    try {
      const page = session.page;
      await spec.scenario({ page, step, runDirectory, home, report, freshProfile: freshNames !== null, outputs });
      const runLsof = (args: string[]): LsofRun => {
        const run = spawnSync("lsof", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
        return { status: run.status, failed: run.error !== undefined, output: run.stdout, stderr: run.stderr };
      };
      const listening = listListeners({
        pids: () => {
          const rows = processRows();
          return rows.filter((row) => isDescendant(row.pid, runnerPid, rows)).map((row) => row.pid);
        },
        lsof: (pids) => runLsof(["-nP", "-a", "-iTCP", "-sTCP:LISTEN", "-p", pids.join(","), "-F", "pcn"]),
        inventory: (pid) => runLsof(["-nP", "-p", String(pid), "-T", "s", "-F", "pcfPTn"]),
        pidState,
      });
      // Every lsof run, with its exit and its stderr, goes to a file of the run, so that a scan that exited 0 with
      // warnings can be audited and a scan that was settled by inventories can be re-judged.
      const diagnostics = writeNewFile(
        runDirectory,
        "listeners",
        serializeDiagnosticFile(
          { method: listening.method, attempts: listening.attempts, log: listening.log, runs: listening.runs },
          home,
        ),
      );
      const listeners = mergeListeners(listening.output, listening.outputs, parseListeners);
      report.listeners = { all: listeners, allInterfaces: listeners.filter((item) => item.scope === "all interfaces") };
      step(
        "listeners",
        true,
        `${listeners.length} listening sockets, ${report.listeners.allInterfaces.length} on all interfaces; listing by ${listening.method}${listening.attempts > 1 || listening.method === "inventory" ? `: ${listening.log.join("; ")}` : ""}. Every lsof run: ${diagnostics}.`,
      );
      const listenerVerdict = appListenerVerdict(
        { status: listening.status, failed: listening.failed, output: listening.output },
        listeners,
      );
      step("app-listeners", listenerVerdict.ok, listenerVerdict.detail);
      const devVerdict = devServiceListenerVerdict(
        { status: listening.status, failed: listening.failed, output: listening.output },
        listeners,
      );
      step("dev-listeners", devVerdict.ok, devVerdict.detail);
      await dns.flush();
    } finally {
      await session.close();
    }
  } catch (error) {
    step("run", false, errorText(error));
  } finally {
    finished = await lifecycle.finish();
    report.stopError = finished.stop.error;
  }

  await sleep(2_000);
  await finishRun({
    collect,
    confirmStop: () => confirmStop(finished?.stop ?? { ok: false, detail: "The stop did not run." }),
    closeSink: () => sink.close(),
    summarize: () => {
      step(
        "request-log",
        report.requestLog.headerSeen && report.requestLog.entries > 0,
        `${report.requestLog.entries} requests to ${report.requestLog.hosts.length} hosts; ${report.requestLog.skippedLines} unreadable lines, ${report.requestLog.droppedEntries} entries dropped, ${report.requestLog.invalidHosts} with an invalid host.`,
      );
      const gaps = peerGaps(report.lsof.peers);
      step(
        "lsof",
        report.lsof.forkProcesses > 0 &&
          report.lsof.samples > 0 &&
          report.lsof.emptySamples === 0 &&
          report.lsof.failedSamples === 0 &&
          gaps.length === 0,
        `${report.lsof.forkProcesses} fork processes, ${report.lsof.samples} samples, ${report.lsof.peers.length} remote peers, ${report.lsof.peerClasses["in the request log"] ?? 0} matched exactly to a logged remote address, ${report.lsof.peerClasses["corroborated by DNS answers recorded during the run (not proof)"] ?? 0} corroborated by DNS answers recorded during the run, ${gaps.length} not attributed${gaps.length > 0 ? ` (${gaps.map((peer) => `${peer.host}:${peer.port}`).join(", ")})` : ""}.`,
      );
      const ipcVerdict = noCentralIpcVerdict({
        mainLog: existsSync(runnerLogPath) ? readFileSync(runnerLogPath, "utf8") : null,
        ipcLog: existsSync(ipcLogPath) ? readFileSync(ipcLogPath, "utf8") : null,
      });
      step("no-central-ipc", ipcVerdict.ok, ipcVerdict.detail);
      const forbidden = forbiddenHosts(
        report.requestLog.hosts.map((entry) => entry.host),
        { authApiPorts: [AUTH_API_PORT, ...(recordedApiPort === null ? [] : [recordedApiPort])] },
      );
      step(
        "auth-api-port",
        recordedApiPort !== null,
        recordedApiPort === null
          ? "The port that dev-services bound for the Auth API could not be read, so a request to it could not be told apart."
          : `The Auth API was bound on port ${recordedApiPort} (preferred ${AUTH_API_PORT}).`,
      );
      step(
        "no-central-contact",
        forbidden.length === 0 && sink.requests.length === 0 && recordedApiPort !== null,
        forbidden.length === 0 && sink.requests.length === 0 && recordedApiPort !== null
          ? "No request to an OpenBot service, a nightly-labs path, the local Auth API or the analytics sink."
          : `Forbidden contact: ${[...forbidden, ...(sink.requests.length > 0 ? [`${sink.requests.length} analytics sink requests`] : [])].join(", ")}.`,
      );
      if (marketplaceRequests !== null) {
        step("marketplace-requests", marketplaceRequests.ok, marketplaceRequests.detail);
      }
      const required = [
        ...(freshNames === null || !ownsProfile ? [] : ["fresh-profile", "fresh-onboarding", "fresh-profile-cleanup"]),
        "start",
        "instance",
        "stop",
        "request-log",
        "lsof",
        "app-listeners",
        "dev-listeners",
        "auth-api-port",
        "no-central-ipc",
        "no-central-contact",
        ...spec.required,
      ];
      report.passed =
        report.collectError === null &&
        required.every((name) => report.steps.some((entry) => entry.name === name && entry.ok));
      report.outcome = report.passed ? "passed" : "failed";
    },
    writeReport: () => {
      report.finishedAt = new Date().toISOString();
      writeExclusive(reportPath, serializeReport(report, home));
      logger.info(`${spec.label ? `${spec.label}: ` : ""}${report.outcome.toUpperCase()}. Report: ${reportPath}`);
    },
    fail: (stage, message) => {
      if (stage === "collect") report.collectError = redactDiagnostic(message, home, 400);
      step(stage === "summary" ? "summary" : stage, false, message);
    },
  });
  for (const [signal, handler] of signalHandlers) process.off(signal, handler);
  return {
    report,
    reportPath,
    runDirectory,
    ownershipEstablished,
    stopOk: finished?.stop.ok === true,
    survivorsClear: report.survivors.checked > 0 && report.survivors.pids.length === 0,
    outputs,
  };
}

/** The generated catalog, read for the hosts that vendors serve icons from. */
const MARKETPLACE_CATALOG_SOURCE = join(
  PROJECT_ROOT,
  "src/renderer/src/features/settings/marketplace-plugin-catalog.ts",
);

const BASE_REQUIRED = [
  "onboarding",
  "create-agent",
  "claude-turn",
  "server-menu",
  "settings",
  "paid-language",
  "paid-settings",
  "paid-step-menu",
  "paid-agent-settings",
  "hidden-server-settings",
  "hidden-vault-tabs",
  "hidden-rail",
  "hidden-marketplace-apps",
  "brand-sidebar",
  "brand-settings",
  "marketplace",
  "marketplace-icons",
  "marketplace-requests",
  "page-pointer",
] as const;
// These write to the profile or photograph what it holds, so they run only on a profile that the run created.
const FRESH_PROFILE_REQUIRED = [
  "old-preferences",
  "paid-model-list",
  "brand-onboarding",
  ...VISOR_REQUIRED_STEPS,
] as const;
const DEFAULT_REQUIRED: readonly string[] = FRESH_PROFILE
  ? [...BASE_REQUIRED, ...FRESH_PROFILE_REQUIRED]
  : BASE_REQUIRED;

async function main(): Promise<void> {
  const outcome = await runLaunch({
    profile: { kind: "own", fresh: FRESH_PROFILE },
    scenario: (context) => defaultScenario(context, { realFirstRun: false }),
    required: DEFAULT_REQUIRED,
  });
  process.exitCode = outcome.report.passed ? 0 : 1;
}

async function waitForWorkspace(page: Page, ui: { t: ReturnType<typeof translateFor> }): Promise<void> {
  const settings = page.getByRole("button", { name: ui.t("app.rail.settings"), exact: true }).first();
  await settings.waitFor({ timeout: START_TIMEOUT_MS / 4 });
}

function phaseTwoScenario(input: {
  planted: Awaited<ReturnType<typeof plantSavedState>>;
  agentId: string;
  userDataDir: string;
  tripwire: Tripwire;
}): (context: ScenarioContext) => Promise<void> {
  return async ({ page, step, runDirectory, report }) => {
    const ui = await uiTranslator(page);
    await waitForWorkspace(page, ui);
    const setup = await bridge(page, "window.openbot.getSetupState().then((value) => JSON.stringify(value))");
    report.setup.state = setup.ok ? String(setup.value) : setup.text;
    step(
      "onboarding",
      setup.ok && String(setup.value).includes('"completed":true'),
      `The second launch on the same profile went to the workspace with no first-run screen. Setup state: ${report.setup.state}.`,
    );
    const context = {
      planted: input.planted,
      agentId: input.agentId,
      userDataDir: input.userDataDir,
      inviteApiUrl: input.tripwire.inviteApiUrl,
    };
    try {
      step("planted-state", true, await proveSavedStateIsLoadedAndAsleep(page, context));
    } catch (error) {
      step("planted-state", false, errorText(error));
    }
    for (const probe of await probeRemoteOperations(page, context)) step(probe.name, probe.ok, probe.detail);
    try {
      step("local-owner", true, await exerciseLocalOwner(page));
    } catch (error) {
      step("local-owner", false, errorText(error));
    }
    const screens = join(runDirectory, "screens");
    mkdirSync(screens, { mode: 0o700, recursive: true });
    await checkServerMenu(page, ui, screens, step, [PLANTED_SERVER_NAME]);
    step(
      "tripwire",
      input.tripwire.hits.length === 0,
      input.tripwire.hits.length === 0
        ? `Nothing contacted the planted server's address ${input.tripwire.url} (also reached as localhost by the join probe).`
        : `The planted server's address was contacted ${input.tripwire.hits.length} times: ${input.tripwire.hits.join(", ")}.`,
    );
  };
}

const PHASE_ONE_REQUIRED = ["fresh-onboarding", ...BASE_REQUIRED, ...FRESH_PROFILE_REQUIRED] as const;
const PHASE_TWO_REQUIRED = [
  "onboarding",
  "planted-state",
  ...REMOTE_PROBE_STEPS,
  "local-owner",
  "server-menu",
  "tripwire",
] as const;

function phaseResult(label: string, outcome: LaunchOutcome): PhaseResult {
  return {
    label,
    passed: outcome.report.passed,
    runDirectory: outcome.runDirectory,
    reportPath: outcome.reportPath,
    outcome: outcome.report.outcome,
    failedSteps: outcome.report.steps.filter((entry) => !entry.ok).map((entry) => entry.name),
    ownershipEstablished: outcome.ownershipEstablished,
    stopOk: outcome.stopOk,
    survivorsClear: outcome.survivorsClear,
    agentId: outcome.outputs.agentId,
    git: outcome.report.git,
  };
}

// One invocation, two launches on one profile (the order and the teardown rules are in e6-release-gate.ts). Phase 1 is
// a first run, driven through the real screens. Between the phases, with the app stopped, the script plants what an
// older build left. Phase 2 must leave all of it asleep.
async function releaseGate(): Promise<void> {
  const home = homedir();
  const gateRunId = randomUUID();
  const gateDirectory = createRunDirectory(PROJECT_ROOT, gateRunId);
  const appDataRoot = resolveDevelopmentAppDataRoot();
  const names = freshProfileNames(PROJECT_ROOT, gateRunId, appDataRoot);
  const held: { tripwire: Tripwire | null } = { tripwire: null };
  const result = await runGate<FreshProfile, Awaited<ReturnType<typeof plantSavedState>>>({
    gitState: () => readGitState(PROJECT_ROOT),
    startTripwire: async () => {
      const tripwire = await startTripwire();
      held.tripwire = tripwire;
      return {
        url: tripwire.url,
        ipv6: tripwire.ipv6,
        connections: () => tripwire.connections,
        hits: () => tripwire.hits,
        close: () => tripwire.close(),
      };
    },
    reserveProfile: () => reserveFreshProfile(PROJECT_ROOT, gateRunId, appDataRoot),
    profilePath: (profile) => profile.userDataDir,
    runPhase: async (label, { profile, agentId, planted }) => {
      if (label === "phase 1") {
        const first = await runLaunch({
          profile: { kind: "shared", names },
          scenario: (context) => defaultScenario(context, { realFirstRun: true }),
          required: PHASE_ONE_REQUIRED,
          label,
        });
        return phaseResult(label, first);
      }
      if (planted === null || agentId === null || held.tripwire === null) {
        throw new Error("Phase 2 needs the planted state, the agent of phase 1 and the tripwire.");
      }
      const second = await runLaunch({
        profile: { kind: "shared", names },
        scenario: phaseTwoScenario({ planted, agentId, userDataDir: profile.userDataDir, tripwire: held.tripwire }),
        required: PHASE_TWO_REQUIRED,
        label,
      });
      return phaseResult(label, second);
    },
    plant: async (profile, agentId, tripwire) => {
      const planted = await plantSavedState({ userDataDir: profile.userDataDir, agentId, tripwireUrl: tripwire.url });
      return {
        detail: `Planted a webhook routine (${planted.routineId}), a webhook workflow (${planted.workflowId}) and the saved remote server ${planted.serverId} with the app's own stores, while the app was stopped.`,
        verified: `Read back through the app's own stores before phase 2: ${planted.verified.join("; ")}.`,
        value: planted,
      };
    },
    removeProfile: (profile, state) => removeFreshProfile(profile, appDataRoot, state),
  });
  const file = join(gateDirectory, "release-gate.json");
  writeExclusive(
    file,
    `${JSON.stringify(
      {
        runId: gateRunId,
        worktree: PROJECT_ROOT,
        passed: result.passed,
        profile: result.profile,
        tripwire: result.tripwire,
        git: result.git,
        phases: result.phases.map((phase) => ({
          label: phase.label,
          runDirectory: phase.runDirectory,
          passed: phase.passed,
          failedSteps: phase.failedSteps,
        })),
        summary: result.summary,
      },
      null,
      2,
    ).replaceAll(home, "~")}\n`,
  );
  logger.info(`${result.passed ? "PASSED" : "FAILED"}. Release gate: ${file}`);
  process.exitCode = result.passed ? 0 : 1;
}

async function reanalyzeReport(input: string): Promise<void> {
  const home = homedir();
  const found = resolveRunInput(PROJECT_ROOT, input);
  const stored = sanitizeSavedReport(JSON.parse(readFileSync(found.reportPath, "utf8")), home);
  const logText = readFileSync(found.requestLogPath, "utf8");
  const next = reanalyze(stored, logText);
  const written = writeNewFile(found.runDirectory, "report-reanalyzed", serializeReport(next, home));
  logger.info(`Reanalyzed ${found.reportPath} without starting the app. Report: ${written}`);
}

const mode = selectMode(process.argv);
if (mode.kind === "reanalyze") {
  await reanalyzeReport(mode.target);
} else if (mode.kind === "release-gate") {
  releaseGate().catch(async (error: unknown) => {
    logger.error(toLogValue(error));
    await closeQuietly(openSink);
    process.exitCode = 1;
  });
} else {
  main().catch(async (error: unknown) => {
    logger.error(toLogValue(error));
    await closeQuietly(openSink);
    process.exitCode = 1;
  });
}
