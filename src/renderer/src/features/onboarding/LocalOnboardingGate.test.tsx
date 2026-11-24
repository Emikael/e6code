import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../lazy-views", () => ({
  LanguageStep: (props: { onDone: () => void }) => (
    <button type="button" onClick={props.onDone}>
      Pick language
    </button>
  ),
}));

import { LocalOnboardingGate } from "./LocalOnboardingGate";

function mount(input: { off?: boolean; setupCompleted?: boolean; name?: string | null; languageDone?: boolean }) {
  const [languageDone, setLanguageDone] = createSignal(input.languageDone ?? false);
  const [name, setName] = createSignal<string | null>(input.name ?? null);
  const onSaveName = vi.fn(async (value: string) => {
    setName(value);
  });
  render(() => (
    <LocalOnboardingGate
      off={input.off ?? true}
      setupCompleted={input.setupCompleted ?? false}
      name={name()}
      languageDone={languageDone()}
      variant="dev"
      onLanguageDone={() => setLanguageDone(true)}
      onSaveName={onSaveName}
    >
      <p>Workspace</p>
    </LocalOnboardingGate>
  ));
  return { onSaveName };
}

describe("the onboarding of a fresh local profile", () => {
  it("shows the language step, then the name step, then the workspace, in that order", async () => {
    const { onSaveName } = mount({});
    expect(screen.getByText("Pick language")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("Workspace")).toBeNull();

    fireEvent.click(screen.getByText("Pick language"));
    const input = await screen.findByRole("textbox");
    expect(screen.queryByText("Pick language")).toBeNull();
    expect(screen.queryByText("Workspace")).toBeNull();

    fireEvent.input(input, { target: { value: "Ada Lovelace" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/iu }));
    await waitFor(() => expect(screen.getByText("Workspace")).toBeInTheDocument());
    expect(onSaveName).toHaveBeenCalledWith("Ada Lovelace");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("goes straight to the workspace for a profile whose setup is done", () => {
    mount({ setupCompleted: true });
    expect(screen.getByText("Workspace")).toBeInTheDocument();
    expect(screen.queryByText("Pick language")).toBeNull();
  });

  it("is invisible when central services are on", () => {
    mount({ off: false });
    expect(screen.getByText("Workspace")).toBeInTheDocument();
    expect(screen.queryByText("Pick language")).toBeNull();
  });
});
