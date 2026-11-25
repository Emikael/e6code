import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot kasadaki tüm öğeleri siler. Dosya okunamıyorsa OpenBot önce orijinalin yanında bir kopyasını saklar. Bunu geri alamazsın.",
} as const satisfies PartialTranslation<typeof source>;
