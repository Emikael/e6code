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

/** Unknown means off: until the app says otherwise, nothing central is fetched or shown. */
export function centralServicesOff(appInfo: AppInfo | null | undefined): boolean {
  return appInfo === null || appInfo === undefined || appInfo.centralServicesUnavailable === true;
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

export type LocalOnboardingStep = "language" | "name";

export function localOnboardingStep(input: {
  off: boolean;
  setupCompleted: boolean;
  languageDone: boolean;
  name: string | null;
}): LocalOnboardingStep | null {
  if (!input.off || input.setupCompleted) return null;
  if (!input.languageDone) return "language";
  return localProfileStepShown(input) ? "name" : null;
}

export function workspaceShown(input: {
  account: boolean;
  onboarding: LocalOnboardingStep | null;
  setupCompleted: boolean;
  hasContent: boolean;
}): boolean {
  return input.account && input.onboarding === null && (input.setupCompleted || !input.hasContent);
}

export function splashReady(input: {
  started: boolean;
  waitsForAccount: boolean;
  workspaceShown: boolean;
  workspaceReady: boolean;
  updateRequired: boolean;
}): boolean {
  return (
    input.started && !input.waitsForAccount && (!input.workspaceShown || input.workspaceReady || input.updateRequired)
  );
}

export function accountServersFor<Server extends { kind: string; thisComputer?: true | undefined }>(
  off: boolean,
  servers: readonly Server[],
): Server[] {
  return off ? [] : servers.filter((server) => server.kind === "remote" && server.thisComputer !== true);
}
