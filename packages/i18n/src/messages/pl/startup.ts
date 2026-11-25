import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "Nie udało się uruchomić E6 Code 2",
  "startup.failedBody":
    "{message}\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane. Kroki przywracania znajdziesz w przewodniku rozwiązywania problemów.",
  "startup.archiveChangedTitle": "Pliki E6 Code zostały zmienione",
  "startup.archiveChangedBody":
    "Inny program zmienił plik app.asar E6 Code. E6 Code działa teraz, ale nie uruchomi się po zamknięciu.\n\nAby naprawić E6 Code, zainstaluj go ponownie. Twoje lokalne dane zostaną zachowane.",
  "startup.archiveChangedDownload": "Pobierz E6 Code",
  "startup.filesDamagedBody":
    "Niektóre pliki E6 Code są uszkodzone lub ich brakuje.\n\nAby naprawić E6 Code, zainstaluj go ponownie. Twoje lokalne dane zostaną zachowane.",
  "startup.newerDataUpdatingTitle": "Aktualizowanie E6 Code",
  "startup.newerDataUpdatingBody":
    "Nowsza wersja E6 Code zapisała Twoje dane. E6 Code instaluje najnowszą wersję, a potem uruchomi się ponownie.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataTitle": "Zainstaluj najnowszy E6 Code",
  "startup.newerDataBody":
    "Nowsza wersja E6 Code zapisała Twoje dane, a ta wersja ({version}) nie może ich otworzyć. Zainstaluj najnowszą wersję, aby otworzyć swoje dane.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataDownload": "Pobierz E6 Code",
  "startup.newerDataGuide": "Otwórz przewodnik",
  "startup.newerDataQuit": "Zakończ",
  "startup.newerDataNotYetTitle": "Twoje dane pochodzą z nowszej wersji",
  "startup.newerDataNotYetBody":
    "Nowsza wersja E6 Code zapisała Twoje dane, a ta wersja ({version}) nie może ich otworzyć. Aktualizacje nie są jeszcze dostępne w tej wersji, więc nie ma tu nic do zainstalowania.\n\nWybierz Zakończ, aby zamknąć E6 Code bez zmieniania czegokolwiek, a potem otwórz nowszą wersję. Twoje dane lokalne nie zostały zresetowane ani nadpisane.",
  "startup.newerDataLoopTitle": "Najnowszy E6 Code się nie otworzył",
  "startup.newerDataLoopBody":
    "Nowsza wersja E6 Code zapisała Twoje dane, a ta wersja ({version}) nie może ich otworzyć. E6 Code {loopVersion} kilka razy z rzędu zatrzymał się przed otwarciem, więc nie zostanie zainstalowany ponownie.\n\nZainstaluj wersję nowszą niż {loopVersion}, gdy będzie dostępna. Aby uzyskać pomoc, otwórz przewodnik.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataReleases": "Pokaż wydania",
  "startup.recoveryWindowTitle": "Odzyskiwanie E6 Code 2",
  "startup.recoveryTitle": "E6 Code się nie otworzył",
  "startup.recoveryBody": {
    one: "E6 Code {version} zatrzymał się przed otwarciem {count} raz z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    few: "E6 Code {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    many: "E6 Code {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    other:
      "E6 Code {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
  },
  "startup.recoveryHint":
    "Spróbuj ponownie albo zainstaluj ostatnią wersję, która się otwierała. Aby uzyskać pomoc, wyeksportuj diagnostykę i wyślij plik ze zgłoszeniem.",
  "startup.recoveryHintLatest":
    "E6 Code nie znalazł wcześniejszej wersji, która może otworzyć Twoje dane. Spróbuj ponownie albo zainstaluj najnowszą wersję. Aby uzyskać pomoc, wyeksportuj diagnostykę i wyślij plik ze zgłoszeniem.",
  "startup.recoveryRetry": "Spróbuj ponownie",
  "startup.recoveryPreviousVersion": "Pobierz poprzednią wersję",
  "startup.recoveryLatestVersion": "Pobierz najnowszą wersję",
  "startup.recoveryExportDiagnostics": "Eksportuj diagnostykę",
  "startup.recoveryOpenDataFolder": "Otwórz folder danych",
  "startup.recoveryQuit": "Zakończ",
  "startup.recoveryDiagnosticsSaved": "Plik diagnostyki został zapisany.",
  "startup.recoveryActionFailed": "E6 Code nie mógł wykonać tej czynności.",
} as const satisfies PartialTranslation<typeof source>;
