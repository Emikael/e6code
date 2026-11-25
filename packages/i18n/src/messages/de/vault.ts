import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "E6 Code löscht alle Einträge im Tresor. Wenn die Datei nicht gelesen werden kann, behält E6 Code zuerst eine Kopie neben dem Original. Das lässt sich nicht rückgängig machen.",
  "vault.items.descriptionNoCards":
    "Jeder Agent auf diesem Server kann diese Einträge verwenden. E6 Code tippt Passwörter und Sicherheitscodes selbst in die Seite, sodass Agenten sie nie sehen. Agenten lesen API-Schlüssel aus einer Datei, nicht aus dem Chat.",
  "vault.items.scopedDescriptionNoCards":
    "Jeder Eintrag ist für die Agenten, die du auswählst. E6 Code tippt Passwörter und Sicherheitscodes selbst in die Seite, sodass Agenten sie nie sehen. Agenten lesen API-Schlüssel aus einer Datei, nicht aus dem Chat. Alle Agenten laufen als derselbe Systembenutzer, daher kann ein Agent auch eine API-Schlüssel-Datei lesen, die für andere Agenten bestimmt ist.",
  "vault.emptyNoCards": "Noch nichts gespeichert. Füge einen Login, Kontaktdaten oder einen API-Schlüssel hinzu.",
} as const satisfies PartialTranslation<typeof source>;
