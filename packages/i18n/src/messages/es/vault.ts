import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot elimina todos los elementos de la caja fuerte. Si no se puede leer el archivo, OpenBot guarda primero una copia junto al original. No puedes deshacerlo.",
} as const satisfies PartialTranslation<typeof source>;
