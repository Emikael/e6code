import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hostAllowsTenantLaunch } from "./host-update-coordinator";
import { verifyHostDirectory, writeProtocolJson } from "./host-update-files";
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

/**
 * The app trusts a host folder only when no folder above it is open to others. The real one is under /Library. The
 * temp folder passes on macOS, but not on Linux, where it is in /tmp. The ignored build folder of the checkout is
 * the second place to try.
 */
const BASES = [tmpdir(), join(import.meta.dirname, "../../.openbot-build")];

/** Each folder from this one up to the root, with its owner and mode, for the error message. */
function foldersUpFrom(path: string): string[] {
  const info = lstatSync(path);
  const line = `${path} (owner ${info.uid}, mode ${(info.mode & 0o7777).toString(8)})`;
  return dirname(path) === path ? [line] : [line, ...foldersUpFrom(dirname(path))];
}

/** A new folder that the app's own check accepts. */
async function trustedHostDirectory(): Promise<string> {
  const refused: string[] = [];
  for (const base of BASES) {
    mkdirSync(base, { recursive: true, mode: 0o700 });
    const directory = mkdtempSync(join(realpathSync(base), "e6-host-startup-"));
    const accepted = await Effect.runPromise(verifyHostDirectory(directory, UID)).then(
      () => true,
      () => false,
    );
    if (accepted) return directory;
    refused.push(foldersUpFrom(directory).join(", "));
    rmSync(directory, { recursive: true, force: true });
  }
  throw new Error(`The app's folder check refuses every place for the test's host files: ${refused.join("; ")}`);
}

describe("host-update state at startup and relaunch while updates are off", () => {
  let directory = "";

  beforeEach(async () => {
    directory = await trustedHostDirectory();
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
      ).rejects.toMatchObject({ cause: expect.any(SyntaxError) });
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
