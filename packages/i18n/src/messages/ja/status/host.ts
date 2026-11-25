import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/host";

export const messages = {
  "status.host.registered": "この E6 Code を WebRTC アクセス用に登録しました。",
  "status.host.keyRotated": "サーバーキーを変更しました。ペアリング済みのデバイスはそのままです。",
  "status.host.identityUpdated": "サーバーの ID を更新しました。",
  "status.host.starting": "WebRTC ホストを起動しています…",
  "status.host.ready": "この E6 Code は WebRTC 接続の準備ができています。",
  "status.host.signalLost": "現在、ほかのデバイスからこの E6 Code に接続できません。再接続しています。",
  "status.host.stopping": "この E6 Code を非公開にしています…",
  "status.host.private": "この E6 Code は非公開です。",
  "status.host.removed": "この E6 Code はアカウントから削除されました。共有するには、もう一度公開してください。",
} as const satisfies PartialTranslation<typeof source>;
