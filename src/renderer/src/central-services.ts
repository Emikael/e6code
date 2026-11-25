import { HIDDEN_FEATURES, type HiddenFeatures, isHidden } from "@openbot/contracts/hidden-features";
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

/**
 * A hosted-site event in chat history (imported history, an archive) names a site on OpenBot's hosting. With central
 * services off there is no opener, so the host name is plain text and the rest of the event is kept.
 */
export function hostedSiteOpener<Open extends (url: string) => void>(
  off: boolean,
  open: Open,
  hidden: HiddenFeatures = HIDDEN_FEATURES,
): Open | undefined {
  return off || isHidden("hosted-sites", hidden) ? undefined : open;
}

/** An action that needs a central call: with central services off it is not offered (the stored history stays). */
export function onlyWhileCentralOn<Action>(off: boolean, action: Action | undefined): Action | undefined {
  return off ? undefined : action;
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
