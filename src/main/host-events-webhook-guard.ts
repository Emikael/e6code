import { sourceText } from "@openbot/i18n/source";
import { CENTRAL_SERVICES_AVAILABLE } from "./central-services-policy";

interface RoutineShape {
  trigger: { kind: "webhook" | "schedule" };
  active: boolean;
}

/**
 * A webhook routine needs a URL that OpenBot's online services provide. While they are off, no save may create one,
 * turn a routine into one, or resume a paused one; pausing, renaming and deleting a stored one stay allowed.
 */
export function webhookRoutineRefusal(
  existing: RoutineShape | null,
  next: RoutineShape,
  available: boolean = CENTRAL_SERVICES_AVAILABLE,
): string | null {
  if (available || next.trigger.kind !== "webhook") return null;
  if (existing?.trigger.kind === "webhook") {
    return next.active && !existing.active ? sourceText("error.backend.webhookUnavailable") : null;
  }
  return sourceText("error.backend.webhookUnavailable");
}

/**
 * A webhook secret is the key to a URL that OpenBot's online services provide. While they are off, nothing may create,
 * rotate, set or hand over one: a stored webhook trigger or routine keeps the secret it has, and no write reports a
 * new one as if the address worked.
 */
export function webhookSecretRefusal(available: boolean = CENTRAL_SERVICES_AVAILABLE): string | null {
  return available ? null : sourceText("error.backend.webhookUnavailable");
}
