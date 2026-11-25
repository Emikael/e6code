import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/share";

export const messages = {
  "mobile.share.signInTitle": "Войдите, чтобы поделиться",
  "mobile.share.signInDescription":
    "Отсканируйте QR-код в E6 Code на компьютере. После этого вы сможете выбрать агента, который получит то, чем вы поделились.",
  "mobile.share.reading": "Чтение того, чем вы поделились…",
  "mobile.share.readFailed": "E6 Code не удалось прочитать то, чем вы поделились. Поделитесь ещё раз.",
  "mobile.share.content": "Что отправить",
  "mobile.share.footer":
    "Чат откроется с этим содержимым в поле сообщения. Ничего не будет отправлено, пока вы не отправите это.",
  "mobile.share.sendFooter": "E6 Code отправит это агенту, затем откроет чат.",
  "mobile.share.lastUsed": "Последний использованный",
  "mobile.share.noAgents": "Нет агентов",
  "mobile.share.chooseAgent": "Выберите агента",
  "mobile.share.action": "Поделиться: {name}",
  "mobile.share.extension.send": "Отправить",
  "mobile.share.extension.footer": "E6 Code сейчас отправит это агенту. Приложение не откроется.",
  "mobile.share.extension.message": "Добавить сообщение",
  "mobile.share.extension.sending": "Отправка: {name}…",
  "mobile.share.extension.sent": "Отправлено: {name}",
  "mobile.share.extension.failed": "E6 Code не смог это отправить. Откройте приложение и отправьте оттуда.",
  "mobile.share.extension.unconfirmed": "Сервер не подтвердил сообщение. Проверьте чат, прежде чем отправлять снова.",
  "mobile.share.extension.openApp": "Открыть E6 Code",
} as const satisfies PartialTranslation<typeof source>;
