import type { AppInfo } from "@openbot/contracts/ipc";

/**
 * Whether the web client is built with central services. The renderer cannot import the main process policy
 * (`src/main/central-services-policy.ts`), so the web build holds its own copy, and `web-app-info.test.ts` pins the two
 * to each other.
 */
export const WEB_CENTRAL_SERVICES_AVAILABLE = false;

/** The web client's app info, with the same central-services policy flag as the desktop app (T7). */
export function webAppInfo(centralServicesAvailable: boolean = WEB_CENTRAL_SERVICES_AVAILABLE): AppInfo {
  return {
    name: "E6 Code",
    version: "web",
    platform: "darwin",
    variant: "production",
    ...(centralServicesAvailable ? {} : { centralServicesUnavailable: true }),
  };
}

export const WEB_APP_INFO: AppInfo = webAppInfo();
