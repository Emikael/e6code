import type { CentralAuthUser } from "@openbot/contracts/ipc";
import { SettingsLocalProfileTab } from "@openbot/ui/features/settings/SettingsLocalProfileTab";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

const ACCOUNT: CentralAuthUser = { id: "local-owner", email: "", name: "Ada Lovelace", avatarUrl: null };

function show(account: CentralAuthUser = ACCOUNT) {
  const onSaveName = vi.fn(async (_name: string) => undefined);
  const onSetChatColor = vi.fn();
  render(() => (
    <SettingsLocalProfileTab
      account={account}
      chatColor={null}
      onSaveName={onSaveName}
      onSetChatColor={onSetChatColor}
    />
  ));
  return { onSaveName, onSetChatColor };
}

describe("the local profile in Settings", () => {
  it("shows the name and says that it stays on this computer", () => {
    show();
    expect(screen.getByRole("textbox")).toHaveValue("Ada Lovelace");
    expect(screen.getAllByText(/stays on this computer/iu).length).toBeGreaterThan(0);
  });

  it("has no email, session list, sign-out, or share", () => {
    show();
    expect(screen.queryByText(/sign out|sessions|email|share/iu)).toBeNull();
    expect(screen.queryByRole("button", { name: /sign out|share/iu })).toBeNull();
  });

  it("offers a colour", () => {
    show();
    expect(screen.getByRole("button", { name: /chat color/iu })).toBeInTheDocument();
  });

  it("saves a changed name, and only a valid one", async () => {
    const { onSaveName } = show();
    expect(screen.queryByRole("button", { name: /^save$/iu })).toBeNull();
    fireEvent.input(screen.getByRole("textbox"), { target: { value: "ab" } });
    expect(screen.getByRole("button", { name: /^save$/iu })).toBeDisabled();
    fireEvent.input(screen.getByRole("textbox"), { target: { value: " Grace Hopper " } });
    const save = screen.getByRole("button", { name: /^save$/iu });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(onSaveName).toHaveBeenCalledWith("Grace Hopper"));
  });

  it("starts with an empty name field for a profile without a name", () => {
    show({ ...ACCOUNT, name: null });
    expect(screen.getByRole("textbox")).toHaveValue("");
  });
});
