import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "E6 Code 2 не удалось запустить",
  "startup.failedBody":
    "{message}\n\nЛокальные данные не сброшены и не перезаписаны. Шаги восстановления — в руководстве по устранению неполадок.",
  "startup.archiveChangedTitle": "Файлы E6 Code изменены",
  "startup.archiveChangedBody":
    "Другая программа изменила файл E6 Code app.asar. Сейчас E6 Code работает, но после выхода он больше не запустится.\n\nЧтобы исправить это, установите E6 Code заново. Ваши локальные данные сохранятся.",
  "startup.archiveChangedDownload": "Скачать E6 Code",
  "startup.filesDamagedBody":
    "Некоторые файлы E6 Code повреждены или отсутствуют.\n\nЧтобы исправить это, установите E6 Code заново. Ваши локальные данные сохранятся.",
  "startup.newerDataUpdatingTitle": "Обновление E6 Code",
  "startup.newerDataUpdatingBody":
    "Более новая версия E6 Code сохранила ваши данные. E6 Code устанавливает последнюю версию и затем откроется снова.\n\nВаши локальные данные не были сброшены или перезаписаны.",
  "startup.newerDataTitle": "Установите последнюю версию E6 Code",
  "startup.newerDataBody":
    "Более новая версия E6 Code сохранила ваши данные, и эта версия ({version}) не может их открыть. Установите последнюю версию, чтобы открыть данные.\n\nВаши локальные данные не были сброшены или перезаписаны.",
  "startup.newerDataDownload": "Скачать E6 Code",
  "startup.newerDataGuide": "Открыть руководство",
  "startup.newerDataQuit": "Выйти",
  "startup.newerDataNotYetTitle": "Ваши данные созданы более новой версией",
  "startup.newerDataNotYetBody":
    "Более новая версия E6 Code сохранила ваши данные, а эта версия ({version}) не может их открыть. Обновления пока недоступны в этой сборке, поэтому отсюда нечего устанавливать.\n\nВыберите «Выйти», чтобы закрыть E6 Code без каких-либо изменений, а затем откройте более новую версию. Ваши локальные данные не сброшены и не перезаписаны.",
  "startup.newerDataLoopTitle": "Последняя версия E6 Code не открылась",
  "startup.newerDataLoopBody":
    "Более новая версия E6 Code сохранила ваши данные, и эта версия ({version}) не может их открыть. E6 Code {loopVersion} несколько раз подряд останавливался до открытия, поэтому он не будет установлен снова.\n\nУстановите версию новее {loopVersion}, когда она появится. Чтобы получить помощь, откройте руководство.\n\nВаши локальные данные не были сброшены или перезаписаны.",
  "startup.newerDataReleases": "Показать версии",
  "startup.recoveryWindowTitle": "Восстановление E6 Code 2",
  "startup.recoveryTitle": "E6 Code не открылся",
  "startup.recoveryBody": {
    one: "E6 Code {version} остановился до открытия {count} раз подряд. Ваши локальные данные не сброшены и не перезаписаны.",
    few: "E6 Code {version} остановился до открытия {count} раза подряд. Ваши локальные данные не сброшены и не перезаписаны.",
    many: "E6 Code {version} остановился до открытия {count} раз подряд. Ваши локальные данные не сброшены и не перезаписаны.",
    other:
      "E6 Code {version} остановился до открытия {count} раза подряд. Ваши локальные данные не сброшены и не перезаписаны.",
  },
  "startup.recoveryHint":
    "Попробуйте снова или установите последнюю версию, которая открывалась. Чтобы получить помощь, экспортируйте диагностику и отправьте файл вместе с отчётом.",
  "startup.recoveryHintLatest":
    "E6 Code не нашёл более раннюю версию, которая может открыть ваши данные. Попробуйте снова или установите последнюю версию. Чтобы получить помощь, экспортируйте диагностику и отправьте файл вместе с отчётом.",
  "startup.recoveryRetry": "Повторить",
  "startup.recoveryPreviousVersion": "Скачать прошлую версию",
  "startup.recoveryLatestVersion": "Скачать последнюю версию",
  "startup.recoveryExportDiagnostics": "Экспорт диагностики",
  "startup.recoveryOpenDataFolder": "Открыть папку данных",
  "startup.recoveryQuit": "Выйти",
  "startup.recoveryDiagnosticsSaved": "Файл диагностики сохранён.",
  "startup.recoveryActionFailed": "E6 Code не удалось выполнить это действие.",
} as const satisfies PartialTranslation<typeof source>;
