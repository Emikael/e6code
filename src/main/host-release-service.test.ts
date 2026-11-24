import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { HostReleaseService } from "./host-release-service";

function manifest(version: string, files: string[]): string {
  return `version: ${version}\nfiles:\n${files.map((file) => `  - url: ${file}\n    sha512: x\n    size: 1`).join("\n")}\n`;
}

function release(files: string[]) {
  const handler = vi.fn(async () => new Response(manifest("1.1.0", files)));
  return Object.assign(handler, { preconnect: () => undefined });
}

function check(options: {
  updatesAvailable?: boolean;
  fetch: typeof fetch;
  platform?: NodeJS.Platform;
  arch?: string;
}) {
  const service = new HostReleaseService({
    currentVersion: "1.0.0",
    packaged: true,
    platform: options.platform ?? "darwin",
    arch: options.arch ?? "arm64",
    environment: {},
    updateStatus: () => ({ phase: "unsupported" }),
    installationMode: null,
    fetch: options.fetch,
    ...(options.updatesAvailable === undefined ? {} : { updatesAvailable: options.updatesAvailable }),
  });
  return Effect.runPromise(service.check());
}

describe("the release check of the host", () => {
  it("makes no request while updates are switched off, and says the release is unavailable", async () => {
    const request = release(["E6-Code-2-1.1.0-arm64.zip"]);
    const status = await check({ fetch: request });
    expect(request).not.toHaveBeenCalled();
    expect(status.phase).toBe("unavailable");
  });
});

describe("the release asset names, when the check is allowed", () => {
  const cases: [NodeJS.Platform, string, string][] = [
    ["darwin", "arm64", "E6-Code-2-1.1.0-arm64.zip"],
    ["darwin", "x64", "E6-Code-2-1.1.0-x64.zip"],
    ["win32", "x64", "E6-Code-2-1.1.0-x64.exe"],
    ["linux", "x64", "E6-Code-2-1.1.0-x86_64.AppImage"],
    ["linux", "arm64", "E6-Code-2-1.1.0-arm64.AppImage"],
  ];

  for (const [platform, arch, asset] of cases) {
    it(`accepts ${asset} on ${platform} ${arch}, which has no space`, async () => {
      const request = release([asset]);
      const status = await check({ updatesAvailable: true, platform, arch, fetch: request });
      expect(asset).not.toMatch(/\s/u);
      expect(request).toHaveBeenCalledTimes(1);
      expect(status).toMatchObject({ phase: "available", latestVersion: "1.1.0" });
    });

    it(`does not take the old OpenBot name or one with spaces on ${platform} ${arch}`, async () => {
      for (const wrong of [asset.replace("E6-Code-2", "OpenBot"), asset.replace("E6-Code-2", "E6 Code 2")]) {
        const status = await check({ updatesAvailable: true, platform, arch, fetch: release([wrong]) });
        expect(status.phase).toBe("error");
      }
    });
  }
});
