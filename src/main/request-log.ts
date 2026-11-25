import { isIP } from "node:net";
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
  /** The remote address and port of the connection that carried the request, like Chromium's `ip`. Nothing else. */
  ip?: string;
  port?: number;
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
const INVALID_TARGET: RedactedTarget = { host: INVALID_HOST };

export function redactTarget(rawUrl: string): RedactedTarget | null {
  if (!NETWORK_URL.test(rawUrl)) return null;
  if (!authorityIsPlain(rawUrl)) return INVALID_TARGET;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return INVALID_TARGET;
  }
  if (!LOGGED_PROTOCOLS.has(url.protocol)) return INVALID_TARGET;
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
  if (!NETWORK_URL.test(parts.origin)) return null;
  if (ABSOLUTE_FORM.test(parts.path)) return redactTarget(parts.path) ?? INVALID_TARGET;
  const isOriginForm = parts.path.startsWith("/");
  const isAsterisk = parts.path === "*" && method === "OPTIONS";
  if (!isOriginForm && !isAsterisk) return INVALID_TARGET;
  const origin = checkedOrigin(parts.origin);
  if (origin === null) return INVALID_TARGET;
  const base = redactTarget(`${origin}/`) ?? INVALID_TARGET;
  if (base.host === INVALID_HOST) return INVALID_TARGET;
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
  const authority = typeof header === "string" && header !== "" ? header : typeof host === "string" ? host : "";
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

export interface RemotePeer {
  ip: string;
  port: number;
}

/** The remote address and port of a connected socket, or null while it has none or reports something invalid. */
export function peerOf(socket: unknown): RemotePeer | null {
  if (!isDynamicRecord(socket)) return null;
  const { remoteAddress, remotePort } = socket;
  if (typeof remoteAddress !== "string" || isIP(remoteAddress) === 0) return null;
  if (typeof remotePort !== "number" || !Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65_535) {
    return null;
  }
  return { ip: remoteAddress, port: remotePort };
}

interface EventSource {
  once(event: string, listener: (...args: unknown[]) => void): unknown;
}

function isEventSource(value: unknown): value is EventSource {
  return isDynamicRecord(value) && typeof value.once === "function";
}

export const PENDING_ENTRY_MS = 15_000;

export interface NodeLogOptions extends LogOptions {
  /** How long an entry waits for its connection before it is written without an address. */
  holdMs?: number;
  /** Starts a timer and returns its cancel function; the default is an unref'd setTimeout. */
  schedule?: (run: () => void, afterMs: number) => () => void;
}

function defaultSchedule(run: () => void, afterMs: number): () => void {
  const timer = setTimeout(run, afterMs);
  timer.unref();
  return () => clearTimeout(timer);
}

/**
 * A request is logged when its connection is known, so the entry can carry the remote address and port. It is
 * written without them when the request fails first, when no connection shows up within `holdMs`, or when the
 * process exits, so an attempted contact is never lost.
 */
class PendingRequests {
  readonly #pending = new Map<object, { entry: RequestLogEntry; cancel: () => void }>();
  readonly #write: (entry: RequestLogEntry) => void;
  readonly #schedule: (run: () => void, afterMs: number) => () => void;
  readonly #holdMs: number;

  constructor(options: NodeLogOptions) {
    this.#write = options.write;
    this.#schedule = options.schedule ?? defaultSchedule;
    this.#holdMs = options.holdMs ?? PENDING_ENTRY_MS;
  }

  hold(key: object, entry: RequestLogEntry): void {
    this.settle(key, null);
    const cancel = this.#schedule(() => this.settle(key, null), this.#holdMs);
    this.#pending.set(key, { entry, cancel });
  }

  settle(key: object, peer: RemotePeer | null): void {
    const held = this.#pending.get(key);
    if (held === undefined) return;
    this.#pending.delete(key);
    held.cancel();
    this.#write(peer === null ? held.entry : { ...held.entry, ip: peer.ip, port: peer.port });
  }

  settleAll(): void {
    for (const key of [...this.#pending.keys()]) this.settle(key, null);
  }
}

export function subscribeNodeRequests(
  options: NodeLogOptions & { sources: Pick<RequestLogSources, "subscribe"> & { onExit?: (run: () => void) => void } },
): void {
  const now = options.now ?? (() => new Date());
  const pending = new PendingRequests(options);
  options.sources.onExit?.(() => pending.settleAll());
  options.sources.subscribe("undici:request:create", (message) => {
    const parts = partsFromUndiciMessage(message);
    const entry = parts === null ? null : entryFromNode(parts, "undici", now());
    if (entry !== null && isDynamicRecord(message) && isDynamicRecord(message.request)) {
      pending.hold(message.request, entry);
    }
  });
  options.sources.subscribe("undici:client:sendHeaders", (message) => {
    if (isDynamicRecord(message) && isDynamicRecord(message.request)) {
      pending.settle(message.request, peerOf(message.socket));
    }
  });
  for (const channel of ["undici:request:error", "undici:request:headers"]) {
    options.sources.subscribe(channel, (message) => {
      if (isDynamicRecord(message) && isDynamicRecord(message.request)) pending.settle(message.request, null);
    });
  }
  options.sources.subscribe("http.client.request.start", (message) => {
    const parts = partsFromHttpMessage(message);
    const entry = parts === null ? null : entryFromNode(parts, "node-http", now());
    if (entry === null || !isDynamicRecord(message) || !isDynamicRecord(message.request)) return;
    const request = message.request;
    pending.hold(request, entry);
    if (!isEventSource(request)) return;
    // The socket may already be assigned when the start event is published, or arrive later; it may still be connecting.
    const settleWith = (socket: unknown) => {
      const peer = peerOf(socket);
      if (peer !== null) pending.settle(request, peer);
      else if (isEventSource(socket)) socket.once("connect", () => pending.settle(request, peerOf(socket)));
    };
    if (request.socket !== undefined && request.socket !== null) settleWith(request.socket);
    request.once("socket", settleWith);
    request.once("error", () => pending.settle(request, null));
    request.once("close", () => pending.settle(request, null));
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
