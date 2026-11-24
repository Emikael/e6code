import type { AppInfo } from "@openbot/contracts/ipc";
import type { EventRoutine } from "@openbot/contracts/ipc-events";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { PlatformProvider } from "../../platform";
import { AgentRoutinesSettings } from "./AgentRoutinesSettings";
import type { RoutineWebhooksApi } from "./routine-webhooks-api";
import type { RoutinesPort } from "./routines-port";

type RoutineSaveInput = Parameters<RoutinesPort["save"]>[0];

const info = (extra: { centralServicesUnavailable?: boolean }): AppInfo => ({
  name: "E6 Code 2",
  version: "0.0.0",
  platform: "darwin",
  variant: "dev",
  ...extra,
});

function port(withEvents: boolean): { port: RoutinesPort; webhookCalls: ReturnType<typeof vi.fn> } {
  const webhookCalls = vi.fn(async () => {
    throw new Error("no webhook call expected");
  });
  const api: RoutineWebhooksApi = {
    getStatus: webhookCalls,
    rotateSecret: webhookCalls,
    listActivity: webhookCalls,
  };
  return {
    webhookCalls,
    port: {
      ownerId: "agent-1",
      ownerNoun: "agent",
      limitPolicy: false,
      missedPolicy: false,
      onceSchedule: false,
      runIn: false,
      list: async () => [],
      listRuns: async () => [],
      save: async () => {
        throw new Error("not used");
      },
      remove: async () => undefined,
      test: async () => undefined,
      subscribe: () => () => undefined,
      ...(withEvents ? { events: { owner: { kind: "agent", id: "agent-1" }, api } } : {}),
    },
  };
}

async function openNewRoutine(appInfo: AppInfo) {
  const fake = port(true);
  render(() => (
    <PlatformProvider appInfo={appInfo}>
      <AgentRoutinesSettings port={fake.port} onCountChange={() => undefined} />
    </PlatformProvider>
  ));
  fireEvent.click(await screen.findByRole("button", { name: /create routine/iu }));
  await screen.findByRole("heading", { name: /when to run/iu });
  return fake;
}

describe("the routine editor while central services are off", () => {
  it("offers a schedule and no webhook trigger, and loads nothing from a webhook API", async () => {
    const fake = await openNewRoutine(info({ centralServicesUnavailable: true }));
    expect(screen.queryByRole("group", { name: /what starts the routine/iu })).toBeNull();
    expect(screen.queryByRole("button", { name: /^webhook$/iu })).toBeNull();
    expect(screen.queryByText(/webhook/iu)).toBeNull();
    await waitFor(() => expect(screen.getByRole("heading", { name: /when to run/iu })).toBeInTheDocument());
    expect(fake.webhookCalls).not.toHaveBeenCalled();
  });

  it("keeps the Schedule and Webhook choice when central services are on", async () => {
    await openNewRoutine(info({}));
    const kind = screen.getByRole("group", { name: /what starts the routine/iu });
    expect(kind).toHaveTextContent("Schedule");
    expect(kind).toHaveTextContent("Webhook");
  });
});

const HOOK_URL = "https://hooks.example.test/wh/abcdef123456";

const webhookRoutine: EventRoutine = {
  id: "hook-1",
  owner: { kind: "agent", id: "agent-1" },
  name: "Nightly hook",
  instruction: "Summarise the event.",
  active: true,
  timezone: "UTC",
  trigger: { kind: "webhook", url: HOOK_URL, eventType: "demo.created", filters: [] },
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
};

function withRoutine(appInfo: AppInfo, routine: EventRoutine = webhookRoutine) {
  const fake = port(true);
  const save = vi.fn(async (input: RoutineSaveInput) => ({
    routine: { ...routine, active: input.active },
    secret: null,
  }));
  const remove = vi.fn(async () => undefined);
  const listed: RoutinesPort = { ...fake.port, list: async () => [routine], save, remove };
  render(() => (
    <PlatformProvider appInfo={appInfo}>
      <AgentRoutinesSettings port={listed} onCountChange={() => undefined} />
    </PlatformProvider>
  ));
  return { save, remove, webhookCalls: fake.webhookCalls };
}

