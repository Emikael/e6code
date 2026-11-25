import { HIDDEN_FEATURES, type HiddenFeatures, isHidden } from "./hidden-features";
import type { VaultState } from "./ipc-vault";

/**
 * HIDE-1 for a Vault that lives on another host. That host may be an older build that still lists, saves and
 * reveals payment cards, so while cards are hidden the client shows it read-only: lists come back without cards,
 * and every write (save, delete, reset, import) and every reveal is refused before any request is sent. Nothing on
 * the peer is changed, so a card cannot be altered or lost by an id the client does not know, by a linked contact
 * that is deleted, or by a reset.
 */
export interface VaultCardGuard {
  /** The state without cards. */
  filter(state: VaultState): VaultState;
  /** True while cards are hidden: the remote Vault takes no write and no reveal. */
  readOnly(): boolean;
}

export function vaultCardGuard(table: HiddenFeatures = HIDDEN_FEATURES): VaultCardGuard {
  const cardsHidden = () => isHidden("vault-cards", table);
  return {
    filter: (state) =>
      cardsHidden() ? { ...state, items: state.items.filter((item) => item.kind !== "card") } : state,
    readOnly: cardsHidden,
  };
}
