import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { authorityIsPlain, INVALID_HOST, isValidHost, safeHost } from "./request-host";

export const REQUEST_LOG_MODULE_MARKER = "e6-request-log-module";

export type RequestInitiator = "main" | "renderer";
export type RequestVia = "chromium" | "node-http" | "undici";

export interface RequestLogEntry {
  at: string;
  method: string;
  host: string;
  path?: string;
  initiator: RequestInitiator;
  via: RequestVia;
  ip?: string;
  status?: number;
  error?: string;
}

const LOGGED_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);
export const ALLOWED_ROUTES: ReadonlySet<string> = new Set([
  "/health/live",
  "/health/ready",
  "/v1/models",
  "/v1/signal",
  "/v1/feedback",
  "/v1/feedback/similar",
  "/v1/marketplace/agents/",
  "/v2/hosting/servers/",
  "/track",
  "/api/track",
  "/cli/stable",
  "/cli/current/manifest.json",
  "/muse-code/channels/muse-stable",
  "/lookaside/muse/download/",
  "/agentclientprotocol/registry/main/cursor/agent.json",
  "/nightly-labs/openbot/main/provider-runtime-blocklist.json",
  "/registry/v1/latest/registry.json",
]);

export function allowedRoute(pathname: string): string | undefined {
  return ALLOWED_ROUTES.has(pathname) ? pathname : undefined;
}

export interface RedactedTarget {
  host: string;
  path?: string;
}

const NETWORK_URL = /^\s*(?:https?|wss?):/iu;

export function redactTarget(rawUrl: string): RedactedTarget | null {
  if (!NETWORK_URL.test(rawUrl)) return null;
  if (!authorityIsPlain(rawUrl)) return { host: INVALID_HOST };
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!LOGGED_PROTOCOLS.has(url.protocol)) return null;
  const host = safeHost(rawUrl, url.hostname, url.port);
  const path = host === INVALID_HOST ? undefined : allowedRoute(url.pathname);
  return { host, ...(path === undefined ? {} : { path }) };
}

export interface ChromiumRequestDetails {
  url: string;
  method: string;
  webContentsId?: number;
  webContents?: unknown;
  statusCode?: number;
  ip?: string;
  error?: string;
}

export function classifyInitiator(
  details: Pick<ChromiumRequestDetails, "webContentsId" | "webContents">,
): RequestInitiator {
  return details.webContents != null || details.webContentsId !== undefined ? "renderer" : "main";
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
    ...(target.path === undefined ? {} : { path: target.path }),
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

const ABSOLUTE_FORM = /^[a-z][a-z0-9+.-]*:\/\//iu;
const AUTHORITY_FORM = /^(?:[a-z0-9.-]+|\[[0-9a-f:]+\]):\d{1,5}$/u;
const INVALID_TARGET: RedactedTarget = { host: INVALID_HOST };

const ORIGIN_ONLY = /^(https?|wss?):\/\/([^/?#@\s\\]+)$/iu;

function checkedOrigin(origin: string): string | null {
  const match = ORIGIN_ONLY.exec(origin);
  if (match === null) return null;
  const authority = (match[2] ?? "").replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
  return isValidHost(authority) ? `${(match[1] ?? "").toLowerCase()}://${authority}` : null;
}

function nodeTarget(parts: NodeRequestParts): RedactedTarget | null {
  const method = parts.method.toUpperCase();
  if (method === "CONNECT") {
    return AUTHORITY_FORM.test(parts.path) && isValidHost(parts.path) ? { host: parts.path } : INVALID_TARGET;
  }
  if (ABSOLUTE_FORM.test(parts.path)) return redactTarget(parts.path);
  const isOriginForm = parts.path.startsWith("/");
  const isAsterisk = parts.path === "*" && method === "OPTIONS";
  if (!isOriginForm && !isAsterisk) return INVALID_TARGET;
  if (!NETWORK_URL.test(parts.origin)) return null;
  const origin = checkedOrigin(parts.origin);
  if (origin === null) return INVALID_TARGET;
  const base = redactTarget(`${origin}/`);
  if (base === null || base.host === INVALID_HOST) return base;
  if (isAsterisk) return { host: base.host };
  return redactTarget(`${origin}${parts.path}`) ?? { host: base.host };
}

export function entryFromNode(parts: NodeRequestParts, via: "node-http" | "undici", now: Date): RequestLogEntry | null {
  const target = nodeTarget(parts);
  if (target === null) return null;
  return {
    at: now.toISOString(),
    method: parts.method.toUpperCase(),
    host: target.host,
    ...(target.path === undefined ? {} : { path: target.path }),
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
