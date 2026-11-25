import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.redirectByName": "このアドレスには名前でアクセスできません。",
  "error.mcp.redirectNotSignIn": "このアドレスはサインインの一部ではありません。",
  "error.mcp.redirectRefused": "サインインが拒否されました。E6 Code に戻って、もう一度お試しください。",
  "error.mcp.redirectNoSignIn":
    "このサインインは有効ではなくなりました。E6 Code に戻って、もう一度サインインを開始してください。",
  "error.mcp.redirectSignedIn": "E6 Code にサインインしました。このウィンドウは閉じてもかまいません。",
  "error.mcp.redirectNotSaved": "サインインは完了しませんでした。E6 Code に戻って理由を確認してください。",
  "error.mcp.signInFileUnreadable": "MCP のサインインファイルを読み取れません。",
  "error.mcp.signInFileTooLarge": "MCP のサインインファイルが大きすぎます。",
  "error.mcp.unsupported": "このサーバーは MCP サーバーに対応していません。",
  "error.mcp.signInOnHost": "MCP サーバーへのサインインは、ホストコンピューターの E6 Code でのみ行えます。",
  "error.mcp.signInPageOnServer":
    "このサインインページはサーバー上でのみ開きます。サーバーのオーナーまたは管理者にサインインを依頼してください。",
  "error.mcp.signInPageOnServerSwitch":
    "このサインインページはサーバー上でのみ開きます。このサーバーに切り替えてから、もう一度「サインイン」を選んでください。",
  "error.mcp.signInAppUnsupported":
    "このサーバーはサインインアプリに対応していません。ホストの E6 Code をアップデートしてください。",
  "error.mcp.redirectRelayed": "E6 Code がサインインをサーバーに送信しました。このウィンドウは閉じてかまいません。",
  "error.mcp.relayEnded": "このサインインは終了しました。もう一度開始してください。",
  "error.mcp.signInLinkNotReady": "サインインページはまだ開いていません。少し待ってからもう一度お試しください。",
  "error.mcp.relayNoState":
    "サーバーのサインインページは戻り先アドレスを保護していないため、E6 Code はこのコンピューターでは開きません。",
  "error.mcp.relayAddressInvalid":
    "これはこのサインインの最後のアドレスではありません。ブラウザーからアドレス全体をコピーしてください。",
} as const satisfies PartialTranslation<typeof source>;
