import { LocalProfileStep } from "@openbot/ui/features/account/LocalProfileStep";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

function show(onSave = vi.fn(async (_name: string) => undefined)) {
  render(() => <LocalProfileStep variant="dev" onSave={onSave} />);
  return { onSave, input: screen.getByRole("textbox") };
}

describe("the local profile step of onboarding", () => {
  it("asks for a display name, says it stays on this computer, and asks for nothing else", () => {
    show();
    expect(screen.getByRole("heading")).toHaveTextContent(/call you/iu);
    expect(screen.getByText(/stays on this computer/iu)).toBeInTheDocument();
    expect(screen.queryByText(/email|sign in|password|account/iu)).toBeNull();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
  });

  it("does not continue without a valid name", async () => {
    const { onSave, input } = show();
    expect(screen.getByRole("button", { name: /continue/iu })).toBeDisabled();
    fireEvent.input(input, { target: { value: "ab" } });
    expect(screen.getByRole("button", { name: /continue/iu })).toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves the trimmed name once", async () => {
    const { onSave, input } = show();
    fireEvent.input(input, { target: { value: "  Ada Lovelace  " } });
    fireEvent.click(screen.getByRole("button", { name: /continue/iu }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith("Ada Lovelace");
  });

  it("shows the failure and lets the user try again", async () => {
    const onSave = vi.fn(async (_name: string) => {
      throw new Error("The disk is full.");
    });
    const { input } = show(onSave);
    fireEvent.input(input, { target: { value: "Ada Lovelace" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/iu }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /continue/iu })).toBeEnabled();
  });
});
