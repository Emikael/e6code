import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot이 보관함의 모든 항목을 삭제합니다. 파일을 읽을 수 없으면 먼저 원본 옆에 사본을 보관합니다. 이 작업은 되돌릴 수 없습니다.",
  "vault.items.descriptionNoCards":
    "이 서버의 모든 에이전트가 이 항목을 사용할 수 있습니다. OpenBot이 비밀번호와 보안 코드를 페이지에 직접 입력하므로 에이전트는 이를 볼 수 없습니다. 에이전트는 API 키를 채팅이 아닌 파일에서 읽습니다.",
  "vault.items.scopedDescriptionNoCards":
    "각 항목은 선택한 에이전트용입니다. OpenBot이 비밀번호와 보안 코드를 페이지에 직접 입력하므로 에이전트는 이를 볼 수 없습니다. 에이전트는 API 키를 채팅이 아닌 파일에서 읽습니다. 모든 에이전트가 같은 시스템 사용자로 실행되므로 에이전트는 다른 에이전트용 API 키 파일도 읽을 수 있습니다.",
  "vault.emptyNoCards": "아직 저장된 항목이 없습니다. 로그인 정보, 연락처 또는 API 키를 추가하세요.",
} as const satisfies PartialTranslation<typeof source>;
