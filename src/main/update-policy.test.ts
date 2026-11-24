import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UPDATES_AVAILABLE } from "./update-policy";
import { loadElectronUpdater, UpdateService } from "./update-service";

function spyAdapter() {
  const calls = { check: 0, download: 0, install: 0 };
  const adapter = {
    allowPrerelease: false,
    autoDownload: false,
    autoInstallOnAppQuit: false,
    checkForUpdates: async () => {
      calls.check += 1;
      return null;
    },
    downloadUpdate: async () => {
      calls.download += 1;
      return [];
    },
    on: () => undefined,
    quitAndInstall: () => {
      calls.install += 1;
    },
  };
  return { calls, adapter };
}

function options(extra: { updatesAvailable?: boolean } = {}) {
  return {
    currentVersion: "1.0.0",
    enabled: true,
    autoDownload: true,
    beforeInstall: async () => undefined,
    initialCheckDelayMs: 10,
    checkIntervalMs: 20,
    ...extra,
  };
}

describe("the update switch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is off", () => {
    expect(UPDATES_AVAILABLE).toBe(false);
  });

  it("never calls a check, a download or an install, even when the caller says the service is enabled", async () => {
    const { calls, adapter } = spyAdapter();
    const service = new UpdateService(adapter, options());
    service.start();
    await vi.advanceTimersByTimeAsync(120_000);
    await Effect.runPromise(service.checkForUpdates());
    await Effect.runPromise(service.downloadUpdate());
    await Effect.runPromise(service.installUpdate()).catch(() => undefined);
    service.resume();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toEqual({ check: 0, download: 0, install: 0 });
    await Effect.runPromise(service.stop());
  });

  it("reports that updates are not available yet: phase unsupported, no error code, no progress", () => {
    const { adapter } = spyAdapter();
    const status = new UpdateService(adapter, options()).getStatus();
    expect(status).toMatchObject({ phase: "unsupported", errorCode: null, progress: null, availableVersion: null });
    expect(status.message).toBe(sourceText("error.update.notYet"));
    expect(status.message).toMatch(/not available yet/iu);
  });

  it("leaves the adapter untouched even if it is asked to be started with checks scheduled", async () => {
    const { calls, adapter } = spyAdapter();
    const service = new UpdateService(adapter, options());
    service.start(true);
    expect(adapter.autoDownload).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(calls.check).toBe(0);
    await Effect.runPromise(service.stop());
  });

  it("only the switch decides: with the test seam turned on the same service does check", async () => {
    const { calls, adapter } = spyAdapter();
    const service = new UpdateService(adapter, options({ updatesAvailable: true }));
    service.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls.check).toBeGreaterThan(0);
    await Effect.runPromise(service.stop());
  });

  it("does not load the electron updater at all", async () => {
    await expect(loadElectronUpdater()).resolves.toBeNull();
  });
});

describe("no production code turns the update switch back on", () => {
  function sources(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sources(path);
      return /\.tsx?$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [path] : [];
    });
  }

  it("passes the seam only from tests and scripts, never from src", () => {
    const root = join(import.meta.dirname, "..");
    const users = sources(root).filter((file) =>
      /\bupdatesAvailable\s*:(?!\s*boolean\b)/u.test(readFileSync(file, "utf8")),
    );
    expect(users.map((file) => file.slice(root.length + 1)).sort()).toEqual([]);
  });

  it("defines the switch in one place only", () => {
    const root = join(import.meta.dirname, "..");
    const definers = sources(root).filter((file) =>
      /export const UPDATES_AVAILABLE\s*=/u.test(readFileSync(file, "utf8")),
    );
    expect(definers.map((file) => file.slice(root.length + 1))).toEqual(["main/update-policy.ts"]);
  });
});
