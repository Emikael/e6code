import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot は保管庫のすべての項目を削除します。ファイルを読み取れない場合は、先に元のファイルの隣にコピーを残します。この操作は元に戻せません。",
} as const satisfies PartialTranslation<typeof source>;
