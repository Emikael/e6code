import type { UpdateStatus } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { DEFAULT_GENERAL_SETTINGS } from "@openbot/ui/features/settings/app-settings";
import { SettingsUpdatesTab } from "@openbot/ui/features/settings/SettingsUpdatesTab";
import { createSettingsUpdatesStore } from "@openbot/ui/features/settings/stores/updates-store";
import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

const NOT_YET: UpdateStatus = {
  phase: "unsupported",
  currentVersion: "0.1.0",
  availableVersion: null,
  progress: null,
  checkedAt: null,
  message: sourceText("error.update.notYet"),
  errorCode: null,
};

const VALUE = DEFAULT_GENERAL_SETTINGS;

function show(status: UpdateStatus, onUpdateAction = vi.fn(async () => undefined), serverMembersShown?: boolean) {
  const store = createSettingsUpdatesStore({ appInfo: null, updateStatus: status, onUpdateAction });
  render(() => (
    <SettingsUpdatesTab
      store={store}
      value={VALUE}
      onUpdateSetting={() => undefined}
      selectMount={undefined}
      {...(serverMembersShown === undefined ? {} : { serverMembersShown })}
    />
  ));
  return { store, onUpdateAction };
}

describe("the update entry of Settings while updates are switched off", () => {
  it("says that updates are not available yet in this build", () => {
    show(NOT_YET);
    expect(screen.getByText(/not available yet/iu)).toBeInTheDocument();
  });

  it("shows no error, no spinner and no claim that updates follow a track", () => {
    const { store } = show(NOT_YET);
    expect(store.messageClass()).not.toMatch(/error/u);
    expect(store.presentation()).toMatchObject({ busy: false, supported: false, available: false });
    expect(screen.queryByText(/follow the Stable track/iu)).toBeNull();
    expect(document.querySelector("[aria-busy='true']")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers no check that does anything: the action is disabled and a click runs nothing", async () => {
    const { store, onUpdateAction } = show(NOT_YET);
    const button = screen.getByRole("button", { name: /updates unavailable/iu });
    expect(button).toBeDisabled();
    button.click();
    await store.runAction();
    expect(onUpdateAction).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /check for updates/iu })).toBeNull();
  });

  it("keeps showing the Stable track text for a build that can update", () => {
    show({ ...NOT_YET, phase: "idle", message: null });
    expect(screen.getByText(/follow the Stable track/iu)).toBeInTheDocument();
  });
});

describe("Allow updates from server members", () => {
  const idle: UpdateStatus = { ...NOT_YET, phase: "idle", message: null };

  it("is shown by default, so a build with central services keeps it", () => {
    show(idle);
    expect(screen.getByText("Allow updates from server members")).toBeInTheDocument();
    expect(screen.getAllByRole("switch")).toHaveLength(3);
  });

  it("is not shown while central services are off, and the other update switches stay", () => {
    show(idle, undefined, false);
    expect(screen.queryByText("Allow updates from server members")).toBeNull();
    expect(screen.getByRole("switch", { name: /download updates|download/iu })).toBeInTheDocument();
    expect(screen.getAllByRole("switch")).toHaveLength(2);
  });
});
