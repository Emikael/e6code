import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot supprime tous les éléments du coffre. Si le fichier est illisible, OpenBot en garde d'abord une copie à côté de l'original. Cette action est irréversible.",
} as const satisfies PartialTranslation<typeof source>;
