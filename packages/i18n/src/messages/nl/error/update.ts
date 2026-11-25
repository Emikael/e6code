import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/update";

export const messages = {
  "error.update.unsupported": "Updates zijn beschikbaar in geïnstalleerde desktopbuilds.",
  "error.update.notYet": "Updates zijn nog niet beschikbaar in deze versie van E6 Code.",
  "error.update.notReady": "Er is geen update klaar om te installeren.",
  "error.update.restartFailed": "E6 Code kon niet herstarten om de update te installeren.",
  "error.update.downloadStalled": "De download van de update reageert niet meer. Probeer het opnieuw.",
  "error.update.installFailed":
    "Kan de update niet installeren. Stop E6 Code, open het opnieuw en probeer het nog eens.",
  "error.update.notInstalled":
    "Bij de laatste herstart is de update niet geïnstalleerd. Start opnieuw om het nog eens te proberen.",
  "error.update.downloadFailed": "Kan de update niet downloaden. Probeer het opnieuw.",
  "error.update.signatureNotConfirmed":
    "E6 Code kon de update niet verifiëren. Probeer het opnieuw. Als de fout blijft, download dan de nieuwste versie en installeer die opnieuw.",
  "error.update.checkFailed": "Kan niet controleren op updates. Probeer het opnieuw.",
  "error.update.checkStalled": "De controle op updates reageert niet meer. Probeer het opnieuw.",
  "error.update.checkOffline":
    "Kan de updateservice niet bereiken. Controleer je internetverbinding en probeer het opnieuw.",
  "error.update.checkUnavailable":
    "De updateservice reageerde niet. E6 Code probeert het over een paar minuten zelf opnieuw.",
  "error.update.checkNoRelease":
    "Er is geen gepubliceerde update gevonden voor dit platform. E6 Code probeert het over een paar minuten zelf opnieuw.",
  "error.update.managedByNix": "Nix installeert updates voor deze kopie van E6 Code. Werk hem bij met Nix.",
  "error.update.managedByHost":
    "Updates op deze Mac worden door de host geïnstalleerd. De update blijft klaarstaan tot het onderhoud van de host draait.",
  "error.update.siblingSession":
    "Er draait nog een andere E6 Code-sessie vanuit deze app. Stop E6 Code eerst in alle andere macOS-gebruikersaccounts en installeer de update dan opnieuw.",
  "error.update.siblingSessionSameAccount":
    "Er draait nog een ander E6 Code-proces in dit gebruikersaccount. Stop het en installeer de update dan opnieuw.",
  "error.update.siblingCheckFailed":
    "Kan andere E6 Code-sessies niet controleren. Probeer het opnieuw voordat je installeert.",
  "error.update.readOnlyLocation":
    "E6 Code kan vanaf deze locatie geen updates installeren. Sluit E6 Code 2 af. Sleep E6 Code 2 in de Finder naar de map Apps (staat het er al, sleep het er dan uit en weer in). Open E6 Code 2 daarna en installeer de update opnieuw.",
  "error.update.appImageMissing":
    "E6 Code kan de update niet installeren, omdat het AppImage-bestand is verplaatst, hernoemd of vervangen. Sluit E6 Code af en open het AppImage-bestand opnieuw.",
  "error.update.appImageReadOnly":
    "E6 Code kan geen updates installeren in de map van het AppImage-bestand. Sluit E6 Code af, verplaats het AppImage-bestand naar een map in je thuismap, open het en installeer de update opnieuw.",
  "error.update.remoteDisabled": "Updates door serverbeheerders staan uit op deze computer.",
  "error.update.restartStarted": "E6 Code herstart al om de update te installeren.",
  "error.update.alreadyRestarting": "E6 Code herstart al.",
} as const satisfies PartialTranslation<typeof source>;
