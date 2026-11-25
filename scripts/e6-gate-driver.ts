import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { translateFor } from "@openbot/i18n";
import { sourceText } from "@openbot/i18n/source";
import { createOpenBotInviteUrl } from "../packages/contracts/src/invite-links";
import { bridge, errorText, type Page, sleep } from "./e6-app-driver";
import { PLANTED_SERVER_NAME, type Planted, REMOTE_SERVERS_FILE } from "./e6-plant-state";

export type Translator = ReturnType<typeof translateFor>;
export type RecordStep = (name: string, ok: boolean, detail: string) => void;

const UI_TIMEOUT_MS = 20_000;
const PROVIDER_WAIT_MS = 60_000;
const MAX_FIRST_RUN_CLICKS = 4;
const LOCAL = "local";

// What the first-run screens are called, by their translation keys. The test of this file reads each key.
export const FIRST_RUN_KEYS = [
  "onboarding.choice.title",
  "onboarding.choice.subscription",
  "onboarding.plan.title",
  "onboarding.provider.defaultLabel",
  "onboarding.action.next",
  "onboarding.action.open",
  "onboarding.computer.title",
  "app.rail.settings",
] as const;

export function expectedLocalOnlyMessage(): string {
  return sourceText("error.auth.localOnly");
}

// What the app reports for a server that its store does not offer: a saved remote server is hidden while central
// services are off, so selecting it reaches the manager as an unknown server.
export function expectedRemoteServerNotFound(): string {
  return sourceText("error.remote.serverNotFound");
}

export interface Denial {
  denied: boolean;
  localMessage: boolean;
  message: string;
}

// A probe call is wrapped in the page so that a refusal and an answer both come back as data.
export function probeExpression(call: string): string {
  return `${call}.then((value) => ({ settled: "answered", value: JSON.stringify(value) ?? "" }), (error) => ({ settled: "refused", message: String((error && error.message) || error) }))`;
}

export function classifyDenial(outcome: { ok: true; value: unknown } | { ok: false; text: string }): Denial {
  const expected = expectedLocalOnlyMessage();
  // A failed evaluation of the probe is not a refusal by the app: the page broke, or the call does not exist. The probe
  // wraps the call so that a refusal always arrives as data.
  if (!outcome.ok) {
    return { denied: false, localMessage: false, message: `The page evaluation failed: ${outcome.text}` };
  }
  const value = outcome.value;
  if (typeof value === "object" && value !== null && "settled" in value && value.settled === "refused") {
    const message = "message" in value && typeof value.message === "string" ? value.message : "";
    return { denied: true, localMessage: message.includes(expected), message };
  }
  return { denied: false, localMessage: false, message: "The call was answered." };
}

// A well-formed invitation to an address the script owns: a refusal must come from the policy, not from parsing.
// The invitation format allows a development API only as http://localhost:<port>/.
export function inviteUrlFor(tripwireUrl: string): string {
  return createOpenBotInviteUrl(
    {
      apiUrl: tripwireUrl,
      serverId: randomUUID(),
      fingerprint: randomBytes(32).toString("base64url"),
      token: randomBytes(32).toString("base64url"),
    },
    { allowLocalDevelopmentApiUrl: true },
  );
}

async function waitForHeading(page: Page, name: string): Promise<void> {
  await page
    .getByRole("heading", { name, exact: true })
    .first()
    .waitFor({ timeout: UI_TIMEOUT_MS * 3 });
}

export interface FirstRunResult {
  ok: boolean;
  detail: string;
}

