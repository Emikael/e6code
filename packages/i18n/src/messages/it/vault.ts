import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "E6 Code elimina tutti gli elementi della cassaforte. Se il file non può essere letto, E6 Code ne conserva prima una copia accanto all'originale. Non puoi annullare questa azione.",
  "vault.items.descriptionNoCards":
    "Ogni agente di questo server può usare questi elementi. E6 Code digita le password e i codici di sicurezza nella pagina, quindi gli agenti non li vedono mai. Gli agenti leggono le chiavi API da un file, non dalla chat.",
  "vault.items.scopedDescriptionNoCards":
    "Ogni elemento è per gli agenti che scegli. E6 Code digita le password e i codici di sicurezza nella pagina, quindi gli agenti non li vedono mai. Gli agenti leggono le chiavi API da un file, non dalla chat. Tutti gli agenti vengono eseguiti come lo stesso utente di sistema, quindi un agente può leggere anche un file di chiave API destinato ad altri agenti.",
  "vault.emptyNoCards": "Non c’è ancora nulla di salvato. Aggiungi un login, dei dati di contatto o una chiave API.",
} as const satisfies PartialTranslation<typeof source>;
