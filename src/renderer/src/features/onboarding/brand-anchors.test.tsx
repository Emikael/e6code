import { translateFor } from "@openbot/i18n";
import { LanguageWheel } from "@openbot/ui/features/account/LanguageWheel";
import { LocalProfileStep } from "@openbot/ui/features/account/LocalProfileStep";
import { DEFAULT_GENERAL_SETTINGS } from "@openbot/ui/features/settings/app-settings";
import type { SettingsPagePlacement } from "@openbot/ui/features/settings/SettingsDialogShell";
import { Sidebar } from "@openbot/ui/features/sidebar/Sidebar";
import { SidebarFrame } from "@openbot/ui/features/sidebar/SidebarFrame";
import { PageRail } from "@openbot/ui/features/window/PageRail";
import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APPEARANCE_TAB,
  type BrandScreenId,
  brandProbeSource,
  brandStepVerdict,
  decodeScreenRead,
  SETTINGS_OPENER,
} from "../../../../../scripts/e6-brand-surfaces";
import { createMockOpenBot } from "../../../stories/mock-openbot";
import { LayoutProvider } from "../../layout";
import { PlatformProvider } from "../../platform";
import { SettingsModal } from "../settings/SettingsModal";
import { SettingsPageFrame } from "../window/SettingsPageFrame";

/**
 * T10 (10f): the anchors of the onboarding steps are looked up on the real components, so a changed class, id or text
 * fails here and not only in a live run. jsdom has no layout, so every element gets a box.
 */
const english = translateFor("en");

function withLayout(): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(10, 10, 100, 20));
}

function read(screen: BrandScreenId) {
  // The probe is the expression that the live run evaluates in the app window; here it runs on the test page.
  // biome-ignore lint/security/noGlobalEval: the source is built by this repository's own e2e script.
  return { screen, read: decodeScreenRead(window.eval(brandProbeSource(screen, english))) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the brand anchors on the real onboarding components", () => {
  it("are found, shown and hold the expected text on the language screen and the name step", () => {
    withLayout();
    const language = render(() => (
      <LanguageWheel
        variant="production"
        systemLocale="en-US"
        language="en"
        onChange={() => undefined}
        onContinue={() => undefined}
      />
    ));
    const first = read("language");
    language.unmount();
    render(() => <LocalProfileStep variant="production" onSave={async () => undefined} />);
    expect(brandStepVerdict("brand-onboarding", [first, read("name")])).toMatchObject({ ok: true });
  });

  it.each([
    { compact: false, mode: "full" },
    { compact: true, mode: "compact" },
  ])("are found on the real sidebar in $mode mode, on the search button that mode shows", ({ compact }) => {
    withLayout();
    document.title = "E6 Code 2";
    render(() => (
      <Sidebar
        compact={compact}
        serverName="Local"
        agents={[]}
        activeAgentId=""
        people={[]}
        directThreads={[]}
        activeDirectMemberId={null}
        agentStates={{}}
        agentMoods={{}}
        layout={{ revision: 1, sections: [], order: ["people", "unassigned"], agentAssignments: {}, agentOrder: [] }}
        collapsedSectionIds={[]}
        onMutateLayout={async () => undefined}
        onToggleSection={() => undefined}
        pinnedItems={[]}
        peopleOrder={[]}
        onPin={() => undefined}
        onUnpin={() => undefined}
        onReorderPinned={() => undefined}
        onReorderPeople={() => undefined}
        onSelectAgent={() => undefined}
        onSelectPerson={() => undefined}
        onCreateAgent={() => undefined}
        onEditAgent={() => undefined}
        onDeleteAgent={async () => undefined}
        onExpand={() => undefined}
        onOpenSearch={() => undefined}
        onOpenMarketplace={() => undefined}
      />
    ));
    expect(brandStepVerdict("brand-sidebar", [read("sidebar")])).toMatchObject({ ok: true });
  });

  it("do not pass on a sidebar frame without its search button", () => {
    withLayout();
    document.title = "E6 Code 2";
    render(() => <SidebarFrame>{null}</SidebarFrame>);
    const result = brandStepVerdict("brand-sidebar", [read("sidebar")]);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("search label");
  });

  it.each([{ notice: undefined }, { notice: "Update ready" }])(
    "find the Settings button on the real page rail once (notice: $notice)",
    ({ notice }) => {
      render(() => (
        <PageRail
          hidden={false}
          current={null}
          pinned={[]}
          onPinChange={() => undefined}
          usageRows={[]}
          onAgents={() => undefined}
          onUsage={() => undefined}
          onSettings={() => undefined}
          onMarketplace={() => undefined}
          onWorkflows={() => undefined}
          settingsNotice={notice}
          help={null}
        />
      ));
      const matched = [...document.querySelectorAll(SETTINGS_OPENER)].map((button) =>
        button.getAttribute("aria-label"),
      );
      const label =
        notice === undefined ? english("app.rail.settings") : english("app.rail.settingsNotice", { notice });
      expect(matched).toEqual([label]);
    },
  );

  it("find the Appearance tab on the real Settings, and both Settings screens pass around that click", async () => {
    withLayout();
    const previous = window.openbot;
    const mock = createMockOpenBot();
    window.openbot = mock.api;
    const settings = () => {
      const [placement, setPlacement] = createSignal<SettingsPagePlacement>();
      return (
        <PlatformProvider>
          <LayoutProvider>
            <SettingsPageFrame
              heading={null}
              onMounts={setPlacement}
              onEscape={() => undefined}
              onClose={() => undefined}
            />
            <SettingsModal
              open
              page={placement()}
              value={DEFAULT_GENERAL_SETTINGS}
              onValueChange={() => undefined}
              appInfo={{ name: "E6 Code 2", version: "0.2.1", platform: "darwin", variant: "dev" }}
              updateStatus={{
                phase: "idle",
                currentVersion: "0.2.1",
                availableVersion: null,
                progress: null,
                checkedAt: null,
                message: null,
                errorCode: null,
              }}
              onUpdateAction={async () => undefined}
              account={{ id: "user-1", email: "person@example.com", name: "Test", avatarUrl: null }}
              onUpdateAccountName={async () => undefined}
              onUpdateAccountAvatar={async () => undefined}
              onSetChatColor={async () => undefined}
            />
          </LayoutProvider>
        </PlatformProvider>
      );
    };
    const view = render(settings);
    try {
      const tab = await waitFor(() => {
        const found = document.querySelectorAll(APPEARANCE_TAB);
        expect(found).toHaveLength(1);
        const [first] = found;
        if (!(first instanceof HTMLElement)) throw new Error("The Appearance tab is not an element.");
        return first;
      });
      const general = read("settings-general");
      fireEvent.pointerDown(tab, { button: 0, pointerType: "mouse" });
      fireEvent.click(tab);
      await waitFor(() => expect(document.querySelector('[data-tab="appearance"]') === null).toBe(false));
      expect(brandStepVerdict("brand-settings", [general, read("settings-appearance")])).toMatchObject({ ok: true });
    } finally {
      view.unmount();
      mock.dispose();
      window.openbot = previous;
    }
  });
});