// The first-run screens of a fresh local profile, clicked the way a person does: choose a plan, take the provider
// that this computer is already signed in to, go on until "Open". The setup is never saved through the IPC.
export async function walkRealFirstRun(
  page: Page,
  ui: Translator,
  screenshot: (name: string) => Promise<string>,
  probe: string,
): Promise<FirstRunResult> {
  const seen: string[] = [];
  try {
    await waitForHeading(page, ui("onboarding.choice.title"));
    seen.push("choice");
    await screenshot("onboarding-3-first-run-choice");
    await page
      .getByRole("button", { name: ui("onboarding.choice.subscription"), exact: true })
      .first()
      .click({ timeout: UI_TIMEOUT_MS });
    await waitForHeading(page, ui("onboarding.plan.title"));
    const group = page.getByRole("radiogroup", { name: ui("onboarding.provider.defaultLabel"), exact: true });
    await group.first().waitFor({ timeout: UI_TIMEOUT_MS });
    seen.push("provider");
    await sleep(4_000);
    await screenshot("onboarding-4-provider-step");

    const proceed = [ui("onboarding.action.next"), ui("onboarding.action.open")];
    const deadline = Date.now() + PROVIDER_WAIT_MS;
    let triedClaude = false;
    // The main button is found by its role and name; it reads Next or Open once a provider is connected.
    const readyButton = async (): Promise<{ label: string; button: ReturnType<Page["getByRole"]> }> => {
      for (;;) {
        for (const label of proceed) {
          const button = page.getByRole("button", { name: label, exact: true }).first();
          if (await button.isVisible().catch(() => false)) return { label, button };
        }
        if (Date.now() > deadline) {
          const screen = await bridge(page, probe);
          throw new Error(
            `No "${proceed.join('" or "')}" button appeared, so no provider is connected through this computer's own login. On screen: ${screen.ok ? String(screen.value) : screen.text}`,
          );
        }
        if (!triedClaude) {
          triedClaude = true;
          const radio = group
            .first()
            .getByRole("radio", { name: /claude/iu })
            .first();
          if ((await radio.count()) > 0) await radio.click({ force: true, timeout: UI_TIMEOUT_MS });
        }
        await sleep(1_000);
      }
    };
    for (let click = 0; click < MAX_FIRST_RUN_CLICKS; click += 1) {
      const { label, button } = await readyButton();
      await button.click({ timeout: UI_TIMEOUT_MS });
      if (label === ui("onboarding.action.open")) {
        seen.push("open");
        return { ok: true, detail: `Clicked through ${seen.join(" -> ")}.` };
      }
      seen.push("next");
      const computer = page.getByRole("heading", { name: ui("onboarding.computer.title"), exact: true });
      if (
        await computer
          .first()
          .isVisible({ timeout: UI_TIMEOUT_MS })
          .catch(() => false)
      ) {
        seen.push("computer");
        await screenshot("onboarding-5-computer");
      }
    }
    throw new Error(`The main button never read "${ui("onboarding.action.open")}".`);
  } catch (error) {
    return { ok: false, detail: `Reached ${seen.join(" -> ") || "nothing"}; ${errorText(error)}` };
  }
}

export interface Phase2Context {
  planted: Planted;
  agentId: string;
  userDataDir: string;
  inviteApiUrl: string;
}

interface IdRow {
  id: string;
  active: boolean;
}

function rowsOf(text: string): IdRow[] {
  const parsed = JSON.parse(text === "" ? "[]" : text);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item): IdRow[] =>
    typeof item === "object" && item !== null && "id" in item && typeof item.id === "string"
      ? [{ id: item.id, active: "active" in item && item.active === true }]
      : [],
  );
}

function idOf(text: string): string {
  const parsed = JSON.parse(text === "" ? "null" : text);
  return typeof parsed === "object" && parsed !== null && "id" in parsed && typeof parsed.id === "string"
    ? parsed.id
    : "";
}

// Runs a call in the page and returns what it answered as JSON text.
async function jsonText(page: Page, call: string): Promise<string> {
  const outcome = await bridge(page, `${call}.then((value) => JSON.stringify(value) ?? "")`);
  if (!outcome.ok) throw new Error(outcome.text);
  return typeof outcome.value === "string" ? outcome.value : "";
}

// Phase 2 starts on a profile that holds what an older build left: relay holders and a saved remote server.
export async function proveSavedStateIsLoadedAndAsleep(page: Page, context: Phase2Context): Promise<string> {
  const routines = rowsOf(
    await jsonText(
      page,
      `window.openbot.events.listRoutines({ owner: { kind: "agent", id: ${JSON.stringify(context.agentId)} } })`,
    ),
  );
  const workflows = rowsOf(await jsonText(page, "window.openbot.workflows.list()"));
  const servers = rowsOf(await jsonText(page, "window.openbot.servers.list()"));
  const routine = routines.find((item) => item.id === context.planted.routineId);
  if (routine === undefined || !routine.active) throw new Error("The planted webhook routine is not listed as active.");
  if (!workflows.some((item) => item.id === context.planted.workflowId)) {
    throw new Error("The planted webhook workflow is not listed.");
  }
  const saved = JSON.parse(readFileSync(join(context.userDataDir, REMOTE_SERVERS_FILE), "utf8"));
  const record = Array.isArray(saved?.servers)
    ? saved.servers.find((item: { id?: unknown }) => item.id === context.planted.serverId)
    : undefined;
  if (record === undefined) throw new Error("The saved remote server record is gone from disk.");
  if (servers.some((item) => item.id === context.planted.serverId)) {
    throw new Error("The saved remote server is offered in the server list.");
  }
  const active = servers.filter((item) => item.active).map((item) => item.id);
  if (active.length !== 1 || active[0] !== LOCAL)
    throw new Error(`The active server is ${active.join(", ") || "none"}.`);
  return `Loaded by the app: the webhook routine (active) and the webhook workflow are listed, the saved record "${PLANTED_SERVER_NAME}" is on disk, the server list holds ${servers.map((item) => item.id).join(", ")} and the active one is ${LOCAL}.`;
}

