import {
  ANALYTICS_AVAILABLE,
  openPanelTransport,
  type Report,
  ReportQueue,
  type ReportStorage,
  safeProperties,
} from "@openbot/telemetry";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { HostAnalytics } from "./analytics";

function failureProperties() {
  const properties = safeProperties({
    area: "agent",
    operation: "turn",
    source: "host",
    severity: "error",
    failure_code: "agent_failed",
    cause_code: "unknown",
  });
  if (properties === null) throw new Error("The test properties were refused.");
  return properties;
}

const REPORT: Report = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "system_operation_failed",
  timestamp: "2026-01-01T00:00:00.000Z",
  profileId: "profile-1",
  surface: "desktop_host",
  app_version: "0.0.0",
  platform: "darwin",
  event_schema_version: 1,
  properties: failureProperties(),
};

function fetchSpy() {
  const calls = vi.fn();
  const send: typeof fetch = Object.assign(
    async () => {
      calls();
      return new Response(null, { status: 202 });
    },
    { preconnect: () => undefined },
  );
  return { send, calls };
}

describe("product analytics and error reports cannot be switched on in this build", () => {
  it("has no analytics availability: E6 has no collector", () => {
    expect(ANALYTICS_AVAILABLE).toBe(false);
  });

  it("builds a report transport that never calls fetch, even when it is given an endpoint", async () => {
    const send = fetchSpy();
    const transport = openPanelTransport({
      clientId: "client",
      endpoint: "http://127.0.0.1:9/track",
      fetch: send.send,
    });
    const sent = await Effect.runPromise(transport(REPORT, new AbortController().signal));
    expect(sent).toBe(false);
    expect(send.calls).not.toHaveBeenCalled();
  });

  it("has no default endpoint: a transport without one cannot reach any host either", async () => {
    const send = fetchSpy();
    const transport = openPanelTransport({ clientId: "client", fetch: send.send });
    await Effect.runPromise(transport(REPORT, new AbortController().signal));
    expect(send.calls).not.toHaveBeenCalled();
  });

  it("creates no analytics client and uses no report queue in the host, though it is told it is enabled", async () => {
    const createClient = vi.fn();
    const sent = vi.fn();
    const storage: ReportStorage = {
      read: vi.fn(() => Effect.succeed(null)),
      write: vi.fn(() => Effect.void),
    };
    const reports = new ReportQueue(storage, (report) => Effect.sync(() => sent(report) === undefined), {
      surface: "desktop_host",
      app_version: "0.0.0",
      platform: "darwin",
      event_schema_version: 1,
    });
    const analytics = new HostAnalytics(
      {
        reports,
        enabled: true,
        apiUrl: "http://127.0.0.1:9",
        trackingEnabled: true,
        installId: "install-1",
        appVersion: "0.0.0",
        platform: "darwin",
        resolveOwner: () => ({ id: "owner-1", email: "owner@example.test" }),
        resolveAgent: () => null,
      },
      createClient,
    );
    analytics.setTrackingEnabled(true);
    analytics.handleFailure({ code: "claude_failed", causeCode: "unknown", agentId: "agent-1" });
    analytics.flushPending();
    analytics.clear();
    // Let any forked report work run before looking: yielding twice lets queued fibres start.
    await Effect.runPromise(Effect.yieldNow);
    await Effect.runPromise(Effect.yieldNow);
    expect(createClient).not.toHaveBeenCalled();
    expect(storage.read).not.toHaveBeenCalled();
    expect(storage.write).not.toHaveBeenCalled();
    expect(sent).not.toHaveBeenCalled();
  });
});
