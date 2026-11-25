import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/messaging";

export const messages = {
  "messaging.help.invalid_token":
    "Slack כבר לא מקבל את E6 Code בסביבת העבודה הזאת. ייתכן שהוא הוסר. יש לחבר את סביבת העבודה מחדש.",
  "messaging.help.secret_storage_unavailable":
    "E6 Code לא יכול לקרוא את האסימונים השמורים במחשב הזה. יש לנתק את סביבת העבודה ואז לחבר אותה מחדש.",
  "messaging.help.relay_unavailable":
    "E6 Code לא יכול לקבל אירועי Slack במחשב הזה. יש להתחבר, לתת למחשב הזה שם בהגדרות השרת ולהשאיר את E6 Code פתוח.",
  "messaging.help.not_linked": 'סביבת העבודה הזו לא מקושרת לשרת הזה. בחרו "חיבור מחדש" כדי לקשר אותה.',
  "messaging.discordHelp.invalid_token":
    "Discord כבר לא מקבל את E6 Code בשרת ה-Discord הזה. ייתכן שהוא הוסר. יש לחבר את שרת ה-Discord מחדש.",
  "messaging.discordHelp.secret_storage_unavailable":
    "E6 Code לא יכול לקרוא את האסימונים השמורים במחשב הזה. יש לנתק את שרת ה-Discord ואז לחבר אותו מחדש.",
  "messaging.discordHelp.relay_unavailable":
    "E6 Code לא יכול לקבל אירועי Discord במחשב הזה. יש להתחבר, לתת למחשב הזה שם בהגדרות השרת ולהשאיר את E6 Code פתוח.",
  "messaging.discordHelp.not_linked": 'שרת ה-Discord הזה לא מקושר לשרת ה-E6 Code הזה. בחרו "חיבור מחדש" כדי לקשר אותו.',
} as const satisfies PartialTranslation<typeof source>;
