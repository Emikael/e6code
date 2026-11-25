import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { authorityIsPlain, authorityWithoutTerminalDot, INVALID_HOST, isValidHost, safeHost } from "./request-host";

export const REQUEST_LOG_MODULE_MARKER = "e6-request-log-module";

export type RequestInitiator = "main" | "renderer";
export type RequestVia = "chromium" | "node-http" | "undici";

export interface RequestLogEntry {
  at: string;
  method: string;
  host: string;
  path?: string;
  /**
   * When a Chromium request started, set when its attempt record and its completion were joined: `at` is then when it
   * completed.
   */
  startedAt?: string;
  /**
   * `sent` marks the attempt record that is written when a Chromium request's headers are sent. A request that never
   * completes (a stalled image, an aborted page) leaves only this record. The completion of the same request is
   * written later under the same session and id, and the report joins the two.
   */
  phase?: "sent";
  initiator: RequestInitiator;
  via: RequestVia;
  /** The remote address and port of the connection that carried the request, like Chromium's `ip`. Nothing else. */
  ip?: string;
  port?: number;
  /**
   * Set on a main-process entry, which is written before its connection exists. The peer record of the same session
   * and id, written when the connection is known, carries the address and port; the report joins them. The session is
   * a random id of the producer (the app, or a local child server that writes to the same file); the ids count from 1
   * in each, so the id alone is not a key.
   */
  session?: string;
  id?: number;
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
  id?: number;
  /** Milliseconds since the epoch of the event (Chromium's own clock reading). */
  timestamp?: number;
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

/** The attempt record of a Chromium request: what is known when its headers are sent, redacted like every entry. */
export function attemptFromChromium(details: ChromiumRequestDetails, now: Date): RequestLogEntry | null {
  const { url, method, webContentsId, webContents } = details;
  const entry = entryFromChromium(
    {
      url,
      method,
      ...(webContentsId === undefined ? {} : { webContentsId }),
      ...(webContents == null ? {} : { webContents }),
    },
    details.timestamp === undefined ? now : new Date(details.timestamp),
  );
  return entry === null ? null : { ...entry, phase: "sent" };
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
  const authority = authorityWithoutTerminalDot((match[2] ?? "").replace(/[A-Z]/gu, (letter) => letter.toLowerCase()));
  return isValidHost(authority) ? `${(match[1] ?? "").toLowerCase()}://${authority}` : null;
}

function nodeTarget(parts: NodeRequestParts): RedactedTarget | null {
  const method = parts.method.toUpperCase();
  if (method === "CONNECT") {
    const authority = authorityWithoutTerminalDot(parts.path);
    return AUTHORITY_FORM.test(parts.path) && isValidHost(authority) ? { host: authority } : INVALID_TARGET;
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

/** The address and port of the connection that carried the main-process request with this id. */
export interface PeerRecord extends RemotePeer {
  type: "peer";
  session: string;
  id: number;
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

export interface NodeLogOptions extends LogOptions {
  writePeer: (peer: PeerRecord) => void;
  /** The producer's session id; a random one is made when it is not given. */
  session?: string;
}

/**
 * A main-process request is written when it is created, redacted like every other entry, so a request that never
 * connects, or a process that is stopped by a signal, still leaves its attempt in the log. The connection is not known
 * yet, so it is written separately, once, under the entry's id, when the socket has an address. Nothing is held back,
 * no timer runs, and the observer adds no listener for an error, close or timeout to a request, so what the
 * application sees does not change (an error nobody handles still surfaces).
 */
export function subscribeNodeRequests(
  options: NodeLogOptions & { sources: Pick<RequestLogSources, "subscribe"> },
): void {
  const now = options.now ?? (() => new Date());
  const session = options.session ?? randomUUID();
  // Every request that was written keeps its entry here, settled or not: the creation and the start event of one
  // request must not make two attempts, and a request whose peer is written must not be announced again.
  const seen = new WeakMap<object, { id: number; settled: boolean }>();
  let nextId = 1;
  const begin = (request: object, entry: RequestLogEntry | null): void => {
    // A request announces itself at creation and again at start; the first one is the attempt.
    if (entry === null || seen.has(request)) return;
    const id = nextId;
    nextId += 1;
    seen.set(request, { id, settled: false });
    options.write({ ...entry, session, id });
  };
  // True once the request has its peer, now or before; false while its socket has no address.
  const connected = (request: object, socket: unknown): boolean => {
    const known = seen.get(request);
    if (known === undefined) return false;
    if (known.settled) return true;
    const peer = peerOf(socket);
    if (peer === null) return false;
    known.settled = true;
    options.writePeer({ type: "peer", session, id: known.id, ...peer });
    return true;
  };
  options.sources.subscribe("undici:request:create", (message) => {
    const parts = partsFromUndiciMessage(message);
    if (parts !== null && isDynamicRecord(message) && isDynamicRecord(message.request)) {
      begin(message.request, entryFromNode(parts, "undici", now()));
    }
  });
  options.sources.subscribe("undici:client:sendHeaders", (message) => {
    if (isDynamicRecord(message) && isDynamicRecord(message.request)) connected(message.request, message.socket);
  });
  // At creation the request has its host, path and method but no socket, and a request that is destroyed or aborted
  // before it gets one never reaches the start event. So the attempt is written at creation; start is kept for a
  // runtime that does not publish the creation event.
  const onNodeRequest = (message: unknown): void => {
    const parts = partsFromHttpMessage(message);
    if (parts === null || !isDynamicRecord(message) || !isDynamicRecord(message.request)) return;
    const request = message.request;
    const first = !seen.has(request);
    begin(request, entryFromNode(parts, "node-http", now()));
    if (!first) {
      // The start event comes with a socket that was assigned meanwhile.
      if (request.socket !== undefined && request.socket !== null) settleSocket(request, request.socket);
      return;
    }
    if (request.socket !== undefined && request.socket !== null) settleSocket(request, request.socket);
    if (isEventSource(request)) request.once("socket", (socket: unknown) => settleSocket(request, socket));
  };
  // The socket may already be assigned, or arrive later; it may still be connecting.
  const settleSocket = (request: object, socket: unknown): void => {
    if (connected(request, socket) || !isEventSource(socket)) return;
    socket.once("connect", () => void connected(request, socket));
  };
  options.sources.subscribe("http.client.request.created", onNodeRequest);
  options.sources.subscribe("http.client.request.start", onNodeRequest);
}

export function subscribeChromiumRequests(
  options: LogOptions & {
    chromium: Pick<RequestLogSources, "onCompleted" | "onErrorOccurred"> & {
      /** A non-blocking observer that fires when a request's headers are sent, which is when it starts. */
      onSendHeaders?: (listener: (details: ChromiumRequestDetails) => void) => void;
    };
    /** The producer's session id; a random one is made when it is not given. */
    session?: string;
  },
): void {
  const now = options.now ?? (() => new Date());
  const session = options.session ?? randomUUID();
  const emit = emitter(options);
  const keyed = (entry: RequestLogEntry | null, id: number | undefined): RequestLogEntry | null =>
    entry === null || id === undefined ? entry : { ...entry, session, id };
  // The attempt is written when the headers are sent, so a request that never completes still leaves its record.
  options.chromium.onSendHeaders?.((details) => {
    if (details.id !== undefined) emit(keyed(attemptFromChromium(details, now()), details.id));
  });
  options.chromium.onCompleted((details) => emit(keyed(entryFromChromium(details, now()), details.id)));
  options.chromium.onErrorOccurred((details) => emit(keyed(entryFromChromium(details, now()), details.id)));
}

export function formatHeader(now: Date, pid: number): string {
  return `${JSON.stringify({ type: "request-log", marker: REQUEST_LOG_MODULE_MARKER, startedAt: now.toISOString(), pid })}\n`;
}

export function formatEntry(entry: RequestLogEntry): string {
  return `${JSON.stringify(entry)}\n`;
}

export function formatPeer(peer: PeerRecord): string {
  return `${JSON.stringify(peer)}\n`;
}
