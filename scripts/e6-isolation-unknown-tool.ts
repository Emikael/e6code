import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";

const LOG_TIME_MARGIN_MS = 250;
const LOG_LINE_TIME = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z) /u;
const ANY_FILE_ENTRY = /\[browser-uploads\]|upload_files|attach_files_to_response/u;
const REFUSAL_ENTRY = {
  upload: " WARN [browser-uploads] A browser upload failed. ",
  attach: ' WARN [openbot-tool-router] An OpenBot tool failed. {"tool":"attach_files_to_response",',
} as const;

export interface CallSpan {
  from: number;
  to: number;
}

export function rejectedByClaudeCode(
  name: string,
  result: { content: unknown; isError: unknown; toolUseResult: unknown },
): boolean {
  const answer = `Error: No such tool available: ${name}`;
  return (
    result.isError === true &&
    result.content === `<tool_use_error>${answer}</tool_use_error>` &&
    result.toolUseResult === answer
  );
}

const names = (value: unknown): string[] | null => (Array.isArray(value) && value.every(isString) ? value : null);

const entryNames = (value: unknown): string[] | null =>
  Array.isArray(value) ? names(value.map((entry) => (isDynamicRecord(entry) ? entry.name : null))) : null;

export function sessionTools(records: readonly unknown[], sessionId: string): ReadonlySet<string> | null {
  const own = records.filter(isDynamicRecord).filter((record) => record.sessionId === sessionId);
  const shapes = new Map<unknown, string[]>();
  for (const record of own.filter((candidate) => candidate.type === "api-request-shape")) {
    const sent = isDynamicRecord(record.shape) ? entryNames(record.shape.tools) : null;
    if (sent === null) return null;
    shapes.set(record.shapeHash, sent);
  }
  if (own.some((record) => record.type === "api-request" && !shapes.has(record.shapeHash))) return null;
  const attachments = own.flatMap((record) =>
    record.type === "attachment" && isDynamicRecord(record.attachment) ? [record.attachment] : [],
  );
  const deltas = attachments.filter((attachment) => attachment.type === "deferred_tools_delta");
  const pending = deltas.at(-1)?.pendingMcpServers;
  if (shapes.size === 0 || !Array.isArray(pending) || pending.length > 0) return null;
  const lists = [
    ...deltas.flatMap((delta) =>
      [delta.addedNames, delta.readdedNames, delta.removedNames, delta.wireHiddenNames].map(names),
    ),
    ...attachments
      .filter((attachment) => attachment.type === "deferred_tools_record")
      .map((attachment) => entryNames(attachment.entries)),
  ];
  if (lists.some((list) => list === null)) return null;
  return new Set([...shapes.values(), ...lists.map((list) => list ?? [])].flat());
}

function timedLines(appLog: string): { at: number; text: string }[] {
  return appLog.split("\n").flatMap((text) => {
    const time = LOG_LINE_TIME.exec(text)?.[1];
    return time === undefined ? [] : [{ at: Date.parse(time), text }];
  });
}

const during = (span: CallSpan, at: number) =>
  at >= span.from - LOG_TIME_MARGIN_MS && at <= span.to + LOG_TIME_MARGIN_MS;

export function absentFromAppLog(appLog: string | null, span: CallSpan | null): boolean {
  if (appLog === null || span === null) return false;
  const lines = timedLines(appLog);
  return (
    lines.some((line) => line.at > span.to + LOG_TIME_MARGIN_MS) &&
    !lines.some((line) => during(span, line.at) && ANY_FILE_ENTRY.test(line.text))
  );
}

export function refusalInAppLog(
  appLog: string | null,
  span: CallSpan | null,
  surface: keyof typeof REFUSAL_ENTRY,
): boolean {
  if (appLog === null || span === null) return false;
  return timedLines(appLog).some((line) => during(span, line.at) && line.text.includes(REFUSAL_ENTRY[surface]));
}
