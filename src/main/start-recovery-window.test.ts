import { E6_HOME_URL } from "@openbot/contracts/e6-links";
import { translateFor } from "@openbot/i18n";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-start-recovery-test", getVersion: () => "1.2.3" },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  session: {},
  shell: {},
}));

import { DOWNLOAD_URL } from "./download-url";
import { recoveryPage, recoveryRelease, recoveryVersionUrl } from "./start-recovery-window";

const translate = translateFor("en");

function page(previousRelease: string | null): string {
  return recoveryPage(
    {
      summary: {
        appVersion: "1.2.3",
        consecutiveFailures: 3,
        lastFailure: null,
        lastGoodVersion: "1.2.2",
        lastGoodSchemaVersion: null,
        loopVersion: null,
        previousOutcome: "none",
      },
      previousRelease,
      locale: "en",
      translate,
      iconPath: "",
    },
    null,
    null,
  );
}

describe("the startup recovery window offers no upstream download", () => {
  it("drops the recorded previous version while updates are off, and keeps it when they are on", () => {
    expect(recoveryRelease("1.2.2", false)).toBeNull();
    expect(recoveryRelease("1.2.2", true)).toBe("1.2.2");
    expect(recoveryRelease(null, true)).toBeNull();
  });

  it("is off in this build, so a recorded previous version is not offered", () => {
    expect(recoveryRelease("1.2.2")).toBeNull();
  });

  it("sends the version download to E6's home page, never to a release tag of OpenBot's repository", () => {
    expect(recoveryVersionUrl()).toBe(E6_HOME_URL);
    expect(DOWNLOAD_URL).toBe(E6_HOME_URL);
  });

  it("shows the latest-version link and no previous-version link once the release is dropped, and keeps the local actions", () => {
    const shown = page(recoveryRelease("1.2.2"));
    expect(shown).toContain("/recovery/latest-version");
    expect(shown).not.toContain("/recovery/previous-version");
    for (const local of ["retry", "export-diagnostics", "open-data-folder", "quit"]) {
      expect(shown, local).toContain(`/recovery/${local}`);
    }
    expect(shown).not.toMatch(/github|nightly-labs|openbot\.run/iu);
  });
});
