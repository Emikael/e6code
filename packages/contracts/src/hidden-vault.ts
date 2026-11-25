import { HIDDEN_FEATURES, type HiddenFeatures, isHidden } from "./hidden-features";
import type { VaultSaveInput, VaultSecretRequest, VaultState } from "./ipc-vault";

/**
 * HIDE-1 for a Vault that lives on another host. That host may be an older build that still lists, saves and
 * reveals payment cards, so the client takes cards out of what it shows and stops card requests before they are
 * sent. Cards on the peer are never changed or deleted by this client.
 */
export interface VaultCardGuard {
  /** The state without cards. The ids of the cards are remembered so a later delete or reveal by id is known. */
  filter(state: VaultState): VaultState;
  refusesSave(input: VaultSaveInput): boolean;
  refusesRemove(id: string): boolean;
  refusesReveal(request: VaultSecretRequest): boolean;
}

export function vaultCardGuard(table: HiddenFeatures = HIDDEN_FEATURES): VaultCardGuard {
  const seen = new Set<string>();
  const cardsHidden = () => isHidden("vault-cards", table);
  return {
    filter(state) {
      if (!cardsHidden()) return state;
      for (const item of state.items) if (item.kind === "card") seen.add(item.id);
      return { ...state, items: state.items.filter((item) => item.kind !== "card") };
    },
    refusesSave: (input) => cardsHidden() && input.kind === "card",
    refusesRemove: (id) => cardsHidden() && seen.has(id),
    refusesReveal: (request) =>
      cardsHidden() && (request.field === "number" || request.field === "securityCode" || seen.has(request.id)),
  };
}

/**
 * "Reset" of a peer's Vault while cards are hidden: the peer's own reset would delete its cards too, so every visible
 * item is deleted by id instead. The cards stay on the peer.
 */
export async function resetWithoutCards(
  guard: VaultCardGuard,
  calls: { list(): Promise<VaultState>; remove(id: string): Promise<VaultState> },
): Promise<VaultState> {
  let state = guard.filter(await calls.list());
  for (const item of state.items) state = guard.filter(await calls.remove(item.id));
  return state;
}
