import type { AppInfo, CentralAuthUser } from "@openbot/contracts/ipc";
import { isBoolean, isDynamicRecord, isNumber } from "@openbot/contracts/runtime-values";
import {
  ANALYTICS_AVAILABLE,
  ANALYTICS_GENERATIONS,
  analyticsOnByDefault,
  classifyFailure,
  type FailureProperties,
  openPanelTransport,
  ReportQueue,
  safeProperties,
} from "@openbot/telemetry";
import { indexedReportStorage } from "@openbot/telemetry/browser";
import { Effect } from "effect";

export const ANALYTICS_SCHEMA_VERSION = ANALYTICS_GENERATIONS.desktop;

let queue: ReportQueue | undefined;
let enabled = false;
let configured = false;
const startup: { properties: FailureProperties; timestamp: number }[] = [];
let profileId: string | null = null;
let installId: string | null = null;
export const WEB_PREFERENCE = "openbot:web:error-reports-enabled";
const WEB_ACCOUNT_PENDING = "openbot:web:analytics-account-pending";
const WEB_KEEP_OFF = "openbot:web:analytics-keep-off";

export function configureDesktopReports(
  info: AppInfo,
  tracking: boolean,
  user: Pick<CentralAuthUser, "id" | "email"> | null,
): void {
  const capture = info.analyticsCaptureUrl;
  if (!ANALYTICS_AVAILABLE || capture === undefined) return;
  queue ??= new ReportQueue(
    indexedReportStorage("openbot-desktop-error-reports-v1"),
    openPanelTransport({ clientId: "6c989975-87ef-4f0c-857e-ab449a65b5c2", endpoint: `${capture}/track` }),
    {
      surface: "desktop",
      platform: info.platform,
      app_version: info.version,
      event_schema_version: ANALYTICS_SCHEMA_VERSION,
    },
  );
  installId = info.analyticsInstallId ?? null;
  configureErrorReports(tracking, user?.id ?? null);
}

export function configureErrorReports(tracking: boolean, accountId: string | null = profileId): void {
  enabled = tracking;
  profileId = accountId;
  if (queue) {
    const initial = !configured;
    configured = true;
    const account = tracking ? accountId : null;
    const subject = tracking ? accountId : installId;
    const sending = tracking || subject !== null;
    Effect.runFork(
      queue.configure(sending, subject).pipe(
        Effect.andThen(() => {
          const pending = startup.splice(0);
          return initial && sending && account === null
            ? Effect.forEach(pending, (entry) =>
                queue ? queue.record("notification_shown", entry.properties, entry.timestamp) : Effect.void,
              )
            : Effect.void;
        }),
      ),
    );
  }
}

let webSignedIn = false;
let webChoice: boolean | null = null;

export function webReportsEnabled(): boolean {
  if (!ANALYTICS_AVAILABLE) return false;
  try {
    const stored = localStorage.getItem(WEB_PREFERENCE);
    if (stored !== null) return stored === "true";
  } catch {
    return false;
  }
  return webChoice ?? (webSignedIn || webAnalyticsDefault());
}

function webAnalyticsDefault(): boolean {
  try {
    const region = new Intl.Locale(navigator.language).region;
    return region !== undefined && analyticsOnByDefault(region, Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

export function configureWebReports(user: Pick<CentralAuthUser, "id" | "email"> | null): void {
  webSignedIn = user !== null;
  // The hosted web client has no collector: nothing is queued or sent from it.
  if (!ANALYTICS_AVAILABLE) return;
}

export function webKeepsOff(): boolean {
  try {
    return localStorage.getItem(WEB_PREFERENCE) === "false" && localStorage.getItem(WEB_KEEP_OFF) !== "false";
  } catch {
    return true;
  }
}

export function setWebReportsEnabled(value: boolean): boolean {
  // A consent choice is not remembered while analytics are cut: no write to the user's storage.
  if (!ANALYTICS_AVAILABLE) return false;
  if (!value) configureErrorReports(false);
  webChoice = value;
  try {
    const keepOff = !value && webKeepsOff();
    localStorage.setItem(WEB_PREFERENCE, String(value));
    localStorage.setItem(WEB_KEEP_OFF, String(keepOff));
    configureErrorReports(value);
  } catch {
    configureErrorReports(false);
  }
  return enabled;
}

export interface WebAccountPending {
  enabled: boolean;
  at: number;
}

export function webAccountPending(): WebAccountPending | null {
  // An old, unsent choice is ignored: it is never synced to the account.
  if (!ANALYTICS_AVAILABLE) return null;
  try {
    const stored = JSON.parse(localStorage.getItem(WEB_ACCOUNT_PENDING) ?? "null");
    return isDynamicRecord(stored) && isBoolean(stored.enabled) && isNumber(stored.at)
      ? { enabled: stored.enabled, at: stored.at }
      : null;
  } catch {
    return null;
  }
}

export function setWebAccountPending(value: boolean | null): void {
  if (!ANALYTICS_AVAILABLE) return;
  try {
    if (value === null) localStorage.removeItem(WEB_ACCOUNT_PENDING);
    else localStorage.setItem(WEB_ACCOUNT_PENDING, JSON.stringify({ enabled: value, at: Date.now() }));
  } catch {}
}

/** The reports held in memory until a queue is configured; always 0 while analytics are cut. */
export function pendingStartupReports(): number {
  return startup.length;
}

export function reportNotification(properties: FailureProperties): void {
  // Analytics and error reports are cut: nothing is recorded, and nothing waits in memory for a queue that never comes.
  if (!ANALYTICS_AVAILABLE) return;
  if (queue) Effect.runFork(queue.record("notification_shown", properties));
  else if (!configured) {
    const safe = safeProperties(properties);
    if (safe) startup.push({ properties: safe, timestamp: Date.now() });
    if (startup.length > 1_000) startup.shift();
  }
}

export function reportErrorBanner(error: unknown, operation: FailureProperties["operation"] = "other"): void {
  reportNotification({
    operation,
    source: "system",
    severity: "error",
    presentation: "banner",
    cause_code: classifyFailure(error),
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    if (queue) Effect.runFork(queue.flush());
  });
  window.addEventListener("storage", (event) => {
    if (event.key === WEB_PREFERENCE) configureErrorReports(webReportsEnabled());
  });
}
