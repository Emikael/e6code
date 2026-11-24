import { isDynamicRecord } from "@openbot/contracts/runtime-values";

export const REQUEST_LOG_MODULE_MARKER = "e6-request-log-module";

export type RequestInitiator = "main" | "renderer" | "worker";
export type RequestVia = "chromium" | "node-http" | "undici";

export interface RequestLogEntry {
  at: string;
  method: string;
  host: string;
  path: string;
  initiator: RequestInitiator;
  via: RequestVia;
  ip?: string;
  status?: number;
  error?: string;
}

const LOGGED_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);
const DEFAULT_PORTS = new Set(["80", "443", ""]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const FILE_NAME =
  /\.(?:dmg|zip|exe|yml|yaml|json|blockmap|png|jpe?g|gif|webp|svg|js|mjs|css|html|wasm|gguf|bin|tgz|gz|appimage|deb|rpm|ico|woff2?|ttf|map|txt|md)$/iu;
const SECRET_CHARACTERS = /^[A-Za-z0-9_~.=+%-]+$/u;
const MAX_PATH_LENGTH = 200;

function redactSegment(segment: string): string {
  if (segment === "") return segment;
  if (UUID.test(segment)) return ":id";
  if (/^bot\d+(?::|%3a)/iu.test(segment)) return "bot:redacted";
  if (/^\d{12,}$/u.test(segment)) return ":id";
  if (FILE_NAME.test(segment)) return segment;
  if (segment.length >= 20 && SECRET_CHARACTERS.test(segment)) {
    const hasDigit = /\d/u.test(segment);
    const mixedCase = /[a-z]/u.test(segment) && /[A-Z]/u.test(segment);
    if (hasDigit || (mixedCase && segment.length >= 24)) return ":redacted";
  }
  return segment;
}

export function redactPath(pathname: string): string {
  const segments = pathname.split("/").map(redactSegment);
  if (segments[1] === "services") {
    for (let index = 2; index < segments.length; index += 1) segments[index] = ":redacted";
  }
  const joined = segments.join("/");
  return joined.length > MAX_PATH_LENGTH ? `${joined.slice(0, MAX_PATH_LENGTH)}…` : joined;
}

export interface RedactedTarget {
  host: string;
  path: string;
}

export function redactTarget(rawUrl: string): RedactedTarget | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!LOGGED_PROTOCOLS.has(url.protocol)) return null;
  const port = DEFAULT_PORTS.has(url.port) ? "" : `:${url.port}`;
  return { host: `${url.hostname.toLowerCase()}${port}`, path: redactPath(url.pathname) || "/" };
}

export interface ChromiumRequestDetails {
  url: string;
  method: string;
  resourceType?: string;
  webContentsId?: number;
  webContents?: unknown;
  statusCode?: number;
  ip?: string;
  error?: string;
}

const WORKER_TYPES = new Set(["worker", "sharedWorker", "serviceWorker"]);

export function classifyInitiator(
  details: Pick<ChromiumRequestDetails, "resourceType" | "webContentsId" | "webContents">,
): RequestInitiator {
  if (details.resourceType !== undefined && WORKER_TYPES.has(details.resourceType)) return "worker";
  if (details.webContents != null || details.webContentsId !== undefined) return "renderer";
  return "main";
}

const NOT_FAILURES = new Set(["net::OK", "net::ERR_WS_UPGRADE"]);

function netErrorCode(error: string | undefined): string | undefined {
  if (error === undefined || NOT_FAILURES.has(error)) return undefined;
  const match = /^net::[A-Z0-9_]+/u.exec(error);
  return match === null ? "error" : match[0];
}

export function entryFromChromium(details: ChromiumRequestDetails, now: Date): RequestLogEntry | null {
  const target = redactTarget(details.url);
  if (target === null) return null;
  const error = netErrorCode(details.error);
  return {
    at: now.toISOString(),
    method: details.method.toUpperCase(),
    host: target.host,
    path: target.path,
    initiator: classifyInitiator(details),
    via: "chromium",
    ...(details.ip ? { ip: details.ip } : {}),
    ...(details.statusCode !== undefined ? { status: details.statusCode } : {}),
    ...(error !== undefined ? { error } : {}),
  };
}

export interface NodeRequestParts {
  method: string;
  origin: string;
  path: string;
}

export function entryFromNode(parts: NodeRequestParts, via: "node-http" | "undici", now: Date): RequestLogEntry | null {
  let target: RedactedTarget | null;
  try {
    target = redactTarget(new URL(parts.path, parts.origin).href);
  } catch {
    return null;
  }
  if (target === null) return null;
  return {
    at: now.toISOString(),
    method: parts.method.toUpperCase(),
    host: target.host,
    path: target.path,
    initiator: "main",
    via,
  };
}

export function partsFromUndiciMessage(message: unknown): NodeRequestParts | null {
  if (!isDynamicRecord(message) || !isDynamicRecord(message.request)) return null;
  const { origin, method, path } = message.request;
  if (typeof origin !== "string" || typeof method !== "string" || typeof path !== "string") return null;
  return { method, origin, path };
}

export function partsFromHttpMessage(message: unknown): NodeRequestParts | null {
  if (!isDynamicRecord(message) || !isDynamicRecord(message.request)) return null;
  const request = message.request;
  const { protocol, host, method, path } = request;
  if (typeof protocol !== "string" || typeof method !== "string" || typeof path !== "string") return null;
  const header = typeof request.getHeader === "function" ? request.getHeader("host") : undefined;
  const authority = typeof header === "string" && header !== "" ? header : typeof host === "string" ? host : null;
  if (authority === null) return null;
  return { method, origin: `${protocol}//${authority}`, path };
}

export interface RequestLogSources {
  subscribe(channel: string, handler: (message: unknown) => void): void;
  onCompleted(listener: (details: ChromiumRequestDetails) => void): void;
  onErrorOccurred(listener: (details: ChromiumRequestDetails) => void): void;
}

interface LogOptions {
  write: (entry: RequestLogEntry) => void;
  now?: () => Date;
}

function emitter(options: LogOptions): (entry: RequestLogEntry | null) => void {
  return (entry) => {
    if (entry !== null) options.write(entry);
  };
}

export function subscribeNodeRequests(options: LogOptions & { sources: Pick<RequestLogSources, "subscribe"> }): void {
  const now = options.now ?? (() => new Date());
  const emit = emitter(options);
  options.sources.subscribe("undici:request:create", (message) => {
    const parts = partsFromUndiciMessage(message);
    if (parts !== null) emit(entryFromNode(parts, "undici", now()));
  });
  options.sources.subscribe("http.client.request.start", (message) => {
    const parts = partsFromHttpMessage(message);
    if (parts !== null) emit(entryFromNode(parts, "node-http", now()));
  });
}

export function subscribeChromiumRequests(
  options: LogOptions & { chromium: Pick<RequestLogSources, "onCompleted" | "onErrorOccurred"> },
): void {
  const now = options.now ?? (() => new Date());
  const emit = emitter(options);
  options.chromium.onCompleted((details) => emit(entryFromChromium(details, now())));
  options.chromium.onErrorOccurred((details) => emit(entryFromChromium(details, now())));
}

export function formatHeader(now: Date, pid: number): string {
  return `${JSON.stringify({ type: "request-log", marker: REQUEST_LOG_MODULE_MARKER, startedAt: now.toISOString(), pid })}\n`;
}

export function formatEntry(entry: RequestLogEntry): string {
  return `${JSON.stringify(entry)}\n`;
}
