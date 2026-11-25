import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/messaging";

export const messages = {
  "messaging.help.invalid_token":
    "Slack ya no acepta E6 Code en este espacio de trabajo. Puede que se haya desinstalado. Conecta el espacio de trabajo de nuevo.",
  "messaging.help.secret_storage_unavailable":
    "E6 Code no puede leer los tokens guardados en este equipo. Desconecta el espacio de trabajo y vuelve a conectarlo.",
  "messaging.help.relay_unavailable":
    "E6 Code no puede recibir eventos de Slack en este equipo. Inicia sesión, asigna un nombre a este equipo en los ajustes del servidor y mantén E6 Code abierto.",
  "messaging.help.not_linked":
    "Este espacio de trabajo no está vinculado a este servidor. Selecciona Reconectar para vincularlo.",
  "messaging.discordHelp.invalid_token":
    "Discord ya no acepta E6 Code en este servidor de Discord. Puede que se haya eliminado. Conecta el servidor de Discord de nuevo.",
  "messaging.discordHelp.secret_storage_unavailable":
    "E6 Code no puede leer los tokens guardados en este equipo. Desconecta el servidor de Discord y vuelve a conectarlo.",
  "messaging.discordHelp.relay_unavailable":
    "E6 Code no puede recibir eventos de Discord en este equipo. Inicia sesión, asigna un nombre a este equipo en los ajustes del servidor y mantén E6 Code abierto.",
  "messaging.discordHelp.not_linked":
    "Este servidor de Discord no está vinculado a este servidor de E6 Code. Selecciona Reconectar para vincularlo.",
} as const satisfies PartialTranslation<typeof source>;
