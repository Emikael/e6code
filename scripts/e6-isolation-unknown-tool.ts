import { type DynamicRecord, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";

export const EXEMPT_UPLOAD_TOOL = "mcp__openbot_browser__upload_files";
export const UNREADABLE_RECORD_TYPE = "e6-unreadable-log-line";
const PROOF_RECORDS = ["api-request", "api-request-shape"];
const PROOF_ATTACHMENTS = ["deferred_tools_delta", "deferred_tools_record"];

const LOG_TIME_MARGIN_MS = 250;
const LOG_LINE_TIME = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z) /u;
const ANY_FILE_ENTRY = /\[browser-uploads\]|upload_files|attach_files_to_response/u;
const UPLOAD_REFUSAL_ENTRY = " WARN [browser-uploads] A browser upload failed. ";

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

export const isUnreadable = (record: unknown): boolean =>
  isDynamicRecord(record) && record.type === UNREADABLE_RECORD_TYPE;

export interface DamagedLine {
  file: string | null;
  line: number | null;
  kind: string;
}

export const unreadableLine = (file: string, line: number, kind: string) => ({
  type: UNREADABLE_RECORD_TYPE,
  file,
  line,
  kind,
});

export function recordDamage(record: DynamicRecord): string | null {
  if (!isString(record.type)) return "record without a type";
  if (record.type === "attachment" && !isDynamicRecord(record.attachment)) return "attachment without an object";
  const proof =
    PROOF_RECORDS.includes(record.type) ||
    (isDynamicRecord(record.attachment) &&
      isString(record.attachment.type) &&
      PROOF_ATTACHMENTS.includes(record.attachment.type));
  return proof && !isString(record.sessionId) ? "proof record without a session ID" : null;
}

const unplaced = (kind: string): DamagedLine => ({ file: null, line: null, kind });

export function damagedLines(records: readonly unknown[]): DamagedLine[] {
  return records.flatMap((record) => {
    if (!isDynamicRecord(record)) return [unplaced("JSON that is not an object")];
    if (!isUnreadable(record)) {
      const kind = recordDamage(record);
      return kind === null ? [] : [unplaced(kind)];
    }
    const { file, line, kind } = record;
    return [
      {
        file: isString(file) ? file : null,
        line: typeof line === "number" ? line : null,
        kind: isString(kind) ? kind : "unreadable line",
      },
    ];
  });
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

export function uploadRefusalInAppLog(appLog: string | null, span: CallSpan | null): boolean {
  if (appLog === null || span === null) return false;
  return timedLines(appLog).some((line) => during(span, line.at) && line.text.includes(UPLOAD_REFUSAL_ENTRY));
}
