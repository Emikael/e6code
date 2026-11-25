import type { CentralAuthUser } from "@openbot/contracts/ipc";
import { ANALYTICS_AVAILABLE } from "@openbot/telemetry";
import { version } from "../../../../../package.json";
import { type DesktopAnalyticsProperties, desktopAnalytics } from "../../analytics";
import {
  setWebAccountPending,
  setWebReportsEnabled,
  WEB_PREFERENCE,
  webAccountPending,
  webKeepsOff,
  webReportsEnabled,
} from "../../error-reports";
import type { WebAccountCalls } from "./web-account";

export function configureWebAnalytics(account: CentralAuthUser | null): void {
  desktopAnalytics.configureWeb({ version, user: account, enabled: webReportsEnabled() });
}

export function trackBillingReturn(event: DesktopAnalyticsProperties<"billing_return_viewed">): void {
  desktopAnalytics.track("billing_return_viewed", event);
}

export function setWebAnalyticsEnabled(value: boolean): boolean {
  if (!value) desktopAnalytics.setTrackingEnabled(false, { recordOptOut: true });
  const enabled = setWebReportsEnabled(value);
  desktopAnalytics.setTrackingEnabled(enabled);
  setWebAccountPending(value);
  return enabled;
}

let sending = false;

export async function sendWebAnalyticsChoice(calls: Pick<WebAccountCalls, "updateAnalytics">): Promise<void> {
  // A saved, unsent choice is never sent while analytics are cut: no request to the account.
  if (!ANALYTICS_AVAILABLE || sending) return;
  sending = true;
  try {
    for (let choice = webAccountPending(); choice; choice = webAccountPending()) {
      const account = await calls.updateAnalytics(choice.enabled, Math.max(0, Date.now() - choice.at));
      if (webAccountPending()?.at !== choice.at) continue;
      setWebAccountPending(null);
      if (account === null || account === choice.enabled || (account && webKeepsOff())) continue;
      setWebReportsEnabled(account);
      followWebReportsPreference();
    }
  } finally {
    sending = false;
  }
}

/** What the account says about analytics, when a session is restored or a user signs in. Nothing while analytics are cut. */
export async function followAccountAnalytics(
  answer: boolean | null | undefined,
  calls: Pick<WebAccountCalls, "updateAnalytics">,
): Promise<void> {
  if (!ANALYTICS_AVAILABLE) return;
  if (webAccountPending()) return sendWebAnalyticsChoice(calls);
  if (answer === null || answer === undefined || answer === webReportsEnabled()) return;
  if (answer && webKeepsOff()) return;
  setWebReportsEnabled(answer);
  followWebReportsPreference();
}

export function followWebReportsPreference(): void {
  desktopAnalytics.setTrackingEnabled(webReportsEnabled());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === WEB_PREFERENCE) followWebReportsPreference();
  });
}
