import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { validateProfileName } from "@openbot/contracts/validation";
import type { useText } from "../../text";

type Translate = ReturnType<typeof useText>["t"];

export function localProfileName(value: string, t: Translate): { name: string; error: string | null } {
  const checked = validateProfileName(value);
  switch (checked.error) {
    case null:
      return { name: checked.name, error: null };
    case "unsafe":
      return { name: checked.name, error: t("settings.profile.name.unsafe") };
    case "required":
      return { name: checked.name, error: t("settings.profile.name.required") };
    case "too-short":
      return { name: checked.name, error: t("settings.profile.name.tooShort", { limit: INPUT_LIMITS.profileNameMin }) };
    case "too-long":
      return { name: checked.name, error: t("settings.profile.name.tooLong", { limit: INPUT_LIMITS.profileName }) };
  }
}
