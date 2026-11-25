import { type HiddenFeatures, isHidden } from "@openbot/contracts/hidden-features";
import { Effect } from "effect";

interface Loadable {
  load(): Effect.Effect<unknown, unknown>;
}

export interface LinkAccountStartup<Service extends Loadable> {
  /** The one HIDE-1 table of this run. */
  hiddenFeatures: HiddenFeatures;
  /** Builds the service over its store. Nothing is read yet. */
  create(): Service;
}

/**
 * Starts the Link account, or does not. While the Vault cards are hidden the service is not created, so its file is
 * not read or decrypted, no token is refreshed and no request goes to Link. The stored account stays as it is.
 */
export async function startLinkAccount<Service extends Loadable>(
  startup: LinkAccountStartup<Service>,
): Promise<Service | null> {
  if (isHidden("vault-cards", startup.hiddenFeatures)) return null;
  const service = startup.create();
  await Effect.runPromise(service.load());
  return service;
}
