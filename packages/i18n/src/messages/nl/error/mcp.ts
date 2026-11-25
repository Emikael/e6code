import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.redirectByName": "Dit adres is niet bereikbaar via een naam.",
  "error.mcp.redirectNotSignIn": "Dit adres hoort niet bij een inlog.",
  "error.mcp.redirectRefused": "Het inloggen is geweigerd. Ga terug naar E6 Code en probeer het opnieuw.",
  "error.mcp.redirectNoSignIn": "Deze inlog is niet meer actief. Ga terug naar E6 Code en start de inlog opnieuw.",
  "error.mcp.redirectSignedIn": "E6 Code is ingelogd. Je kunt dit venster sluiten.",
  "error.mcp.redirectNotSaved": "Het inloggen is niet voltooid. Ga terug naar E6 Code om te zien waarom.",
  "error.mcp.signInFileUnreadable": "Het MCP-inlogbestand is onleesbaar.",
  "error.mcp.signInFileTooLarge": "Het MCP-inlogbestand is te groot.",
  "error.mcp.unsupported": "Deze server ondersteunt geen MCP-servers.",
  "error.mcp.signInOnHost": "Inloggen bij een MCP-server werkt alleen in E6 Code op de hostcomputer.",
  "error.mcp.signInPageOnServer":
    "Deze inlogpagina opent alleen op de server. Vraag een eigenaar of beheerder van de server om in te loggen.",
  "error.mcp.signInPageOnServerSwitch":
    "Deze inlogpagina opent alleen op de server. Wissel naar deze server en kies daarna opnieuw Inloggen.",
  "error.mcp.signInAppUnsupported": "Deze server ondersteunt geen inlogapps. Werk E6 Code bij op de host.",
  "error.mcp.redirectRelayed": "E6 Code heeft de inlog naar de server gestuurd. Je kunt dit venster sluiten.",
  "error.mcp.relayEnded": "Deze inlog is afgelopen. Start opnieuw.",
  "error.mcp.signInLinkNotReady": "De aanmeldpagina is nog niet open. Probeer het zo opnieuw.",
  "error.mcp.relayNoState":
    "De inlogpagina van de server beschermt het terugkeeradres niet, dus E6 Code opent hem niet op deze computer.",
  "error.mcp.relayAddressInvalid":
    "Dit is niet het adres aan het einde van deze inlog. Kopieer het volledige adres uit de browser.",
} as const satisfies PartialTranslation<typeof source>;
