import { AppLogo } from "@openbot/brand/AppLogo";
import { render } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";

/**
 * T11 (11c): what a reader gets of the Loop logo. Its motion, and what stops it, need styles and a real renderer, which
 * jsdom does not have: a check in a hidden Electron window proved them, and the 11g end-to-end run repeats it.
 */
describe("the logo for a reader", () => {
  it("is a button with the caller's label, which the keyboard reaches, when it is interactive", () => {
    const view = render(() => <AppLogo variant="production" interactive label="Animer le logo" />);
    const button = view.getByRole("button", { name: "Animer le logo" });
    button.focus();
    expect(button).toHaveFocus();
  });

  it("is decoration otherwise", () => {
    const view = render(() => <AppLogo variant="production" />);
    expect(view.queryByRole("button", { hidden: true })).toBeNull();
  });
});