describe("a routine that already starts from a webhook, while central services are off", () => {
  it("is listed as unavailable in this build, without its webhook summary", async () => {
    withRoutine(info({ centralServicesUnavailable: true }));
    const row = await screen.findByRole("button", { name: /nightly hook/iu });
    expect(row).toHaveTextContent(/not available in this build/iu);
    expect(row).not.toHaveTextContent("demo.created");
  });

  it("opens with a notice and no URL, no endpoint and no webhook editor", async () => {
    const calls = withRoutine(info({ centralServicesUnavailable: true }));
    fireEvent.click(await screen.findByRole("button", { name: /nightly hook/iu }));
    await screen.findByRole("heading", { name: /when to run/iu });
    expect(screen.getByText(/starts from a webhook, which is not available in this build/iu)).toBeInTheDocument();
    expect(screen.queryByText(HOOK_URL)).toBeNull();
    expect(document.body.textContent).not.toContain("hooks.example.test");
    expect(screen.queryByText(/endpoint/iu)).toBeNull();
    expect(screen.queryByRole("button", { name: /copy endpoint/iu })).toBeNull();
    expect(calls.webhookCalls).not.toHaveBeenCalled();
  });

  it("can still be paused, keeping its stored webhook trigger as it is", async () => {
    const { save } = withRoutine(info({ centralServicesUnavailable: true }));
    fireEvent.click(await screen.findByRole("switch", { name: /nightly hook/iu }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      routineId: "hook-1",
      active: false,
      trigger: { kind: "webhook", eventType: "demo.created" },
    });
  });

  it("can still be deleted", async () => {
    const { remove } = withRoutine(info({ centralServicesUnavailable: true }));
    fireEvent.click(await screen.findByRole("button", { name: /nightly hook/iu }));
    fireEvent.click(await screen.findByRole("button", { name: /^delete$/iu }));
    fireEvent.click(await screen.findByRole("button", { name: /delete now/iu }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("hook-1"));
  });

  it("keeps the endpoint and the webhook editor when central services are on", async () => {
    withRoutine(info({}));
    fireEvent.click(await screen.findByRole("button", { name: /nightly hook/iu }));
    await screen.findByRole("heading", { name: /when to run/iu });
    expect(screen.getAllByText(/endpoint/iu).length).toBeGreaterThan(0);
    expect(screen.queryByText(/not available in this build/iu)).toBeNull();
  });
});

describe("resuming a paused webhook routine, while central services are off", () => {
  const paused: EventRoutine = { ...webhookRoutine, active: false };

  it("is not possible from the routine list: its switch is off and disabled, and a click saves nothing", async () => {
    const { save } = withRoutine(info({ centralServicesUnavailable: true }), paused);
    const toggle = await screen.findByRole("switch", { name: /nightly hook/iu });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
    fireEvent.click(toggle);
    expect(save).not.toHaveBeenCalled();
  });

  it("is not possible from the editor: its active switch is disabled and nothing is saved", async () => {
    const { save } = withRoutine(info({ centralServicesUnavailable: true }), paused);
    fireEvent.click(await screen.findByRole("button", { name: /nightly hook/iu }));
    await screen.findByRole("heading", { name: /when to run/iu });
    const active = screen.getByRole("switch", { name: /paused/iu });
    expect(active).toBeDisabled();
    fireEvent.click(active);
    expect(save).not.toHaveBeenCalled();
  });

  it("is still possible when central services are on", async () => {
    const { save } = withRoutine(info({}), paused);
    const toggle = await screen.findByRole("switch", { name: /nightly hook/iu });
    expect(toggle).toBeEnabled();
    fireEvent.click(toggle);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  it("leaves an active webhook routine free to be paused from the editor", async () => {
    withRoutine(info({ centralServicesUnavailable: true }));
    fireEvent.click(await screen.findByRole("button", { name: /nightly hook/iu }));
    await screen.findByRole("heading", { name: /when to run/iu });
    expect(screen.getByRole("switch", { name: /active/iu })).toBeEnabled();
  });
});
