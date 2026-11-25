import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "E6 Code 2 konnte nicht starten",
  "startup.failedBody":
    "{message}\n\nDeine lokalen Daten wurden weder zurückgesetzt noch überschrieben. Schritte zur Wiederherstellung findest du in der Anleitung zur Fehlerbehebung.",
  "startup.archiveChangedTitle": "E6-Code-Dateien wurden geändert",
  "startup.archiveChangedBody":
    "Ein anderes Programm hat die E6-Code-Datei app.asar geändert. E6 Code läuft jetzt, startet aber nicht mehr, wenn du es beendest.\n\nInstalliere E6 Code erneut, um es zu reparieren. Deine lokalen Daten bleiben erhalten.",
  "startup.archiveChangedDownload": "E6 Code laden",
  "startup.filesDamagedBody":
    "Einige E6-Code-Dateien sind beschädigt oder fehlen.\n\nInstalliere E6 Code erneut, um es zu reparieren. Deine lokalen Daten bleiben erhalten.",
  "startup.newerDataUpdatingTitle": "E6 Code wird aktualisiert",
  "startup.newerDataUpdatingBody":
    "Eine neuere Version von E6 Code hat deine Daten gespeichert. E6 Code installiert die neueste Version und startet dann neu.\n\nDeine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  "startup.newerDataTitle": "Neueste E6-Code-Version installieren",
  "startup.newerDataBody":
    "Eine neuere Version von E6 Code hat deine Daten gespeichert, und diese Version ({version}) kann sie nicht öffnen. Installiere die neueste Version, um deine Daten zu öffnen.\n\nDeine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  "startup.newerDataDownload": "E6 Code laden",
  "startup.newerDataGuide": "Anleitung öffnen",
  "startup.newerDataQuit": "Beenden",
  "startup.newerDataNotYetTitle": "Ihre Daten stammen aus einer neueren Version",
  "startup.newerDataNotYetBody":
    "Eine neuere Version von E6 Code hat Ihre Daten gespeichert, und diese Version ({version}) kann sie nicht öffnen. Aktualisierungen sind in diesem Build noch nicht verfügbar, daher gibt es hier nichts zu installieren.\n\nWählen Sie „Beenden“, um E6 Code zu schließen, ohne etwas zu ändern, und öffnen Sie dann die neuere Version. Ihre lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  "startup.newerDataLoopTitle": "Das neueste E6 Code hat sich nicht geöffnet",
  "startup.newerDataLoopBody":
    "Eine neuere Version von E6 Code hat deine Daten gespeichert, und diese Version ({version}) kann sie nicht öffnen. E6 Code {loopVersion} wurde mehrmals hintereinander vor dem Öffnen beendet und wird daher nicht erneut installiert.\n\nInstalliere eine Version neuer als {loopVersion}, sobald eine verfügbar ist. Für Hilfe öffne die Anleitung.\n\nDeine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  "startup.newerDataReleases": "Versionen anzeigen",
  "startup.recoveryWindowTitle": "Wiederherstellung von E6 Code 2",
  "startup.recoveryTitle": "E6 Code wurde nicht geöffnet",
  "startup.recoveryBody": {
    one: "E6 Code {version} wurde {count} Mal in Folge vor dem Öffnen beendet. Deine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
    other:
      "E6 Code {version} wurde {count} Mal in Folge vor dem Öffnen beendet. Deine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  },
  "startup.recoveryHint":
    "Versuche es erneut oder installiere die letzte Version, die sich geöffnet hat. Für Hilfe exportiere die Diagnosedaten und sende die Datei mit deinem Bericht.",
  "startup.recoveryHintLatest":
    "E6 Code hat keine frühere Version gefunden, die deine Daten öffnen kann. Versuche es erneut oder installiere die neueste Version. Für Hilfe exportiere die Diagnosedaten und sende die Datei mit deinem Bericht.",
  "startup.recoveryRetry": "Wiederholen",
  "startup.recoveryPreviousVersion": "Vorherige Version laden",
  "startup.recoveryLatestVersion": "Neueste Version laden",
  "startup.recoveryExportDiagnostics": "Diagnose exportieren",
  "startup.recoveryOpenDataFolder": "Datenordner öffnen",
  "startup.recoveryQuit": "Beenden",
  "startup.recoveryDiagnosticsSaved": "Die Diagnosedatei ist gespeichert.",
  "startup.recoveryActionFailed": "E6 Code konnte diese Aktion nicht ausführen.",
} as const satisfies PartialTranslation<typeof source>;
