import { beforeEach, describe, expect, it } from "vitest";
import {
  pendingStartupReports,
  reportNotification,
  setWebAccountPending,
  setWebReportsEnabled,
  webAccountPending,
} from "../../error-reports";
import { createWebAccountCalls } from "./web-account";
import { followAccountAnalytics, sendWebAnalyticsChoice } from "./web-analytics";

/**
 * The hosted web client must not sync a consent choice, send an error report or keep one in memory while analytics are
 * cut (ANALYTICS_AVAILABLE is false): a returning user with an old, unsent choice makes no request on session restore
 * or sign-in, and nothing is written to their storage.
 */

const PENDING_KEY = "openbot:web:analytics-account-pending";
const PREFERENCE_KEY = "openbot:web:error-reports-enabled";

const requests: string[] = [];

const fakeFetch: typeof fetch = Object.assign(
  async (input: Parameters<typeof fetch>[0]) => {
    requests.push(String(input));
    return new Response(JSON.stringify({ analyticsEnabled: true }), { status: 200 });
  },
  { preconnect: () => undefined },
);

function stored(): Record<string, string | null> {
  return Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index) ?? "";
      return [key, localStorage.getItem(key)];
    }),
  );
}

function calls() {
  return createWebAccountCalls(fakeFetch, async () => undefined);
}

beforeEach(() => {
  requests.length = 0;
  localStorage.clear();
  localStorage.setItem(PENDING_KEY, JSON.stringify({ enabled: true, at: Date.now() - 60_000 }));
  localStorage.setItem(PREFERENCE_KEY, "true");
});

describe("a returning hosted-web user with an old, unsent consent choice", () => {
  it("makes no request when the session is restored, and nothing in storage changes", async () => {
    const before = stored();
    await sendWebAnalyticsChoice(calls());
    await followAccountAnalytics(true, calls());
    await followAccountAnalytics(false, calls());
    await followAccountAnalytics(null, calls());
    expect(requests).toEqual([]);
    expect(stored()).toEqual(before);
  });

  it("makes no request when the account is read at sign-in, whatever the account says", async () => {
    await followAccountAnalytics(false, calls());
    await followAccountAnalytics(undefined, calls());
    expect(requests).toEqual([]);
    expect(requests.filter((request) => request.includes("analytics"))).toEqual([]);
  });

  it("has no pending choice to send: the stored one is ignored", () => {
    expect(webAccountPending()).toBeNull();
  });

  it("cannot write a choice: remembering one is refused, and storage keeps what it had", () => {
    const before = stored();
    expect(setWebReportsEnabled(true)).toBe(false);
    expect(setWebReportsEnabled(false)).toBe(false);
    setWebAccountPending(false);
    setWebAccountPending(null);
    expect(stored()).toEqual(before);
  });
});

describe("a renderer error report while analytics are cut", () => {
  it("is dropped at once: nothing is buffered in memory", () => {
    for (let count = 0; count < 1_100; count += 1) {
      reportNotification({
        operation: "other",
        source: "system",
        severity: "error",
        presentation: "banner",
        cause_code: "unknown",
      });
    }
    expect(pendingStartupReports()).toBe(0);
  });
});
