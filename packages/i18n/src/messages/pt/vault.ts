import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "O OpenBot exclui todos os itens do cofre. Se o arquivo não puder ser lido, o OpenBot guarda primeiro uma cópia ao lado do original. Você não pode desfazer isso.",
} as const satisfies PartialTranslation<typeof source>;
