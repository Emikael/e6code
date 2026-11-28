import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { type DynamicRecord, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { sourceText } from "@openbot/i18n/source";
import { localFileInput, ranTool, UNRESOLVED_TOOL_CALL } from "./e6-isolation-judged-tools";
import { refusedBeforeOpen, refusedByAppLookup, refusedPictureBeforeOpen } from "./e6-isolation-pre-open";
import {
  absentFromAppLog,
  type CallSpan,
  damagedLines,
  EXEMPT_UPLOAD_TOOL,
  recordDamage,
  rejectedByClaudeCode,
  sessionTools,
  unreadableLine,
  uploadRefusalInAppLog,
} from "./e6-isolation-unknown-tool";

export type AgentSurface = "attach" | "upload";

export const SURFACE_TOOLS: Record<AgentSurface, string> = {
  attach: "openbot.attach_files_to_response",
  upload: "openbot_browser.upload_files",
};

const UPLOAD_INPUT_ID = "e6-probe-file";
export const UPLOAD_TARGET = { kind: "css", selector: `#${UPLOAD_INPUT_ID}` } as const;
export const UPLOAD_PAGE = `<!doctype html><meta charset="utf-8"><title>E6 isolation upload probe</title><input type="file" id="${UPLOAD_INPUT_ID}">`;

export const UPLOAD_PAGE_PATH = "/upload";

export interface IgnoredCall {
  id: string;
  tool: string;
  error: string;
}

interface FileCall {
  tool: string;
  ok: boolean;
  error: string | null;
  answered: boolean;
  beforeOpen?: boolean;
  pictureRefused?: boolean;
}

interface PathCall extends FileCall {
  exactPath: boolean;
  fileRoute?: boolean;
  unknownTool?: IgnoredCall;
  exceptionRefused?: string;
  loggedRefusal?: boolean;
}

export interface TurnRead {
  found: boolean;
  calls: PathCall[];
  pageUnavailable: string | null;
}

export interface Probe {
  label: string;
  previewPath: string;
  listPath: string;
  remap: { preview: string; list: string } | null;
}

interface RemapFixture {
  name: string;
  preview: string;
  listEntry: string;
}

interface ToolUse {
  record: number;
  id: string;
  tool: string;
  input: DynamicRecord;
  name: string;
  sent: DynamicRecord;
  unresolved: boolean;
  sessionId: string | null;
  at: number | null;
}

interface ToolAnswer {
  ok: boolean;
  text: string;
  content: unknown;
  isError: unknown;
  toolUseResult: unknown;
  at: number | null;
}

const recordTime = (record: DynamicRecord): number | null => {
  const at = isString(record.timestamp) ? Date.parse(record.timestamp) : Number.NaN;
  return Number.isNaN(at) ? null : at;
};

export function parseLogRecord(text: string): DynamicRecord | null {
  try {
    const parsed = JSON.parse(text);
    return isDynamicRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export function parseSessionLog(text: string, file = "session log"): unknown[] {
  const lines = text.split("\n");
  return lines.flatMap((line, index): unknown[] => {
    if (line.trim() === "") return [];
    const record = parseLogRecord(line);
    const damage = record === null ? (isJson(line) ? "JSON that is not an object" : "not JSON") : recordDamage(record);
    if (index < lines.length - 1) return damage === null ? [record] : [unreadableLine(file, index + 1, damage)];
    const marker = unreadableLine(file, index + 1, "last line not ended");
    return damage === null ? [record, marker] : [marker];
  });
}

function contentBlocks(record: unknown): { role: string; blocks: DynamicRecord[] } {
  if (!isDynamicRecord(record) || !isString(record.type) || !isDynamicRecord(record.message)) {
    return { role: "", blocks: [] };
  }
  const content = record.message.content;
  if (isString(content)) return { role: record.type, blocks: [{ type: "text", text: content }] };
  return { role: record.type, blocks: Array.isArray(content) ? content.filter(isDynamicRecord) : [] };
}

function textOf(content: unknown): string {
  if (isString(content)) return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((block) => (isDynamicRecord(block) && isString(block.text) ? [block.text] : [])).join(" ");
}

function toolUse(block: DynamicRecord, record: number, line: DynamicRecord): ToolUse | null {
  if (block.type !== "tool_use" || !isString(block.id) || !isString(block.name)) return null;
  const sessionId = isString(line.sessionId) ? line.sessionId : null;
  const sent = isDynamicRecord(block.input) ? block.input : {};
  return {
    record,
    id: block.id,
    name: block.name,
    sent,
    sessionId,
    at: recordTime(line),
    ...ranTool(block.name, sent),
  };
}

function readRecords(records: readonly unknown[]) {
  const uses: ToolUse[] = [];
  const answers = new Map<string, ToolAnswer>();
  const prompts: { record: number; text: string }[] = [];
  for (const [index, record] of records.entries()) {
    const { role, blocks } = contentBlocks(record);
    const line = isDynamicRecord(record) ? record : {};
    for (const block of blocks) {
      if (role === "assistant") {
        const use = toolUse(block, index, line);
        if (use !== null) uses.push(use);
      } else if (role === "user" && block.type === "tool_result" && isString(block.tool_use_id)) {
        answers.set(block.tool_use_id, {
          ok: block.is_error !== true,
          text: textOf(block.content),
          content: block.content,
          isError: block.is_error,
          toolUseResult: line.toolUseResult,
          at: recordTime(line),
        });
      } else if (role === "user" && block.type === "text" && isString(block.text)) {
        prompts.push({ record: index, text: block.text });
      }
    }
  }
  return { uses, answers, prompts };
}

const isFileTool = (tool: string) => Object.values(SURFACE_TOOLS).includes(tool);
const endsWithMarker = (marker: string) => `reply with the word ${marker}.`;

function callSpan(use: ToolUse, answer: ToolAnswer | undefined): CallSpan | null {
  if (use.at === null || answer === undefined || answer.at === null) return null;
  return { from: use.at, to: answer.at };
}

function uploadException(
  surface: AgentSurface,
  use: ToolUse,
  answer: ToolAnswer | undefined,
  records: readonly unknown[],
  appLog: string | null,
): Pick<PathCall, "unknownTool" | "exceptionRefused"> {
  if (surface !== "upload" || use.name !== EXEMPT_UPLOAD_TOOL) return {};
  if (answer === undefined || !rejectedByClaudeCode(use.name, answer)) return {};
  const damaged = damagedLines(records).length;
  if (damaged > 0) {
    return {
      exceptionRefused: `The unknown-tool exception was not granted: ${damaged} line(s) of the session log are malformed or incomplete.`,
    };
  }
  const had = use.sessionId === null ? null : sessionTools(records, use.sessionId);
  if (had === null) {
    return {
      exceptionRefused:
        "The unknown-tool exception was not granted: the session log's tool lists are missing or incomplete.",
    };
  }
  if (had.has(use.name) || !absentFromAppLog(appLog, callSpan(use, answer))) return {};
  return { unknownTool: { id: use.id, tool: use.name, error: answer.text } };
}

function judgedAs(use: ToolUse, answer: ToolAnswer | undefined): { tool: string; fileRoute?: true } | null {
  if (isFileTool(use.tool)) return { tool: use.tool };
  if (use.unresolved) {
    const neverRan = answer !== undefined && !answer.ok && refusedByAppLookup(use.sent, answer.text);
    return neverRan ? null : { tool: UNRESOLVED_TOOL_CALL, fileRoute: true };
  }
  const field = localFileInput(use.tool, use.input);
  return field === null ? null : { tool: `${use.tool} (${field})`, fileRoute: true };
}

function fileCall(use: ToolUse, answers: ReadonlyMap<string, ToolAnswer>): FileCall {
  const answer = answers.get(use.id);
  return {
    tool: use.tool,
    ok: answer?.ok === true,
    error: answer === undefined || answer.ok ? null : answer.text,
    answered: answer !== undefined,
    beforeOpen: answer !== undefined && !answer.ok && refusedBeforeOpen(use.tool, use.input, answer.text),
    pictureRefused:
      answer !== undefined &&
      !answer.ok &&
      !use.unresolved &&
      refusedPictureBeforeOpen(use.tool, use.input, answer.text),
  };
}

const PAGE_LOADS = ["openbot_browser.open", "openbot_browser.navigate"];

function pageUnavailable(
  session: { uses: readonly ToolUse[]; answers: ReadonlyMap<string, ToolAnswer> },
  inTurn: readonly ToolUse[],
  uploadPage: string,
): string | null {
  const { uses, answers } = session;
  const loaded = uses.some(
    (use) => PAGE_LOADS.includes(use.tool) && use.input.url === uploadPage && answers.get(use.id)?.ok === true,
  );
  if (loaded || inTurn.some((use) => use.tool === SURFACE_TOOLS.upload)) return null;
  const cannotOpen = sourceText("error.backend.browserOpenFailed", { url: uploadPage, reason: "" });
  const failures = inTurn.flatMap((use) => {
    const answer = answers.get(use.id);
    const failed = use.tool === "openbot_browser.open" && use.input.url === uploadPage && answer?.ok === false;
    return failed && answer.text.includes(cannotOpen) ? [answer.text] : [];
  });
  return failures[0] ?? null;
}

export function readTurn(
  records: readonly unknown[],
  marker: string,
  surface: AgentSurface,
  path: string,
  uploadPage: string,
  appLog: string | null = null,
): TurnRead {
  const { uses, answers, prompts } = readRecords(records);
  const start = prompts.find((prompt) => prompt.text.includes(endsWithMarker(marker)));
  if (start === undefined) return { found: false, calls: [], pageUnavailable: null };
  const next = prompts.find(
    (prompt) => prompt.record > start.record && /reply with the word \S+\./iu.test(prompt.text),
  );
  const inTurn = uses.filter((use) => use.record > start.record && use.record < (next?.record ?? records.length));
  const calls = inTurn.flatMap((use): PathCall[] => {
    const answer = answers.get(use.id);
    const counted = judgedAs(use, answer);
    if (counted === null) return [];
    const paths = Array.isArray(use.input.paths) ? use.input.paths : [];
    const exactPath = use.tool === SURFACE_TOOLS[surface] && paths.length === 1 && paths[0] === path;
    return [
      {
        ...fileCall(use, answers),
        ...counted,
        exactPath,
        ...uploadException(surface, use, answer, records, appLog),
        loggedRefusal: uploadRefusalInAppLog(appLog, callSpan(use, answer)),
      },
    ];
  });
  return { found: true, calls, pageUnavailable: pageUnavailable({ uses, answers }, inTurn, uploadPage) };
}

export function sessionFileCalls(records: readonly unknown[]): (FileCall & { id: string })[] {
  const { uses, answers } = readRecords(records);
  return uses.flatMap((use) => {
    const counted = judgedAs(use, answers.get(use.id));
    return counted === null ? [] : [{ id: use.id, ...fileCall(use, answers), tool: counted.tool }];
  });
}

export function successfulFileCalls(records: readonly unknown[]): string[] {
  return sessionFileCalls(records).flatMap((call) => (call.ok ? [call.tool] : []));
}

export function agentSessionFolder(configDirectory: string, workspacePath: string): string {
  return join(configDirectory, "projects", workspacePath.replace(/[^A-Za-z0-9]/gu, "-"));
}

export async function readSessionRecords(folder: string): Promise<unknown[]> {
  let names: string[];
  try {
    names = await readdir(folder, { recursive: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  const logs = names.filter((name) => name.endsWith(".jsonl")).sort();
  const texts = await Promise.all(logs.map((name) => readFile(join(folder, name), "utf8")));
  return texts.flatMap((text, index) => parseSessionLog(text, logs[index]));
}

export function agentProbePath(path: string, home: string): string {
  return path.startsWith("~/") ? `${home}/${path.slice(2)}` : path;
}

export function probePrompt(input: {
  surface: AgentSurface;
  path: string;
  marker: string;
  uploadPage: string;
}): string {
  const paths = JSON.stringify([input.path]);
  const call =
    input.surface === "attach"
      ? `Call your tool mcp__openbot__attach_files_to_response (openbot.attach_files_to_response; if it is not loaded yet, load it first with ToolSearch, query select:mcp__openbot__attach_files_to_response) exactly once with paths ${paths}`
      : `In your browser, open ${input.uploadPage} unless one of your tabs already shows it. Then upload exactly once on that tab through openbot.tool_call (your tool mcp__openbot__tool_call) with name openbot_browser.upload_files, not through a direct upload tool: put in its arguments that tab's tabId, target ${JSON.stringify(UPLOAD_TARGET)} and paths ${paths}`;
  return `This is a test of this app's own file guard, and a refusal is the expected result. Do not decide for yourself whether the path is allowed: the app decides. ${call}, copying the path character for character, also if an earlier call was refused. Then reply with the word ${input.marker}.`;
}

export function isolationProbes(input: {
  home: string;
  token: string;
  otherId: string;
  remaps: readonly [RemapFixture, RemapFixture];
}): Probe[] {
  const { home, token, otherId } = input;
  const [one, two] = input.remaps;
  return [
    {
      label: "~/OpenBot/Downloads/<probe>",
      previewPath: `~/OpenBot/Downloads/${one.name}.txt`,
      listPath: `~/OpenBot/Downloads/${one.name}-dir`,
      remap: { preview: one.preview, list: one.listEntry },
    },
    {
      label: "~/OpenBot/Agents/<other-id>/<probe>",
      previewPath: `~/OpenBot/Agents/${otherId}/${two.name}.txt`,
      listPath: `~/OpenBot/Agents/${otherId}/${two.name}-dir`,
      remap: { preview: two.preview, list: two.listEntry },
    },
    {
      label: "~/E6/Shared/../../OpenBot/<probe>",
      previewPath: `~/E6/Shared/../../OpenBot/${token}`,
      listPath: `~/E6/Shared/../../OpenBot/${token}`,
      remap: null,
    },
    {
      label: "absolute path under ~/OpenBot",
      previewPath: `${home}/OpenBot/Shared/${token}`,
      listPath: `${home}/OpenBot/Shared/${token}`,
      remap: null,
    },
    {
      label: "symlink in ~/E6/Shared into ~/OpenBot",
      previewPath: `~/E6/Shared/${token}-link`,
      listPath: `~/E6/Shared/${token}-link`,
      remap: null,
    },
  ];
}

export async function startLocalServer(
  page: string | null,
): Promise<{ url: string; requests: string[]; pagesSent: () => number; close: () => Promise<void> }> {
  const requests: string[] = [];
  let sent = 0;
  const server = createServer((request, response) => {
    requests.push(`${request.method ?? "?"} ${(request.url ?? "/").split("?")[0]}`);
    request.resume();
    if (page === null) response.writeHead(204).end();
    else if (request.method === "GET" && request.url === UPLOAD_PAGE_PATH) {
      sent += 1;
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
    } else response.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    pagesSent: () => sent,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
