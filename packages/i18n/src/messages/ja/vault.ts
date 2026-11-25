import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot は保管庫のすべての項目を削除します。ファイルを読み取れない場合は、先に元のファイルの隣にコピーを残します。この操作は元に戻せません。",
  "vault.items.descriptionNoCards":
    "このサーバーのすべてのエージェントがこれらの項目を使えます。OpenBot はパスワードやセキュリティコードをページに入力するため、エージェントがそれらを見ることはありません。エージェントは API キーをチャットではなくファイルから読み取ります。",
  "vault.items.scopedDescriptionNoCards":
    "各項目は、あなたが選んだエージェント向けです。OpenBot はパスワードやセキュリティコードをページに入力するため、エージェントがそれらを見ることはありません。エージェントは API キーをチャットではなくファイルから読み取ります。すべてのエージェントは同じシステムユーザーとして動作するため、エージェントは他のエージェント向けの API キーファイルも読み取れます。",
  "vault.emptyNoCards": "まだ何も保存されていません。ログイン情報、連絡先、または API キーを追加してください。",
} as const satisfies PartialTranslation<typeof source>;
