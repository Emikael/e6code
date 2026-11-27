import { ServerAppearancePicker } from "@openbot/ui/features/servers/ServerAppearancePicker";
import { PlushLoader } from "@openbot/ui/plush-loader";
import { ServerTile } from "@openbot/ui/server-tile";
import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";

/**
 * T11 (11c): the pieces that replace the plush art. The loader keeps its announcement, the server tile shows the
 * name's monogram (its colour and ink are tested as data in server-tile.test.ts), and the picker chooses only the
 * colour.
 */

describe("the loader", () => {
  it("is announced by its label, and says nothing without one", () => {
    const labelled = render(() => <PlushLoader size={48} label="Waiting for GitHub" />);
    expect(labelled.getByRole("status", { name: "Waiting for GitHub" })).toBeTruthy();
    labelled.unmount();
    expect(render(() => <PlushLoader />).queryByRole("status")).toBeNull();
  });
});

describe("the server tile", () => {
  it("shows the name's monogram, and no letter for a name without a letter or digit", () => {
    expect(render(() => <ServerTile name="studio" />).getByText("S")).toBeTruthy();
    for (const name of [undefined, "🚀"])
      expect(render(() => <ServerTile name={name} />).container.textContent, String(name)).toBe("");
  });
});

describe("the server appearance picker", () => {
  function picker(appearance: Parameters<typeof ServerAppearancePicker>[0]["appearance"]) {
    const onChange = vi.fn();
    const view = render(() => <ServerAppearancePicker appearance={appearance} onChange={onChange} />);
    flush();
    const choices = view.getAllByRole("button");
    const pressed = choices.filter((choice) => choice.getAttribute("aria-pressed") === "true");
    return { ...view, onChange, choices, pressed };
  }

  it("offers colours only: no shapes and no reset", () => {
    const { choices, pressed, getAllByRole } = picker({ shape: "triangle", color: "#34479c" });
    expect(getAllByRole("group")).toHaveLength(1);
    const names = choices.map((choice) => choice.getAttribute("aria-label") ?? "");
    expect(names[0]).toBe("Automatic server color");
    expect(names.length).toBeGreaterThan(10);
    expect(names.slice(1).filter((name) => !name.endsWith(" server color"))).toEqual([]);
    expect(pressed).toHaveLength(1);
  });

  it("changes the colour only: the saved shape stays, also for automatic", () => {
    const { choices, onChange } = picker({ shape: "triangle", color: "#34479c" });
    const [auto, first] = choices;
    if (!auto || !first) throw new Error("No choices.");
    fireEvent.click(first);
    expect(onChange).toHaveBeenLastCalledWith({ shape: "triangle", color: expect.stringMatching(/^#[0-9a-f]{6}$/u) });
    fireEvent.click(auto);
    expect(onChange).toHaveBeenLastCalledWith({ shape: "triangle", color: null });
  });

  it("marks automatic for a saved shape with no colour", () => {
    const { choices, pressed } = picker({ shape: "nuage", color: null });
    expect(pressed).toEqual([choices[0]]);
  });
});
