import type { AppInfo } from "@openbot/contracts/ipc";
import { describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => vi.fn());

vi.mock("@openbot/telemetry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@openbot/telemetry")>()),
  openPanelTransport: transport,
}));

import { DesktopAnalytics } from "./analytics";
import { configureDesktopReports, configureWebReports } from "./error-reports";

const info: AppInfo = {
  name: "E6 Code 2",
  version: "0.0.0",
  platform: "darwin",
  variant: "production",
  analyticsCaptureUrl: "http://127.0.0.1:9",
  analyticsInstallId: "install-1",
};

describe("the window sends no analytics and no error reports in this build", () => {
  it("creates no analytics client for a production build, even with a capture URL", () => {
    const createClient = vi.fn();
    const analytics = new DesktopAnalytics(createClient);
    expect(analytics.configure(info)).toBe(false);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("creates no analytics client for the web client either", () => {
    const createClient = vi.fn();
    const analytics = new DesktopAnalytics(createClient);
    expect(analytics.configureWeb({ version: "0.0.0", user: null, enabled: true })).toBe(false);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("builds no report transport and no report queue for the desktop window or the web client", () => {
    configureDesktopReports(info, true, { id: "u1", email: "u@example.test" });
    configureWebReports({ id: "u1", email: "u@example.test" });
    expect(transport).not.toHaveBeenCalled();
  });
});
