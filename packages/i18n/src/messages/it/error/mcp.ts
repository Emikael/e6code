import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.redirectByName": "Questo indirizzo non è raggiungibile per nome.",
  "error.mcp.redirectNotSignIn": "Questo indirizzo non fa parte di un accesso.",
  "error.mcp.redirectRefused": "L'accesso è stato rifiutato. Torna a E6 Code e riprova.",
  "error.mcp.redirectNoSignIn": "Questo accesso non è più attivo. Torna su E6 Code e avvia di nuovo l'accesso.",
  "error.mcp.redirectSignedIn": "E6 Code ha effettuato l'accesso. Puoi chiudere questa finestra.",
  "error.mcp.redirectNotSaved": "L'accesso non è stato completato. Torna su E6 Code per vedere il motivo.",
  "error.mcp.signInFileUnreadable": "Il file di accesso MCP non è leggibile.",
  "error.mcp.signInFileTooLarge": "Il file di accesso MCP è troppo grande.",
  "error.mcp.unsupported": "I server MCP non sono supportati da questo server.",
  "error.mcp.signInOnHost": "L'accesso a un server MCP funziona solo in E6 Code sul computer host.",
  "error.mcp.signInPageOnServer":
    "Questa pagina di accesso si apre solo sul server. Chiedi a un proprietario o a un amministratore del server di accedere.",
  "error.mcp.signInPageOnServerSwitch":
    "Questa pagina di accesso si apre solo sul server. Passa a questo server, poi scegli di nuovo Accedi.",
  "error.mcp.signInAppUnsupported": "Questo server non supporta le app di accesso. Aggiorna E6 Code sull'host.",
  "error.mcp.redirectRelayed": "E6 Code ha inviato l'accesso al server. Puoi chiudere questa finestra.",
  "error.mcp.relayEnded": "Questo accesso è terminato. Avvialo di nuovo.",
  "error.mcp.signInLinkNotReady": "La pagina di accesso non è ancora aperta. Riprova tra un momento.",
  "error.mcp.relayNoState":
    "La pagina di accesso del server non protegge il proprio indirizzo di ritorno, quindi E6 Code non la apre su questo computer.",
  "error.mcp.relayAddressInvalid":
    "Questo non è l'indirizzo alla fine di questo accesso. Copia l'indirizzo completo dal browser.",
} as const satisfies PartialTranslation<typeof source>;
