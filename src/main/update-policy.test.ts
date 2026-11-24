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

describe("the host-managed state cannot change what Settings shows while updates are off", () => {
  const NOT_YET = sourceText("error.update.notYet");

  function service() {
    return new UpdateService(spyAdapter().adapter, options());
  }

  function expectNotYet(status: ReturnType<UpdateService["getStatus"]>) {
    expect(status).toMatchObject({ phase: "unsupported", errorCode: null, progress: null, availableVersion: null });
    expect(status.message).toBe(NOT_YET);
    expect(status.managedByHost).toBeUndefined();
  }

  it("keeps the message when the host takes over and gives control back", () => {
    const updates = service();
    updates.setManagedByHost(true);
    expectNotYet(updates.getStatus());
    updates.setManagedByHost(false);
    expectNotYet(updates.getStatus());
  });

  it("ignores every host state, a failed install included", () => {
    const updates = service();
    updates.setManagedByHost(true);
    for (const phase of ["idle", "downloading", "waiting", "stopping", "installing", "released"] as const) {
      updates.setHostState({ phase, cycle: "c", version: "9.9.9", updatedAt: 1, error: null });
      expectNotYet(updates.getStatus());
    }
    updates.setHostState({ phase: "failed", cycle: "c", version: "9.9.9", updatedAt: 2, error: "Install failed." });
    expectNotYet(updates.getStatus());
    updates.setHostState({ phase: "aborted", cycle: "c", version: null, updatedAt: 3, error: "Stopped." });
    expectNotYet(updates.getStatus());
  });

  it("does not emit a status change for host events", () => {
    const updates = service();
    const seen: string[] = [];
    updates.on("status", (status) => seen.push(status.phase));
    updates.setManagedByHost(true);
    updates.setHostState({ phase: "failed", cycle: "c", version: "9.9.9", updatedAt: 2, error: "Install failed." });
    updates.setManagedByHost(false);
    expect(seen).toEqual([]);
  });

  it("still follows the host when the test seam turns updates on", () => {
    const updates = new UpdateService(spyAdapter().adapter, options({ updatesAvailable: true }));
    updates.setManagedByHost(true);
    updates.setHostState({ phase: "failed", cycle: "c", version: "9.9.9", updatedAt: 2, error: "Install failed." });
    expect(updates.getStatus()).toMatchObject({ phase: "error", errorCode: "install_failed", managedByHost: true });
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
