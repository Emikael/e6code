// @vitest-environment node

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCentralAuthManager } from "./account-service-access";
import { LocalAccountManager } from "./local-account-manager";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-startup-test", isPackaged: true },
  net: { fetch: () => Promise.reject(new Error("The network must not be used.")) },
  safeStorage: { isEncryptionAvailable: () => false },
}));

describe("startup with a stale API address in the environment", () => {
  afterEach(() => vi.unstubAllEnvs());

  for (const value of ["not a url", "ftp://example.com", "http://example.com:99999", "https://", ""]) {
    it(`starts the local account with OPENBOT_AUTH_API_URL=${JSON.stringify(value)}`, () => {
      vi.stubEnv("OPENBOT_AUTH_API_URL", value);
      vi.stubEnv("OPENBOT_MOBILE_AUTH_API_URL", value);
      expect(createCentralAuthManager({ confirmSessionAtStart: false })).toBeInstanceOf(LocalAccountManager);
    });
  }

  it("never parses the address anywhere else in the application services", () => {
    const source = readFileSync(join(import.meta.dirname, "application-services.ts"), "utf8");
    const lines = source.split("\n").filter((line) => line.includes("centralAuthApiUrl()"));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toContain("CENTRAL_SERVICES_AVAILABLE");
  });
});

describe("stored push and live activity registrations", () => {
  it("are not loaded and are not handed to the host while central services are off", () => {
    const source = readFileSync(join(import.meta.dirname, "application-services.ts"), "utf8");
    expect(source).toMatch(
      /const pushNotificationStore = CENTRAL_SERVICES_AVAILABLE\s+\? new PushNotificationStore\(/u,
    );
    expect(source).toMatch(/if \(pushNotificationStore\) await runCauseEffect\(pushNotificationStore\.load\(\)\)/u);
    expect(source).toMatch(/\.\.\.\(pushNotificationStore\s+\? \{\s+sendLiveActivityPush:/u);
  });
});
