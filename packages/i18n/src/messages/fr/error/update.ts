import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/update";

export const messages = {
  "error.update.unsupported":
    "Les mises à jour sont disponibles dans les versions installées de l’application de bureau.",
  "error.update.notYet": "Les mises à jour ne sont pas encore disponibles dans cette version de E6 Code.",
  "error.update.notReady": "Une mise à jour n’est pas prête à être installée.",
  "error.update.restartFailed": "E6 Code n’a pas pu redémarrer pour installer la mise à jour.",
  "error.update.downloadStalled": "Le téléchargement de la mise à jour ne répond plus. Réessayez.",
  "error.update.installFailed": "Impossible d’installer la mise à jour. Quittez puis rouvrez E6 Code, et réessayez.",
  "error.update.notInstalled": "Le dernier redémarrage n’a pas installé la mise à jour. Redémarrez pour réessayer.",
  "error.update.downloadFailed": "Impossible de télécharger la mise à jour. Réessayez.",
  "error.update.signatureNotConfirmed":
    "E6 Code n’a pas pu vérifier la mise à jour. Réessayez. Si l’erreur persiste, téléchargez la dernière version et installez-la de nouveau.",
  "error.update.checkFailed": "Impossible de rechercher des mises à jour. Réessayez.",
  "error.update.checkStalled": "La recherche de mise à jour ne répond plus. Réessayez.",
  "error.update.checkOffline":
    "Impossible de joindre le service de mise à jour. Vérifiez votre connexion Internet, puis réessayez.",
  "error.update.checkUnavailable":
    "Le service de mise à jour n’a pas répondu. E6 Code réessaiera de lui-même dans quelques minutes.",
  "error.update.checkNoRelease":
    "Aucune mise à jour publiée n’a été trouvée pour cette plateforme. E6 Code réessaiera de lui-même dans quelques minutes.",
  "error.update.managedByNix": "Nix installe les mises à jour de cette copie d’E6 Code. Mettez-la à jour avec Nix.",
  "error.update.managedByHost":
    "Sur ce Mac, l’hôte installe les mises à jour. La mise à jour reste prête jusqu’à la maintenance de l’hôte.",
  "error.update.siblingSession":
    "Une autre session E6 Code utilise encore cette application. Quittez d’abord E6 Code dans tous les autres comptes utilisateur macOS, puis installez de nouveau la mise à jour.",
  "error.update.siblingSessionSameAccount":
    "Un autre processus E6 Code est toujours en cours d’exécution dans ce compte utilisateur. Quittez-le, puis installez à nouveau la mise à jour.",
  "error.update.siblingCheckFailed":
    "Impossible de vérifier les autres sessions E6 Code. Réessayez avant l’installation.",
  "error.update.readOnlyLocation":
    "E6 Code ne peut pas installer de mises à jour depuis cet emplacement. Quittez E6 Code 2. Dans le Finder, faites glisser E6 Code 2 dans le dossier Applications (s’il y est déjà, sortez-le puis remettez-le). Ouvrez ensuite E6 Code 2 et installez de nouveau la mise à jour.",
  "error.update.appImageMissing":
    "E6 Code ne peut pas installer la mise à jour, car son fichier AppImage a été déplacé, renommé ou remplacé. Quittez E6 Code, puis rouvrez le fichier AppImage.",
  "error.update.appImageReadOnly":
    "E6 Code ne peut pas installer de mises à jour dans le dossier de son fichier AppImage. Quittez E6 Code, déplacez le fichier AppImage dans un dossier de votre dossier personnel, puis ouvrez-le et installez à nouveau la mise à jour.",
  "error.update.remoteDisabled": "Les mises à jour des administrateurs du serveur sont désactivées sur cet ordinateur.",
  "error.update.restartStarted": "E6 Code redémarre déjà pour installer la mise à jour.",
  "error.update.alreadyRestarting": "E6 Code redémarre déjà.",
} as const satisfies PartialTranslation<typeof source>;
