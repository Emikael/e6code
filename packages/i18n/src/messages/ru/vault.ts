import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot удалит все элементы хранилища. Если файл нельзя прочитать, OpenBot сначала сохранит его копию рядом с оригиналом. Это действие нельзя отменить.",
} as const satisfies PartialTranslation<typeof source>;
