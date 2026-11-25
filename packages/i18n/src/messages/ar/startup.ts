import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "تعذّر بدء تشغيل E6 Code 2",
  "startup.failedBody":
    "{message}\n\nلم تُعَد تعيين بياناتك المحلية ولم يُكتب فوقها. راجع دليل استكشاف الأخطاء وإصلاحها لمعرفة خطوات الاسترداد.",
  "startup.archiveChangedTitle": "تم تغيير ملفات E6 Code",
  "startup.archiveChangedBody":
    "غيّر برنامج آخر ملف E6 Code المسمى app.asar. يعمل E6 Code الآن، لكنه لن يفتح بعد إنهائه.\n\nلإصلاح E6 Code، ثبّته من جديد. تبقى بياناتك المحلية.",
  "startup.archiveChangedDownload": "تنزيل E6 Code",
  "startup.filesDamagedBody":
    "بعض ملفات E6 Code تالفة أو مفقودة.\n\nلإصلاح E6 Code، ثبّته من جديد. تبقى بياناتك المحلية.",
  "startup.newerDataUpdatingTitle": "جارٍ تحديث E6 Code",
  "startup.newerDataUpdatingBody":
    "حفظ إصدار أحدث من E6 Code بياناتك. يثبّت E6 Code أحدث إصدار ثم يفتح مرة أخرى.\n\nلم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
  "startup.newerDataTitle": "ثبّت أحدث إصدار من E6 Code",
  "startup.newerDataBody":
    "حفظ إصدار أحدث من E6 Code بياناتك، ولا يستطيع هذا الإصدار ({version}) فتحها. ثبّت أحدث إصدار لفتح بياناتك.\n\nلم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
  "startup.newerDataDownload": "تنزيل E6 Code",
  "startup.newerDataGuide": "فتح الدليل",
  "startup.newerDataQuit": "إنهاء",
  "startup.newerDataNotYetTitle": "بياناتك من إصدار أحدث",
  "startup.newerDataNotYetBody":
    "حفظ إصدار أحدث من E6 Code بياناتك، ولا يستطيع هذا الإصدار ({version}) فتحها. التحديثات غير متاحة بعد في هذا الإصدار، لذا لا يوجد ما يمكن تثبيته من هنا.\n\nاختر إنهاء لإغلاق E6 Code دون تغيير أي شيء، ثم افتح الإصدار الأحدث. لم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
  "startup.newerDataLoopTitle": "لم يُفتح أحدث إصدار من E6 Code",
  "startup.newerDataLoopBody":
    "حفظ إصدار أحدث من E6 Code بياناتك، ولا يستطيع هذا الإصدار ({version}) فتحها. توقف E6 Code {loopVersion} قبل أن يُفتح عدة مرات متتالية، لذلك لن يُثبَّت مرة أخرى.\n\nثبّت إصدارًا أحدث من {loopVersion} عندما يتوفر. للحصول على المساعدة، افتح الدليل.\n\nلم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
  "startup.newerDataReleases": "عرض الإصدارات",
  "startup.recoveryWindowTitle": "استرداد E6 Code 2",
  "startup.recoveryTitle": "لم يُفتح E6 Code",
  "startup.recoveryBody": {
    zero: "توقف E6 Code {version} قبل أن يُفتح {count} مرة متتالية. لم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
    one: "توقف E6 Code {version} قبل أن يُفتح مرة واحدة ({count}). لم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
    two: "توقف E6 Code {version} قبل أن يُفتح مرتين متتاليتين ({count}). لم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
    few: "توقف E6 Code {version} قبل أن يُفتح {count} مرات متتالية. لم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
    many: "توقف E6 Code {version} قبل أن يُفتح {count} مرة متتالية. لم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
    other:
      "توقف E6 Code {version} قبل أن يُفتح {count} مرة متتالية. لم تتم إعادة تعيين بياناتك المحلية أو الكتابة فوقها.",
  },
  "startup.recoveryHint":
    "أعد المحاولة، أو ثبّت آخر إصدار فُتح. للحصول على المساعدة، صدّر بيانات التشخيص وأرسل الملف مع بلاغك.",
  "startup.recoveryHintLatest":
    "لم يجد E6 Code إصدارًا سابقًا يستطيع فتح بياناتك. أعد المحاولة، أو ثبّت أحدث إصدار. للحصول على المساعدة، صدّر بيانات التشخيص وأرسل الملف مع بلاغك.",
  "startup.recoveryRetry": "إعادة المحاولة",
  "startup.recoveryPreviousVersion": "تنزيل الإصدار السابق",
  "startup.recoveryLatestVersion": "تنزيل أحدث إصدار",
  "startup.recoveryExportDiagnostics": "تصدير التشخيص",
  "startup.recoveryOpenDataFolder": "فتح مجلد البيانات",
  "startup.recoveryQuit": "إنهاء",
  "startup.recoveryDiagnosticsSaved": "تم حفظ ملف التشخيص.",
  "startup.recoveryActionFailed": "تعذّر على E6 Code تنفيذ هذا الإجراء.",
} as const satisfies PartialTranslation<typeof source>;
