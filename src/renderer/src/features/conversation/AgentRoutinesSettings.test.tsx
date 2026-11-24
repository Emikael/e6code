import type { AppInfo } from "@openbot/contracts/ipc";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { PlatformProvider } from "../../platform";
import { AgentRoutinesSettings } from "./AgentRoutinesSettings";
import type { RoutineWebhooksApi } from "./routine-webhooks-api";
import type { RoutinesPort } from "./routines-port";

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
