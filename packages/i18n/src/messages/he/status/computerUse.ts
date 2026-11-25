import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/computerUse";

export const messages = {
  "status.computerUse.driverNotStarted": "מנהל ההתקן של שליטה במחשב לא הופעל. {reason}",
  "status.computerUse.driverStoppedBeforeAnswer": "מנהל ההתקן של שליטה במחשב נעצר לפני שהספיק להשיב.",
  "status.computerUse.driverNoAnswer": "מנהל ההתקן של שליטה במחשב לא השיב. {reason}",
  "status.computerUse.driverStopped": "מנהל ההתקן של שליטה במחשב נעצר.",
  "status.computerUse.unsupported": "שליטה במחשב זמינה ב-macOS, ב-Windows וב-Linux.",
  "status.computerUse.driverMissing": "גרסת E6 Code הזו אינה כוללת מנהל התקן של שליטה במחשב.",
  "status.computerUse.inputRefused":
    "בשולחן העבודה הזה E6 Code לא יכול להקליד או ללחוץ באפליקציות אחרות. למשימות באתרים, אפשר לבקש מהסוכן להשתמש בדפדפן של E6 Code.",
  "status.computerUse.progressActing": "משתמש באפליקציה במחשב הזה…",
  "status.computerUse.progressDeciding": "מחליט על הצעד הבא באפליקציה…",
} as const satisfies PartialTranslation<typeof source>;
