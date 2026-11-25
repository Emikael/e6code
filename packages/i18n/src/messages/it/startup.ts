import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "E6 Code 2 non è riuscito ad avviarsi",
  "startup.failedBody":
    "{message}\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti. Consulta la guida alla risoluzione dei problemi per i passaggi di ripristino.",
  "startup.archiveChangedTitle": "I file di E6 Code sono stati modificati",
  "startup.archiveChangedBody":
    "Un altro programma ha modificato il file app.asar di E6 Code. E6 Code ora funziona, ma non si aprirà più dopo la chiusura.\n\nPer ripararlo, installa di nuovo E6 Code. I tuoi dati locali restano.",
  "startup.archiveChangedDownload": "Scarica E6 Code",
  "startup.filesDamagedBody":
    "Alcuni file di E6 Code sono danneggiati o mancanti.\n\nPer ripararlo, installa di nuovo E6 Code. I tuoi dati locali restano.",
  "startup.newerDataUpdatingTitle": "Aggiornamento di E6 Code",
  "startup.newerDataUpdatingBody":
    "Una versione più recente di E6 Code ha salvato i tuoi dati. E6 Code installa l’ultima versione e poi si riapre.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataTitle": "Installa l’ultima versione di E6 Code",
  "startup.newerDataBody":
    "Una versione più recente di E6 Code ha salvato i tuoi dati e questa versione ({version}) non può aprirli. Installa l’ultima versione per aprire i tuoi dati.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataDownload": "Scarica E6 Code",
  "startup.newerDataGuide": "Apri guida",
  "startup.newerDataQuit": "Esci",
  "startup.newerDataNotYetTitle": "I tuoi dati provengono da una versione più recente",
  "startup.newerDataNotYetBody":
    "Una versione più recente di E6 Code ha salvato i tuoi dati e questa versione ({version}) non può aprirli. Gli aggiornamenti non sono ancora disponibili in questa versione, quindi da qui non c’è nulla da installare.\n\nScegli Esci per chiudere E6 Code senza modificare nulla, poi apri la versione più recente. I tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataLoopTitle": "L’ultima versione di E6 Code non si è aperta",
  "startup.newerDataLoopBody":
    "Una versione più recente di E6 Code ha salvato i tuoi dati e questa versione ({version}) non può aprirli. E6 Code {loopVersion} si è fermato prima di aprirsi più volte di seguito, quindi non viene installato di nuovo.\n\nInstalla una versione più recente di {loopVersion} quando sarà disponibile. Per ricevere aiuto, apri la guida.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataReleases": "Mostra versioni",
  "startup.recoveryWindowTitle": "Ripristino di E6 Code 2",
  "startup.recoveryTitle": "E6 Code non si è aperto",
  "startup.recoveryBody": {
    one: "E6 Code {version} si è chiuso prima di aprirsi, {count} volta di seguito. I tuoi dati locali non sono stati reimpostati né sovrascritti.",
    other:
      "E6 Code {version} si è chiuso prima di aprirsi, {count} volte di seguito. I tuoi dati locali non sono stati reimpostati né sovrascritti.",
  },
  "startup.recoveryHint":
    "Riprova, oppure installa l’ultima versione che si è aperta. Per ricevere aiuto, esporta la diagnostica e invia il file con la tua segnalazione.",
  "startup.recoveryHintLatest":
    "E6 Code non ha trovato una versione precedente che possa aprire i tuoi dati. Riprova, oppure installa l’ultima versione. Per ricevere aiuto, esporta la diagnostica e invia il file con la tua segnalazione.",
  "startup.recoveryRetry": "Riprova",
  "startup.recoveryPreviousVersion": "Scarica versione precedente",
  "startup.recoveryLatestVersion": "Scarica ultima versione",
  "startup.recoveryExportDiagnostics": "Esporta diagnostica",
  "startup.recoveryOpenDataFolder": "Apri cartella dati",
  "startup.recoveryQuit": "Esci",
  "startup.recoveryDiagnosticsSaved": "Il file di diagnostica è stato salvato.",
  "startup.recoveryActionFailed": "E6 Code non è riuscito a eseguire questa azione.",
} as const satisfies PartialTranslation<typeof source>;
