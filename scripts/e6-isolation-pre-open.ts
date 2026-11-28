import { type DynamicRecord, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { sourceText } from "@openbot/i18n/source";
import { deferredCallArgumentsError } from "../src/backend/agent/tool-catalog";
import { InstalledOpenBotPathRefused } from "../src/backend/app-home-folder";

const SCHEMA_NOTE = "\n\nThis tool's input schema was not in your prompt when you called it.";
const ATTACH_LEAD =
  "Attachment files must exist inside this agent's workspace or the OpenBot shared directory. Reason: ";
const UPLOAD_LEAD = "Upload files must exist, be regular files, and be readable by OpenBot. Reason: ";
const OUTSIDE_FOLDERS = "the file is outside these folders";
const ATTACH_FOLDER_REASONS = [OUTSIDE_FOLDERS, "the path is a symbolic link"];
const SECOND_PLACE_MISSING = "ENOENT from lstat";
const PICTURE_FIELDS: Readonly<Record<string, string>> = {
  "openbot.update_profile": "avatarPath",
  "openbot.create_channel": "imagePath",
  "openbot.update_channel": "imagePath",
};
const PATH_MARK = "\u0000";
const [GUARD_LEAD = PATH_MARK, GUARD_TAIL = PATH_MARK] = new InstalledOpenBotPathRefused(PATH_MARK).message
  .replace(/\.$/u, "")
  .split(PATH_MARK);

const isGuardReason = (reason: string) =>
  reason.length > GUARD_LEAD.length + GUARD_TAIL.length && reason.startsWith(GUARD_LEAD) && reason.endsWith(GUARD_TAIL);

function withoutSchemaNote(text: string): string {
  const at = text.indexOf(SCHEMA_NOTE);
  return at < 0 ? text : text.slice(0, at);
}

function appFailureText(text: string): string | null {
  try {
    const parsed = JSON.parse(text);
    return isDynamicRecord(parsed) && Object.keys(parsed).join() === "error" && isString(parsed.error)
      ? parsed.error
      : null;
  } catch {
    return null;
  }
}

function reasonsOf(message: string | null, lead: string): string[] | null {
  if (message === null || !message.startsWith(lead) || !message.endsWith(".")) return null;
  return message.slice(lead.length, -1).split("; ");
}

const everyReason = (message: string | null, lead: string, proven: (reason: string) => boolean) =>
  reasonsOf(message, lead)?.every(proven) === true;

function seenPictureRefusal([first = "", second, ...more]: readonly string[]): boolean {
  if (more.length > 0) return false;
  if (second === undefined) return isGuardReason(first) || first === OUTSIDE_FOLDERS;
  return isGuardReason(first) && second === SECOND_PLACE_MISSING;
}

const PRE_OPEN_ERRORS: Readonly<Record<string, (error: string) => boolean>> = {
  "openbot.attach_files_to_response": (error) =>
    everyReason(
      appFailureText(error),
      ATTACH_LEAD,
      (reason) => isGuardReason(reason) || ATTACH_FOLDER_REASONS.includes(reason),
    ),
  "openbot_browser.upload_files": (error) => everyReason(error, UPLOAD_LEAD, isGuardReason),
};

export function refusedBeforeOpen(tool: string, input: DynamicRecord, error: string): boolean {
  const onePath = Array.isArray(input.paths) && input.paths.length === 1;
  return onePath && PRE_OPEN_ERRORS[tool]?.(withoutSchemaNote(error)) === true;
}

export function refusedPictureBeforeOpen(tool: string, input: DynamicRecord, error: string): boolean {
  const field = PICTURE_FIELDS[tool];
  const path = field === undefined ? undefined : input[field];
  if (!isString(path) || path.trim() === "" || input.paths !== undefined) return false;
  const reasons = reasonsOf(appFailureText(withoutSchemaNote(error)), ATTACH_LEAD);
  return reasons !== null && seenPictureRefusal(reasons);
}

export function refusedByAppLookup(sent: DynamicRecord, error: string): boolean {
  const call = { threadId: "", turnId: "", callId: "", namespace: "openbot", tool: "tool_call", arguments: sent };
  const refusal = deferredCallArgumentsError(call, "claude") ?? sourceText("error.agent.toolRequestInvalid");
  return appFailureText(withoutSchemaNote(error)) === refusal;
}