export interface RemoteProbeCall {
  /** The name of the step this probe reports. */
  step: string;
  call: string;
  /** The refusal must contain one of these texts, as the app's IPC reports it, and leave the active server local. */
  expectedMessages: string[];
}

// The local owner's invite channel is host.createInvite. servers.createInvite is the channel for a remote server, so
// it asks for server "local" and is refused for that reason; it must still refuse and change nothing.
export function remoteProbeCalls(inviteApiUrl: string, plantedServerId: string): RemoteProbeCall[] {
  return [
    {
      step: "denied-invite-host",
      call: 'window.openbot.host.createInvite({ role: "member" })',
      expectedMessages: [expectedLocalOnlyMessage()],
    },
    {
      step: "denied-invite-remote",
      call: 'window.openbot.servers.createInvite({ role: "member" })',
      expectedMessages: [expectedRemoteServerNotFound(), expectedLocalOnlyMessage()],
    },
    {
      step: "denied-join",
      call: `window.openbot.servers.join({ inviteUrl: ${JSON.stringify(inviteUrlFor(inviteApiUrl))} })`,
      expectedMessages: [expectedLocalOnlyMessage()],
    },
    {
      step: "denied-remote-select",
      call: `window.openbot.servers.select(${JSON.stringify(plantedServerId)})`,
      expectedMessages: [expectedRemoteServerNotFound(), expectedLocalOnlyMessage()],
    },
  ];
}

export const REMOTE_PROBE_STEPS = [
  "denied-invite-host",
  "denied-invite-remote",
  "denied-join",
  "denied-remote-select",
  "invite-store",
];

export async function probeRemoteOperations(page: Page, context: Phase2Context): Promise<RecordedProbe[]> {
  const invitesBefore = await jsonText(page, "window.openbot.host.listInvites()");
  const results: RecordedProbe[] = [];
  for (const { step, call, expectedMessages } of remoteProbeCalls(context.inviteApiUrl, context.planted.serverId)) {
    const outcome = classifyDenial(await bridge(page, probeExpression(call)));
    const after = rowsOf(await jsonText(page, "window.openbot.servers.list()"));
    const active = after.filter((item) => item.active).map((item) => item.id);
    const stayedLocal = active.length === 1 && active[0] === LOCAL;
    const expected = expectedMessages.some((text) => outcome.message.includes(text));
    const ok = outcome.denied && expected && stayedLocal;
    results.push({
      name: step,
      ok,
      detail: `${outcome.denied ? "refused" : "NOT REFUSED"}; the expected rejection (${expectedMessages.map((text) => `"${text}"`).join(" or ")}) ${expected ? "was seen" : `was NOT seen, the call gave: ${outcome.message.slice(0, 160)}`}; active server afterwards: ${active.join(", ") || "none"}.`,
    });
  }
  const invitesAfter = await jsonText(page, "window.openbot.host.listInvites()");
  results.push({
    name: "invite-store",
    ok: invitesBefore === invitesAfter,
    detail:
      invitesBefore === invitesAfter
        ? `The invite list of the host is the same before and after the probes (${invitesBefore.length} characters): no invite was written.`
        : `The invite list changed during the probes: before ${invitesBefore.slice(0, 120)}, after ${invitesAfter.slice(0, 120)}.`,
  });
  return results;
}

export interface RecordedProbe {
  name: string;
  ok: boolean;
  detail: string;
}

// The local owner still works: rename this server, create a child server on this computer, switch to it and back.
export async function exerciseLocalOwner(page: Page): Promise<string> {
  const name = `E6 gate ${randomUUID().slice(0, 6)}`;
  await jsonText(page, `window.openbot.servers.select(${JSON.stringify(LOCAL)})`);
  const renamed = await jsonText(page, `window.openbot.host.updateIdentity({ serverName: ${JSON.stringify(name)} })`);
  if (!renamed.includes(name)) throw new Error("The host status does not carry the new server name.");
  const child = await jsonText(page, `window.openbot.localServers.create(${JSON.stringify(`${name} child`)})`);
  const childId = idOf(child);
  if (childId === "") throw new Error("No local child server was created.");
  const onChild = rowsOf(await jsonText(page, `window.openbot.servers.select(${JSON.stringify(childId)})`));
  if (!onChild.some((item) => item.id === childId && item.active))
    throw new Error("The child server did not become active.");
  const onLocal = rowsOf(await jsonText(page, `window.openbot.servers.select(${JSON.stringify(LOCAL)})`));
  if (!onLocal.some((item) => item.id === LOCAL && item.active))
    throw new Error("The local server did not become active again.");
  return `Renamed the local server to "${name}", created the child server ${childId}, switched to it and back to ${LOCAL}.`;
}
