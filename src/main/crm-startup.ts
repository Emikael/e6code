import { type HiddenFeatures, isHidden } from "@openbot/contracts/hidden-features";
import type { Effect } from "effect";
import type { CrmHandle } from "../backend/crm/crm";
import { runCauseEffect } from "../backend/effect-boundary";

interface Loadable {
  load(): Effect.Effect<unknown, { readonly cause: unknown }>;
}

export interface CrmStartup<Stores extends { preference: Loadable; key: Loadable }> {
  /** The one HIDE-1 table of this run. */
  hiddenFeatures: HiddenFeatures;
  /** Opens the two files that the CRM keeps next to the database. Nothing is read yet. */
  open(): Stores;
  /** Builds the CRM over the database (it starts its Stripe sync fiber). */
  create(stores: Stores): Promise<CrmHandle>;
}

/**
 * Starts the CRM, or does not. While it is hidden nothing is opened, read, written or started: no preference file, no
 * Stripe key file, no sync fiber. The database rows and both files stay exactly as they are.
 */
export async function startCrm<Stores extends { preference: Loadable; key: Loadable }>(
  startup: CrmStartup<Stores>,
): Promise<CrmHandle | null> {
  if (isHidden("crm", startup.hiddenFeatures)) return null;
  const stores = startup.open();
  await runCauseEffect(stores.preference.load());
  await runCauseEffect(stores.key.load());
  return startup.create(stores);
}
