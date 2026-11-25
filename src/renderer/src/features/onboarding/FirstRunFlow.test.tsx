import type { AgentProviderId } from "@openbot/contracts/ipc";
import { translateFor } from "@openbot/i18n";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

vi.mock("../computer-use/ComputerUseSetup", () => ({ ComputerUseSetup: () => <p>Computer Use setup</p> }));
vi.mock("./onboarding-port", () => ({
  onboardingPort: () => ({
    openUrl: async () => undefined,
  }),
}));
vi.mock("../../analytics", () => ({ desktopAnalytics: { track: () => undefined } }));

import { FirstRunFlow } from "./FirstRunFlow";

const t = translateFor("en");

function mount(platform: "darwin" | "linux") {
  const onSave = vi.fn(async (_provider: AgentProviderId) => undefined);
  render(() => (
    <FirstRunFlow
      state={{ completed: false, preferredProvider: null, preferredModel: null }}
      platform={platform}
      onSave={onSave}
      agentStatus={{
        phase: "ready",
        cliVersion: null,
        auth: { kind: "claude", email: null },
        providers: [{ id: "claude", state: "available", version: "2.0.0", message: null }],
        capabilities: { chat: "ready", browser: "ready", computerUse: "ready" },
        message: null,
        fullAccess: true,
      }}
    />
  ));
  return { onSave };
}

// The e2e release gate clicks these screens by the same roles and translation keys.
describe("the first-run screens, as the release gate clicks them", () => {
  it("goes from the plan button to the provider step and, on macOS, through the computer step to Open", async () => {
    const { onSave } = mount("darwin");
    expect(await screen.findByRole("heading", { name: t("onboarding.choice.title") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("onboarding.choice.subscription") }));

    expect(await screen.findByRole("heading", { name: t("onboarding.plan.title") })).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: t("onboarding.provider.defaultLabel") });
    expect(group).toBeTruthy();
    expect(screen.getByRole("radio", { name: /claude/iu })).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: t("onboarding.action.next") }));

    expect(await screen.findByRole("heading", { name: t("onboarding.computer.title") })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: t("onboarding.action.open") }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0]).toBe("claude");
  });

  it("on another platform the provider step is the last one and its main button reads Open", async () => {
    mount("linux");
    fireEvent.click(await screen.findByRole("button", { name: t("onboarding.choice.subscription") }));
    await screen.findByRole("heading", { name: t("onboarding.plan.title") });
    expect(await screen.findByRole("button", { name: t("onboarding.action.open") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t("onboarding.action.next") })).toBeNull();
  });

  it("has no analytics opt-in on the choice screen: no checkbox, no wording about sharing usage", async () => {
    mount("darwin");
    expect(await screen.findByRole("heading", { name: t("onboarding.choice.title") })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(/help make|share usage|analytics/iu)).toBeNull();
  });

  it("links to no Terms of Service or Privacy Policy: E6 has no legal pages until T12", async () => {
    mount("darwin");
    expect(await screen.findByRole("heading", { name: t("onboarding.choice.title") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /terms|privacy/iu })).toBeNull();
    expect(screen.queryByText(/terms of service|privacy policy/iu)).toBeNull();
    expect(document.querySelector("a[href*='openbot']")).toBeNull();
  });
});
