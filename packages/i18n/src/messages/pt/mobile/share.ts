import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/share";

export const messages = {
  "mobile.share.signInTitle": "Entre na sua conta para compartilhar",
  "mobile.share.signInDescription":
    "Leia o código QR no E6 Code do seu computador. Depois, você poderá escolher o agente que recebe o que você compartilhou.",
  "mobile.share.reading": "Lendo o que você compartilhou…",
  "mobile.share.readFailed": "O E6 Code não conseguiu ler o que você compartilhou. Compartilhe novamente.",
  "mobile.share.content": "Para compartilhar",
  "mobile.share.footer": "O chat abre com isto no campo de mensagem. Nada é enviado até você enviar.",
  "mobile.share.sendFooter": "O E6 Code envia isto ao agente e depois abre o chat.",
  "mobile.share.lastUsed": "Usado por último",
  "mobile.share.noAgents": "Nenhum agente",
  "mobile.share.chooseAgent": "Escolha um agente",
  "mobile.share.action": "Compartilhar com {name}",
  "mobile.share.extension.send": "Enviar",
  "mobile.share.extension.footer": "O E6 Code envia isto ao agente agora. O app não abre.",
  "mobile.share.extension.message": "Adicionar mensagem",
  "mobile.share.extension.sending": "Enviando para {name}…",
  "mobile.share.extension.sent": "Enviado para {name}",
  "mobile.share.extension.failed": "O E6 Code não conseguiu enviar isto. Abra o app para enviar de lá.",
  "mobile.share.extension.unconfirmed": "O servidor não confirmou a mensagem. Veja o chat antes de enviar de novo.",
  "mobile.share.extension.openApp": "Abrir o E6 Code",
} as const satisfies PartialTranslation<typeof source>;
