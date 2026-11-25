import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot elimina tutti gli elementi della cassaforte. Se il file non può essere letto, OpenBot ne conserva prima una copia accanto all'originale. Non puoi annullare questa azione.",
} as const satisfies PartialTranslation<typeof source>;
