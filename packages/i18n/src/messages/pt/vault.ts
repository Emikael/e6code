import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "O E6 Code exclui todos os itens do cofre. Se o arquivo não puder ser lido, o E6 Code guarda primeiro uma cópia ao lado do original. Você não pode desfazer isso.",
  "vault.items.descriptionNoCards":
    "Todos os agentes deste servidor podem usar estes itens. O E6 Code digita senhas e códigos de segurança na página, por isso os agentes nunca os veem. Os agentes leem as chaves de API em um arquivo, não no chat.",
  "vault.items.scopedDescriptionNoCards":
    "Cada item é para os agentes que você escolher. O E6 Code digita senhas e códigos de segurança na página, por isso os agentes nunca os veem. Os agentes leem as chaves de API em um arquivo, não no chat. Todos os agentes são executados como o mesmo usuário do sistema, então um agente também pode ler um arquivo de chave de API destinado a outros agentes.",
  "vault.emptyNoCards": "Nada salvo ainda. Adicione um login, dados de contato ou uma chave de API.",
} as const satisfies PartialTranslation<typeof source>;
