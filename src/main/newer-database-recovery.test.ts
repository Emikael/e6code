import { translateFor } from "@openbot/i18n";
import { beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  showMessageBox: vi.fn(async (..._args: unknown[]) => ({ response: 0 })),
  openExternal: vi.fn(async (..._args: unknown[]) => undefined),
  quit: vi.fn(),
}));

vi.mock("electron", () => ({
  app: {
    getVersion: () => "1.2.3",
    isPackaged: true,
    getPath: () => "/tmp/e6-newer-database-recovery-test",
    getAppPath: () => "/tmp/e6-newer-database-recovery-test",
    getName: () => "E6 Code 2",
    quit: electron.quit,
  },
  dialog: { showMessageBox: electron.showMessageBox },
  shell: { openExternal: electron.openExternal },
}));

import { recoverFromNewerDatabase } from "./newer-database-recovery";

const translate = translateFor("en");

function boxes(): Array<{ message: string; detail: string; buttons: string[]; type: string }> {
  return electron.showMessageBox.mock.calls.map((call) => {
    const box = call.find((argument) => typeof argument === "object" && argument !== null && "buttons" in argument);
    if (!box || typeof box !== "object") throw new Error("A dialog call had no options.");
    return {
      message: "message" in box ? String(box.message) : "",
      detail: "detail" in box ? String(box.detail) : "",
      buttons: "buttons" in box && Array.isArray(box.buttons) ? box.buttons.map(String) : [],
      type: "type" in box ? String(box.type) : "",
    };
  });
}

describe("a database from a newer version, while updates are off", () => {
  beforeEach(() => {
    electron.showMessageBox.mockClear();
    electron.openExternal.mockClear();
    electron.quit.mockClear();
  });

  for (const loopVersion of [null, "9.9.9"]) {
    const label = loopVersion === null ? "a plain newer database" : "a newer version that did not start";

    it(`shows one dialog for ${label}: Quit only, no link`, async () => {
      await recoverFromNewerDatabase({ window: null, translate, beforeInstall: async () => undefined, loopVersion });
      const shown = boxes();
      expect(shown).toHaveLength(1);
      expect(shown[0]?.buttons).toEqual([translate("startup.newerDataQuit")]);
      expect(electron.openExternal).not.toHaveBeenCalled();
      expect(electron.quit).toHaveBeenCalledTimes(1);
    });

    it(`says the data is from a newer version and that quitting changes nothing, for ${label}`, async () => {
      await recoverFromNewerDatabase({ window: null, translate, beforeInstall: async () => undefined, loopVersion });
      const [shown] = boxes();
      expect(shown?.message).toBe(translate("startup.newerDataNotYetTitle"));
      expect(shown?.detail).toBe(translate("startup.newerDataNotYetBody", { version: "1.2.3" }));
      expect(shown?.detail).toMatch(/newer version/iu);
      expect(shown?.detail).toMatch(/1\.2\.3/u);
      expect(shown?.detail).toMatch(/not available yet/iu);
      expect(shown?.detail).toMatch(/quit/iu);
      expect(shown?.detail).toMatch(/not reset or overwritten/iu);
    });
  }

  it("names no update, download, install, release or OpenBot link in what the user reads", () => {
    const text = [
      translate("startup.newerDataNotYetTitle"),
      translate("startup.newerDataNotYetBody", { version: "1.2.3" }),
    ].join("\n");
    expect(text).not.toMatch(/https?:|download|openbot\.run|nightly-labs|github/iu);
    expect(text).not.toMatch(/\binstall(ing)? the latest\b|\bupdating\b/iu);
  });
});
