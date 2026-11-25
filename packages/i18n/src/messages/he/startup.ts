import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "E6 Code 2 לא הצליח להיפתח",
  "startup.failedBody":
    "{message}\n\nהנתונים המקומיים שלך לא אופסו ולא נדרסו. בצעדי השחזור שבמדריך לפתרון בעיות אפשר לקרוא איך להמשיך.",
  "startup.archiveChangedTitle": "קובצי E6 Code שונו",
  "startup.archiveChangedBody":
    "תוכנה אחרת שינתה את קובץ E6 Code app.asar. E6 Code פועל כעת, אך לא ייפתח לאחר היציאה ממנו.\n\nכדי לתקן את E6 Code, יש להתקין אותו מחדש. הנתונים המקומיים נשמרים.",
  "startup.archiveChangedDownload": "הורדת E6 Code",
  "startup.filesDamagedBody":
    "חלק מקובצי E6 Code פגומים או חסרים.\n\nכדי לתקן את E6 Code, יש להתקין אותו מחדש. הנתונים המקומיים נשמרים.",
  "startup.newerDataUpdatingTitle": "E6 Code מתעדכן",
  "startup.newerDataUpdatingBody":
    "גרסה חדשה יותר של E6 Code שמרה את הנתונים שלך. E6 Code מתקין את הגרסה האחרונה ואז נפתח מחדש.\n\nהנתונים המקומיים שלך לא אופסו ולא נדרסו.",
  "startup.newerDataTitle": "התקנת E6 Code העדכני ביותר",
  "startup.newerDataBody":
    "גרסה חדשה יותר של E6 Code שמרה את הנתונים שלך, והגרסה הזו ({version}) אינה יכולה לפתוח אותם. יש להתקין את הגרסה האחרונה כדי לפתוח את הנתונים.\n\nהנתונים המקומיים שלך לא אופסו ולא נדרסו.",
  "startup.newerDataDownload": "הורדת E6 Code",
  "startup.newerDataGuide": "פתיחת המדריך",
  "startup.newerDataQuit": "יציאה",
  "startup.newerDataNotYetTitle": "הנתונים שלך מגרסה חדשה יותר",
  "startup.newerDataNotYetBody":
    "גרסה חדשה יותר של E6 Code שמרה את הנתונים שלך, והגרסה הזו ({version}) לא יכולה לפתוח אותם. עדכונים עדיין אינם זמינים בגרסה זו, ולכן אין מה להתקין מכאן.\n\nבחר יציאה כדי לסגור את E6 Code בלי לשנות דבר, ואז פתח את הגרסה החדשה יותר. הנתונים המקומיים שלך לא אופסו ולא נדרסו.",
  "startup.newerDataLoopTitle": "הגרסה האחרונה של E6 Code לא נפתחה",
  "startup.newerDataLoopBody":
    "גרסה חדשה יותר של E6 Code שמרה את הנתונים שלך, והגרסה הזו ({version}) אינה יכולה לפתוח אותם. E6 Code {loopVersion} נעצר לפני שנפתח כמה פעמים ברצף, ולכן הוא לא יותקן שוב.\n\nיש להתקין גרסה חדשה יותר מ-{loopVersion} כשתהיה זמינה. לקבלת עזרה, יש לפתוח את המדריך.\n\nהנתונים המקומיים שלך לא אופסו ולא נדרסו.",
  "startup.newerDataReleases": "הצגת הגרסאות",
  "startup.recoveryWindowTitle": "שחזור E6 Code 2",
  "startup.recoveryTitle": "E6 Code לא נפתח",
  "startup.recoveryBody": {
    one: "E6 Code {version} נעצר לפני שנפתח, פעם אחת ({count}). הנתונים המקומיים שלך לא אופסו ולא נדרסו.",
    two: "E6 Code {version} נעצר לפני שנפתח, פעמיים ברצף ({count}). הנתונים המקומיים שלך לא אופסו ולא נדרסו.",
    other: "E6 Code {version} נעצר לפני שנפתח, {count} פעמים ברצף. הנתונים המקומיים שלך לא אופסו ולא נדרסו.",
  },
  "startup.recoveryHint":
    "נסה שוב, או התקן את הגרסה האחרונה שנפתחה. לקבלת עזרה, ייצא את נתוני האבחון ושלח את הקובץ עם הדיווח שלך.",
  "startup.recoveryHintLatest":
    "E6 Code לא מצא גרסה קודמת שיכולה לפתוח את הנתונים שלך. נסה שוב, או התקן את הגרסה האחרונה. לקבלת עזרה, ייצא את נתוני האבחון ושלח את הקובץ עם הדיווח שלך.",
  "startup.recoveryRetry": "נסה שוב",
  "startup.recoveryPreviousVersion": "הורדת הגרסה הקודמת",
  "startup.recoveryLatestVersion": "הורדת הגרסה האחרונה",
  "startup.recoveryExportDiagnostics": "ייצוא אבחון",
  "startup.recoveryOpenDataFolder": "פתיחת תיקיית הנתונים",
  "startup.recoveryQuit": "יציאה",
  "startup.recoveryDiagnosticsSaved": "קובץ האבחון נשמר.",
  "startup.recoveryActionFailed": "E6 Code לא הצליח לבצע את הפעולה הזו.",
} as const satisfies PartialTranslation<typeof source>;
