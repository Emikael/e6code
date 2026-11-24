import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hostAllowsTenantLaunch } from "./host-update-coordinator";
import { writeProtocolJson } from "./host-update-files";
import { relaunchManagedTenant } from "./host-update-relaunch";

const UID = process.getuid?.() ?? 501;
const STALE_PHASES = ["stopping", "installing", "failed", "released", "aborted"] as const;

async function writeHost(directory: string, phase: (typeof STALE_PHASES)[number] | "idle") {
  await Effect.runPromise(writeProtocolJson(join(directory, "config.json"), { managed: true, tenants: [UID] }));
  await Effect.runPromise(
    writeProtocolJson(join(directory, "state.json"), {
      phase,
      cycle: "cycle-1",
      version: "9.9.9",
      updatedAt: 1,
      error: phase === "failed" ? "Install failed." : null,
    }),
  );
}

function operations() {
  return {
    runningTenants: vi.fn(async () => []),
    installedVersion: vi.fn(async () => "9.9.9"),
    open: vi.fn(async () => undefined),
  };
}

describe("host-update state at startup and relaunch while updates are off", () => {
  let directory = "";

  beforeEach(() => {
    directory = mkdtempSync(join(realpathSync(tmpdir()), "e6-host-startup-"));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  describe("the startup check", () => {
    for (const phase of STALE_PHASES) {
      it(`does not quit the app for a stale "${phase}" state`, async () => {
        await writeHost(directory, phase);
        await expect(
          Effect.runPromise(hostAllowsTenantLaunch({ directory, hostUid: UID, platform: "darwin" })),
        ).resolves.toBe(true);
      });
    }

    it("does not read the host files at all: a damaged state file changes nothing", async () => {
      await writeHost(directory, "stopping");
      writeFileSync(join(directory, "state.json"), "{ damaged");
      await expect(
        Effect.runPromise(hostAllowsTenantLaunch({ directory, hostUid: UID, platform: "darwin" })),
      ).resolves.toBe(true);
    });

    it("with the test seam on, quits for stopping, installing and failed, and lets the rest start", async () => {
      const allows = async (phase: (typeof STALE_PHASES)[number] | "idle") => {
        await writeHost(directory, phase);
        return Effect.runPromise(
          hostAllowsTenantLaunch({ directory, hostUid: UID, platform: "darwin", updatesAvailable: true }),
        );
      };
      expect(await allows("stopping")).toBe(false);
      expect(await allows("installing")).toBe(false);
      expect(await allows("failed")).toBe(false);
      expect(await allows("released")).toBe(true);
      expect(await allows("idle")).toBe(true);
    });

    it("with the test seam on, reads the state: a damaged file is an error", async () => {
      await writeHost(directory, "stopping");
      writeFileSync(join(directory, "state.json"), "{ damaged");
      await expect(
        Effect.runPromise(
          hostAllowsTenantLaunch({ directory, hostUid: UID, platform: "darwin", updatesAvailable: true }),
        ),
      ).rejects.toBeDefined();
    });
  });

  describe("the relaunch helper", () => {
    for (const phase of STALE_PHASES) {
      it(`never opens the app and touches nothing for a stale "${phase}" state`, async () => {
        await writeHost(directory, phase);
        const ops = operations();
        await Effect.runPromise(relaunchManagedTenant(UID, ops, directory, UID));
        expect(ops.open).not.toHaveBeenCalled();
        expect(ops.runningTenants).not.toHaveBeenCalled();
        expect(ops.installedVersion).not.toHaveBeenCalled();
      });
    }

    it("does not read the host files at all", async () => {
      await writeHost(directory, "released");
      writeFileSync(join(directory, "state.json"), "{ damaged");
      const ops = operations();
      await expect(Effect.runPromise(relaunchManagedTenant(UID, ops, directory, UID))).resolves.toBeUndefined();
      expect(ops.open).not.toHaveBeenCalled();
    });

    it("with the test seam on, opens the app after a released or aborted state and for no other", async () => {
      const opens = async (phase: (typeof STALE_PHASES)[number]) => {
        await writeHost(directory, phase);
        const ops = operations();
        await Effect.runPromise(relaunchManagedTenant(UID, ops, directory, UID, true));
        return ops.open.mock.calls.length;
      };
      expect(await opens("released")).toBe(1);
      expect(await opens("aborted")).toBe(1);
      expect(await opens("stopping")).toBe(0);
      expect(await opens("installing")).toBe(0);
      expect(await opens("failed")).toBe(0);
    });
  });
});
