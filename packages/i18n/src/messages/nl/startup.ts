import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "E6 Code 2 kan niet starten",
  "startup.failedBody":
    "{message}\n\nJe lokale gegevens zijn niet gereset of overschreven. Bekijk de handleiding voor probleemoplossing voor herstelstappen.",
  "startup.archiveChangedTitle": "E6 Code-bestanden zijn gewijzigd",
  "startup.archiveChangedBody":
    "Een ander programma heeft het E6 Code-bestand app.asar gewijzigd. E6 Code werkt nu, maar opent niet meer nadat je het afsluit.\n\nInstalleer E6 Code opnieuw om het te herstellen. Je lokale gegevens blijven bewaard.",
  "startup.archiveChangedDownload": "E6 Code downloaden",
  "startup.filesDamagedBody":
    "Sommige E6 Code-bestanden zijn beschadigd of ontbreken.\n\nInstalleer E6 Code opnieuw om het te herstellen. Je lokale gegevens blijven bewaard.",
  "startup.newerDataUpdatingTitle": "E6 Code wordt bijgewerkt",
  "startup.newerDataUpdatingBody":
    "Een nieuwere versie van E6 Code heeft je gegevens opgeslagen. E6 Code installeert de nieuwste versie en opent daarna opnieuw.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataTitle": "Installeer de nieuwste E6 Code",
  "startup.newerDataBody":
    "Een nieuwere versie van E6 Code heeft je gegevens opgeslagen, en deze versie ({version}) kan ze niet openen. Installeer de nieuwste versie om je gegevens te openen.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataDownload": "E6 Code downloaden",
  "startup.newerDataGuide": "Gids openen",
  "startup.newerDataQuit": "Stoppen",
  "startup.newerDataNotYetTitle": "Je gegevens komen van een nieuwere versie",
  "startup.newerDataNotYetBody":
    "Een nieuwere versie van E6 Code heeft je gegevens opgeslagen en deze versie ({version}) kan ze niet openen. Updates zijn nog niet beschikbaar in deze versie, dus er is hier niets te installeren.\n\nKies Stoppen om E6 Code te sluiten zonder iets te wijzigen en open daarna de nieuwere versie. Je lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataLoopTitle": "De nieuwste E6 Code opende niet",
  "startup.newerDataLoopBody":
    "Een nieuwere versie van E6 Code heeft je gegevens opgeslagen, en deze versie ({version}) kan ze niet openen. E6 Code {loopVersion} stopte meerdere keren achter elkaar voordat het opende, dus het wordt niet opnieuw geïnstalleerd.\n\nInstalleer een versie nieuwer dan {loopVersion} zodra er een beschikbaar is. Open de gids voor hulp.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataReleases": "Versies tonen",
  "startup.recoveryWindowTitle": "E6 Code 2-herstel",
  "startup.recoveryTitle": "E6 Code is niet geopend",
  "startup.recoveryBody": {
    one: "E6 Code {version} stopte voordat het openging, {count} keer achter elkaar. Je lokale gegevens zijn niet gewist of overschreven.",
    other:
      "E6 Code {version} stopte voordat het openging, {count} keer achter elkaar. Je lokale gegevens zijn niet gewist of overschreven.",
  },
  "startup.recoveryHint":
    "Probeer het opnieuw, of installeer de laatste versie die wel opende. Exporteer voor hulp de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryHintLatest":
    "E6 Code vond geen eerdere versie die je gegevens kan openen. Probeer het opnieuw, of installeer de nieuwste versie. Exporteer voor hulp de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryRetry": "Opnieuw",
  "startup.recoveryPreviousVersion": "Vorige versie downloaden",
  "startup.recoveryLatestVersion": "Nieuwste versie downloaden",
  "startup.recoveryExportDiagnostics": "Diagnose exporteren",
  "startup.recoveryOpenDataFolder": "Gegevensmap openen",
  "startup.recoveryQuit": "Stoppen",
  "startup.recoveryDiagnosticsSaved": "Het diagnosebestand is opgeslagen.",
  "startup.recoveryActionFailed": "E6 Code kon deze actie niet uitvoeren.",
} as const satisfies PartialTranslation<typeof source>;
