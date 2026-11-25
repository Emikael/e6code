import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/connector";

export const messages = {
  "error.connector.githubUnavailable": "Ta kompilacja E6 Code nie zawiera GitHub App.",
  "error.connector.githubDenied": "Logowanie do GitHub zostało odrzucone.",
  "error.connector.githubCodeExpired": "Kod GitHub wygasł. Połącz GitHub ponownie.",
  "error.connector.githubDeviceFlowDisabled": "GitHub App nie zezwala na logowanie kodem urządzenia.",
  "error.connector.githubClientUnknown": "GitHub nie zna Client ID tej GitHub App.",
  "error.connector.githubUnexpected": "GitHub wysłał nieoczekiwaną odpowiedź: {detail}",
  "error.connector.githubUnreachable": "E6 Code nie może połączyć się z GitHub: {detail}",
  "error.connector.githubOffline":
    "E6 Code nie może połączyć się z GitHub. Sprawdź połączenie z internetem i ustawienia DNS komputera lub serwera, na którym działa E6 Code, a potem spróbuj ponownie.",
  "error.connector.githubExpired": "Połączenie z GitHub wygasło. Połącz GitHub ponownie.",
  "error.connector.githubFileUnreadable": "Nie można odczytać pliku połączenia z GitHub.",
  "error.connector.githubFileTooLarge": "Plik połączenia z GitHub jest za duży.",
  "error.connector.onePasswordCliMissing":
    "E6 Code nie może znaleźć 1Password CLI. Zainstaluj je i włącz jego integrację w aplikacji 1Password albo użyj tokenu konta usługi.",
  "error.connector.onePasswordCliInstallFailed":
    "E6 Code nie mógł zainstalować 1Password CLI. Sprawdź połączenie z internetem i spróbuj ponownie.",
  "error.connector.onePasswordCliSignedOut":
    "1Password CLI nie jest zalogowane. Włącz jego integrację w aplikacji 1Password, a potem połącz ponownie.",
  "error.connector.onePasswordAppUnreachable":
    "E6 Code nie może połączyć się z aplikacją 1Password. Otwórz 1Password i odblokuj je. W Settings > Developer sprawdź, czy opcja „Integrate with 1Password CLI” jest włączona. Potem spróbuj ponownie.",
  "error.connector.onePasswordCliFailed": "Błąd 1Password CLI: {detail}",
  "error.connector.onePasswordCliForbidden":
    "Twoje konto 1Password nie pozwala Ci utworzyć udostępnionego sejfu ani konta usługi. Poproś właściciela lub administratora konta o to uprawnienie albo o token konta usługi, a potem kliknij „Użyj tokenu”.",
  "error.connector.onePasswordUnexpected": "1Password wysłał nieoczekiwaną odpowiedź: {detail}",
  "error.connector.onePasswordTokenRejected": "1Password nie zaakceptował tokenu konta usługi.",
  "error.connector.onePasswordUnreachable":
    "E6 Code nie mógł połączyć się z 1Password. Sprawdź połączenie z internetem i spróbuj ponownie.",
  "error.connector.onePasswordRateLimited":
    "1Password otrzymał zbyt wiele żądań. Poczekaj kilka minut i spróbuj ponownie.",
  "error.connector.onePasswordNoVault":
    "Konto usługi nie może odczytać żadnego sejfu. Daj mu dostęp do sejfu i spróbuj ponownie.",
  "error.connector.onePasswordReadFailed":
    "E6 Code nie może odczytać Twoich danych logowania w 1Password. Odłącz 1Password, a potem połącz go ponownie.",
  "error.connector.onePasswordFileUnreadable": "Nie można odczytać pliku połączenia z 1Password.",
  "error.connector.onePasswordFileTooLarge": "Plik połączenia z 1Password jest za duży.",
  "error.connector.bitwardenFailed":
    "Nie udało się odczytać Bitwardena. Zainstaluj bw CLI, zaloguj się, odblokuj go i utwórz jeden folder o nazwie „Shared with E6 Code”. Połącz się z nowym kluczem sesji.",
  "error.connector.bitwardenCliMissing":
    "E6 Code nie może znaleźć Bitwarden CLI. Zainstaluj bw, sprawdź, czy działa w nowym terminalu, a potem połącz ponownie.",
  "error.connector.bitwardenFolderMissing":
    "W Bitwardenie musi być dokładnie jeden folder o nazwie „Shared with E6 Code”. Utwórz go lub usuń zbędny, a potem połącz się ponownie.",
  "error.connector.bitwardenHostInput":
    "Wpisz adres serwera HTTPS, client_id i client_secret klucza API oraz hasło główne.",
  "error.connector.bitwardenHostFailed":
    "Nie udało się otworzyć Bitwardena na tym serwerze. Sprawdź adres serwera, klucz API i hasło główne oraz upewnij się, że tylko jeden folder nazywa się „Shared with E6 Code”. Potem połącz się ponownie.",
  "error.connector.bitwardenHostSignInFailed":
    "Nie udało się zalogować do Bitwarden na tym serwerze. Sprawdź adres serwera i klucz API, a następnie połącz ponownie.",
  "error.connector.bitwardenHostUnlockFailed":
    "Nie udało się odblokować Bitwarden na tym serwerze. Sprawdź hasło główne, a następnie połącz ponownie.",
  "error.connector.bitwardenCliInstallFailed":
    "Nie udało się zainstalować Bitwarden CLI na tym serwerze. Sprawdź jego połączenie sieciowe, a następnie połącz ponownie.",
  "error.connector.bitwardenFileUnreadable": "Nie można odczytać pliku połączenia Bitwarden.",
  "error.connector.passwordManagerUnknown": "E6 Code nie zna tego menedżera haseł.",
  "error.connector.passwordManagerMethod": "Tego menedżera haseł nie można połączyć w ten sposób.",
  "error.connector.passwordManagerNoSignIn": "Żadna strona logowania nie jest otwarta. Połącz ponownie.",
  "error.connector.protonPassFailed": "Nie udało się połączyć Proton Pass. Połącz ponownie.",
  "error.connector.protonPassCliInstallFailed":
    "Nie udało się zainstalować Proton Pass CLI. Sprawdź połączenie sieciowe, a potem połącz ponownie.",
  "error.connector.protonPassPlan":
    "Twój plan Proton nie pozwala na Proton Pass CLI. Zmień plan, a potem połącz ponownie.",
  "error.connector.protonPassPlanMissing":
    "Twój plan Proton nie obejmuje Proton Pass CLI. Potrzebny jest plan Proton, który obejmuje Pass Plus. Zmień plan, a potem połącz ponownie.",
  "error.connector.protonPassExpired": "Dostęp do Proton Pass wygasł. Połącz ponownie.",
  "error.connector.protonPassKeyInvalid": "Wpisz klucz dostępu Proton Pass, który zaczyna się od pst_.",
  "error.connector.protonPassExtraPassword": "Dodatkowe hasło jest nieprawidłowe. Wpisz je ponownie.",
  "error.connector.protonPassExtraPasswordNotAsked": "Proton Pass nie poprosił o dodatkowe hasło.",
  "error.connector.protonPassFileUnreadable": "Nie można odczytać pliku połączenia Proton Pass.",
  "error.connector.protonPassSignInTimeout": "Logowanie do Proton trwało zbyt długo. Połącz ponownie.",
  "error.connector.protonPassSetupFailed":
    "Nie udało się utworzyć sejfu „Shared with E6 Code” ani jego klucza dostępu w Proton Pass. Połącz się ponownie.",
} as const satisfies PartialTranslation<typeof source>;
