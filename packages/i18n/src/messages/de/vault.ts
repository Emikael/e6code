import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot löscht alle Einträge im Tresor. Wenn die Datei nicht gelesen werden kann, behält OpenBot zuerst eine Kopie neben dem Original. Das lässt sich nicht rückgängig machen.",
} as const satisfies PartialTranslation<typeof source>;
