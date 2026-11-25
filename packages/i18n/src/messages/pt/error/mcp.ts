import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.redirectByName": "Este endereço não pode ser acessado pelo nome.",
  "error.mcp.redirectNotSignIn": "Este endereço não faz parte de um login.",
  "error.mcp.redirectRefused": "O login foi recusado. Volte ao E6 Code e tente novamente.",
  "error.mcp.redirectNoSignIn": "Este login não está mais ativo. Volte ao E6 Code e inicie o login novamente.",
  "error.mcp.redirectSignedIn": "O E6 Code está conectado. Você pode fechar esta janela.",
  "error.mcp.redirectNotSaved": "O login não foi concluído. Volte ao E6 Code para ver o motivo.",
  "error.mcp.signInFileUnreadable": "O arquivo de login MCP não pode ser lido.",
  "error.mcp.signInFileTooLarge": "O arquivo de login MCP é muito grande.",
  "error.mcp.unsupported": "Este servidor não oferece suporte a servidores MCP.",
  "error.mcp.signInOnHost": "O login em um servidor MCP só funciona no E6 Code do computador anfitrião.",
  "error.mcp.signInPageOnServer":
    "Esta página de login abre apenas no servidor. Peça a um proprietário ou administrador do servidor para fazer login.",
  "error.mcp.signInPageOnServerSwitch":
    "Esta página de login abre apenas no servidor. Mude para este servidor e depois escolha Entrar de novo.",
  "error.mcp.signInAppUnsupported":
    "Este servidor não é compatível com apps de login. Atualize o E6 Code no computador anfitrião.",
  "error.mcp.redirectRelayed": "O E6 Code enviou o login para o servidor. Você pode fechar esta janela.",
  "error.mcp.relayEnded": "Este login terminou. Inicie-o novamente.",
  "error.mcp.signInLinkNotReady": "A página de login ainda não está aberta. Tente novamente em instantes.",
  "error.mcp.relayNoState":
    "A página de login do servidor não protege o endereço de retorno, então o E6 Code não a abre neste computador.",
  "error.mcp.relayAddressInvalid": "Este não é o endereço do fim deste login. Copie o endereço completo do navegador.",
} as const satisfies PartialTranslation<typeof source>;
