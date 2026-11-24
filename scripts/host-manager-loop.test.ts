import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startHostManagerLoop } from "./host-manager-loop";

describe("the Host Manager release loop", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("while updates are off never runs a cycle, at start or on any later timer", async () => {
    const run = vi.fn();
    const loop = startHostManagerLoop({ run, intervalMs: 1_000 });
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    expect(run).not.toHaveBeenCalled();
    expect(loop.active).toBe(false);
    loop.stop();
  });

  it("while updates are off keeps the process alive without doing anything, so launchd does not restart it", async () => {
    const run = vi.fn();
    const loop = startHostManagerLoop({ run, intervalMs: 1_000 });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).not.toHaveBeenCalled();
    loop.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("with the test seam on runs once at start and then every interval", async () => {
    const run = vi.fn();
    const loop = startHostManagerLoop({ run, intervalMs: 1_000, updatesAvailable: true });
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(run).toHaveBeenCalledTimes(4);
    expect(loop.active).toBe(true);
    loop.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is what the daemon uses: host-manager.ts starts no timer of its own", () => {
    const source = readFileSync(join(import.meta.dirname, "host-manager.ts"), "utf8");
    expect(source).toContain("startHostManagerLoop");
    expect(source).not.toMatch(/setInterval\(/u);
    expect(source).not.toMatch(/\brun\(\);/u);
  });
});
