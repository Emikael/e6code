import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot supprime tous les éléments du coffre. Si le fichier est illisible, OpenBot en garde d'abord une copie à côté de l'original. Cette action est irréversible.",
  "vault.items.descriptionNoCards":
    "Tous les agents de ce serveur peuvent utiliser ces éléments. OpenBot saisit les mots de passe et les codes de sécurité dans la page, donc les agents ne les voient jamais. Les agents lisent les clés d’API dans un fichier, pas dans le chat.",
  "vault.items.scopedDescriptionNoCards":
    "Chaque élément est destiné aux agents que vous choisissez. OpenBot saisit les mots de passe et les codes de sécurité dans la page, donc les agents ne les voient jamais. Les agents lisent les clés d’API dans un fichier, pas dans le chat. Tous les agents s’exécutent sous le même utilisateur système : un agent peut donc aussi lire un fichier de clé d’API destiné à d’autres agents.",
  "vault.emptyNoCards": "Rien n’est encore enregistré. Ajoutez un identifiant, des coordonnées ou une clé d’API.",
} as const satisfies PartialTranslation<typeof source>;
