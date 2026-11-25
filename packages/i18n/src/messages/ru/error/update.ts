import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/update";

export const messages = {
  "error.update.unsupported": "Обновления доступны в установленных сборках для компьютера.",
  "error.update.notYet": "Обновления пока недоступны в этой сборке E6 Code.",
  "error.update.notReady": "Обновление не готово к установке.",
  "error.update.restartFailed": "E6 Code не смог перезапуститься для установки обновления.",
  "error.update.downloadStalled": "Загрузка обновления перестала отвечать. Повторите попытку.",
  "error.update.installFailed":
    "Не удалось установить обновление. Закройте и снова откройте E6 Code, затем повторите попытку.",
  "error.update.notInstalled": "Последний перезапуск не установил обновление. Перезапустите, чтобы повторить попытку.",
  "error.update.downloadFailed": "Не удалось загрузить обновление. Повторите попытку.",
  "error.update.signatureNotConfirmed":
    "E6 Code не смог проверить обновление. Повторите попытку. Если ошибка повторяется, скачайте последнюю версию и установите её заново.",
  "error.update.checkFailed": "Не удалось проверить обновления. Повторите попытку.",
  "error.update.checkStalled": "Проверка обновлений перестала отвечать. Повторите попытку.",
  "error.update.checkOffline":
    "Не удалось связаться со службой обновлений. Проверьте подключение к интернету и повторите попытку.",
  "error.update.checkUnavailable": "Служба обновлений не ответила. E6 Code сам повторит попытку через несколько минут.",
  "error.update.checkNoRelease":
    "Для этой платформы не найдено опубликованных обновлений. E6 Code сам повторит попытку через несколько минут.",
  "error.update.managedByNix": "Обновления этой копии E6 Code устанавливает Nix. Обновите её через Nix.",
  "error.update.managedByHost":
    "Обновления на этом Mac устанавливает хост. Обновление остаётся готовым до начала обслуживания хоста.",
  "error.update.siblingSession":
    "Из этого приложения всё ещё запущена другая сессия E6 Code. Сначала закройте E6 Code во всех других учётных записях macOS, затем установите обновление снова.",
  "error.update.siblingSessionSameAccount":
    "В этой учётной записи всё ещё работает другой процесс E6 Code. Завершите его, затем установите обновление снова.",
  "error.update.siblingCheckFailed": "Не удалось проверить другие сессии E6 Code. Повторите попытку перед установкой.",
  "error.update.readOnlyLocation":
    "E6 Code не может устанавливать обновления из этого места. Закройте E6 Code 2. В Finder перетащите E6 Code 2 в папку «Программы» (если он уже там, перетащите его наружу и обратно). Затем откройте E6 Code 2 и установите обновление снова.",
  "error.update.appImageMissing":
    "E6 Code не может установить обновление, потому что его файл AppImage был перемещён, переименован или заменён. Закройте E6 Code, затем снова откройте файл AppImage.",
  "error.update.appImageReadOnly":
    "E6 Code не может устанавливать обновления в папку своего файла AppImage. Закройте E6 Code, переместите файл AppImage в папку внутри домашней папки, затем откройте его и снова установите обновление.",
  "error.update.remoteDisabled": "Обновления от администраторов сервера отключены на этом компьютере.",
  "error.update.restartStarted": "E6 Code уже перезапускается для установки обновления.",
  "error.update.alreadyRestarting": "E6 Code уже перезапускается.",
} as const satisfies PartialTranslation<typeof source>;
