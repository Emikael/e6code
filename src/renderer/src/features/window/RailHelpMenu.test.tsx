import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../analytics", () => ({ desktopAnalytics: { track: () => undefined } }));

import { RailHelpMenu } from "./RailHelpMenu";

describe("the Help menu", () => {
  it("has one entry, Guides, which opens E6's help; no What's new, changelog, community, feedback or problem report", async () => {
    const onOpenLink = vi.fn();
    render(() => <RailHelpMenu onOpenLink={onOpenLink} />);
    fireEvent.keyDown(screen.getByRole("button", { name: /help/iu }), { key: "Enter" });
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent?.trim())).toEqual(["Guides"]);
    expect(screen.queryByText(/discord|changelog|what.s new|feedback|problem/iu)).toBeNull();
    fireEvent.keyDown(items[0] ?? document.body, { key: "Enter" });
    expect(onOpenLink).toHaveBeenCalledWith("guides");
  });
});
