import { Toaster, toast } from "@openbot/ui";
import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { PROVIDER_TOAST_CLOSE } from "../../../scripts/e6-visor-toast";
import { showProviderUpdateToast } from "./features/provider-updates/provider-update-toast";

/**
 * T11 (11g): the screenshot run closes the provider update pop-up, which would cover what it photographs. Its other
 * button installs the update on the computer that runs it, so what the run clicks must be the close button alone.
 */
describe("what the screenshot run clicks on an update pop-up", () => {
  it("closes it, never starts the update, and touches no other pop-up", async () => {
    const view = render(() => <Toaster />);
    const onUpdate = vi.fn();
    showProviderUpdateToast(
      {
        provider: "opencode",
        name: "OpenCode",
        availableVersion: "1.1.0",
        runtime: { phase: "ready", progress: null, message: null, version: "1.0.0" },
      },
      onUpdate,
    );
    toast("Another message");
    const update = await view.findByRole("button", { name: "Update" });
    await view.findByText("Another message");
    const found = document.querySelectorAll(PROVIDER_TOAST_CLOSE);
    expect(found).toHaveLength(1);
    const [close] = found;
    if (!close) throw new Error("No close button.");
    expect(close).not.toBe(update);
    fireEvent.click(close);
    await waitFor(() => expect(view.queryByRole("button", { name: "Update" })).toBeNull());
    expect(onUpdate).not.toHaveBeenCalled();
    expect(view.getByText("Another message")).toBeTruthy();
    expect(document.querySelectorAll(PROVIDER_TOAST_CLOSE)).toHaveLength(0);
  });
});
