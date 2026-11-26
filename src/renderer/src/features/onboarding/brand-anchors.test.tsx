import { translateFor } from "@openbot/i18n";
import { LanguageWheel } from "@openbot/ui/features/account/LanguageWheel";
import { LocalProfileStep } from "@openbot/ui/features/account/LocalProfileStep";
import { SidebarFrame } from "@openbot/ui/features/sidebar/SidebarFrame";
import { render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type BrandScreenId,
  brandProbeSource,
  brandStepVerdict,
  decodeScreenRead,
} from "../../../../../scripts/e6-brand-surfaces";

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

  it("do not pass on a sidebar frame without its search button", () => {
    withLayout();
    document.title = "E6 Code 2";
    render(() => <SidebarFrame>{null}</SidebarFrame>);
    const result = brandStepVerdict("brand-sidebar", [read("sidebar")]);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("search label");
  });
});
