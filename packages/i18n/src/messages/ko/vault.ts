import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot이 보관함의 모든 항목을 삭제합니다. 파일을 읽을 수 없으면 먼저 원본 옆에 사본을 보관합니다. 이 작업은 되돌릴 수 없습니다.",
} as const satisfies PartialTranslation<typeof source>;
