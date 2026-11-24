import type { AppInfo, CentralAuthUser } from "@openbot/contracts/ipc";
import { usePlatform } from "./platform";

export const LOCAL_ACCOUNT_FALLBACK: CentralAuthUser = {
  id: "local-owner",
  email: "",
  name: null,
  avatarUrl: null,
  analyticsEnabled: false,
  chatColor: null,
};

export function centralServicesOff(appInfo: AppInfo | null): boolean {
  return appInfo?.centralServicesUnavailable === true;
}

export function useCentralServicesOff(): () => boolean {
  const platform = usePlatform();
  return () => centralServicesOff(platform.appInfo());
}

export function gateAccount(
  off: boolean,
  signedIn: CentralAuthUser | null,
  visible: CentralAuthUser | null,
): CentralAuthUser | null {
  if (off) return signedIn ?? LOCAL_ACCOUNT_FALLBACK;
  return visible;
}

export function splashWaitsForAccount(off: boolean, status: string): boolean {
  return !off && status === "loading";
}

export function localProfileStepShown(input: { off: boolean; setupCompleted: boolean; name: string | null }): boolean {
  return input.off && !input.setupCompleted && input.name === null;
}
