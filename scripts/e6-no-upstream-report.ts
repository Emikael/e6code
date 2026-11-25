import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { INVALID_HOST, isValidAddress, isValidHost } from "../src/main/request-host";
import { allowedRoute, type RequestLogEntry, redactTarget } from "../src/main/request-log";
import { CENTRAL_IPC_CHANNELS, IPC_CALL_LOG_FAILED, IPC_CALL_LOG_HEADER } from "../src/main/request-log-config";
import { GIT_COMMIT, GIT_UNTRACKED_LIMIT, type GitState, UNKNOWN_GIT_STATE } from "./e6-git-state";
import type { OpenFileHit } from "./e6-isolation-sampler";
import { redactDiagnostic } from "./e6-isolation-verdicts";
import { isRunId } from "./e6-run-files";

const BENIGN_ERRORS = new Set(["net::OK", "net::ERR_WS_UPGRADE"]);

export interface ParsedRequestLog {
  header: { marker: string; startedAt: string; pid: number } | null;
  entries: RequestLogEntry[];
  skippedLines: number;
  droppedEntries: number;
  invalidHosts: number;
}

const SAVED_UNTRACKED = /^[A-Za-z0-9._-][A-Za-z0-9._/-]{0,119}$/u;

function readGitState(value: unknown): GitState {
  const item = rawObject(value);
  if (typeof item.commit !== "string" || !GIT_COMMIT.test(item.commit)) return { ...UNKNOWN_GIT_STATE };
  const untracked = rawArray(item.untracked).flatMap((name) =>
    typeof name === "string" && SAVED_UNTRACKED.test(name) ? [name] : [],
  );
  return {
    commit: item.commit,
    clean: item.clean === true,
    trackedChanges: count(item.trackedChanges),
    untracked: untracked.slice(0, GIT_UNTRACKED_LIMIT),
  };
}

const LOGGED_SESSION = /^[0-9a-f-]{36}$/u;

function isLoggedSession(value: unknown): value is string {
  return typeof value === "string" && LOGGED_SESSION.test(value);
}

const LOGGED_METHOD = /^[A-Z]{3,10}$/u;
const LOGGED_ERROR = /^(?:net::[A-Z0-9_]{1,60}|error)$/u;
const LOGGED_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;

export function isLoggedHost(value: string): boolean {
  return value === INVALID_HOST || isValidHost(value);
}

export function isLoggedAddress(value: string): boolean {
  return isValidAddress(value);
}

function entryFields(value: DynamicRecord): { entry: RequestLogEntry | null; valid: boolean } {
  if (
    typeof value.at !== "string" ||
    typeof value.method !== "string" ||
    typeof value.host !== "string" ||
    !isInitiator(value.initiator) ||
    !isVia(value.via)
  ) {
    return { entry: null, valid: false };
  }
  const path = typeof value.path === "string" ? allowedRoute(value.path) : undefined;
  const startedAt =
    typeof value.startedAt === "string" && LOGGED_TIME.test(value.startedAt) ? value.startedAt : undefined;
  const ip = typeof value.ip === "string" ? value.ip : undefined;
  const port = typeof value.port === "number" ? value.port : undefined;
  const id = typeof value.id === "number" && Number.isInteger(value.id) && value.id >= 1 ? value.id : undefined;
  const session = isLoggedSession(value.session) ? value.session : undefined;
  const sessionBad = value.session !== undefined && session === undefined;
  const phase = value.phase === "sent" ? "sent" : undefined;
  const phaseBad = value.phase !== undefined && phase === undefined;
  const error = typeof value.error === "string" && !BENIGN_ERRORS.has(value.error) ? value.error : undefined;
  const status = typeof value.status === "number" ? value.status : undefined;
  const bad =
    !LOGGED_TIME.test(value.at) ||
    !LOGGED_METHOD.test(value.method) ||
    !isLoggedHost(value.host) ||
    (ip !== undefined && !isLoggedAddress(ip)) ||
    (port !== undefined && !(Number.isInteger(port) && port >= 1 && port <= 65_535)) ||
    (port !== undefined && ip === undefined) ||
    sessionBad ||
    phaseBad ||
    (error !== undefined && !LOGGED_ERROR.test(error)) ||
    (status !== undefined && !(Number.isInteger(status) && status >= 100 && status <= 599));
  if (bad) return { entry: null, valid: true };
  return {
    valid: true,
    entry: {
      at: value.at,
      ...(startedAt === undefined ? {} : { startedAt }),
      method: value.method,
      host: value.host,
      ...(path === undefined ? {} : { path }),
      initiator: value.initiator,
      via: value.via,
      ...(ip === undefined ? {} : { ip }),
      ...(port === undefined ? {} : { port }),
      ...(session === undefined ? {} : { session }),
      ...(id === undefined ? {} : { id }),
      ...(status === undefined ? {} : { status }),
      ...(error === undefined ? {} : { error }),
      ...(phase === undefined ? {} : { phase }),
    },
  };
}

function isInitiator(value: unknown): value is RequestLogEntry["initiator"] {
  return value === "main" || value === "renderer";
}

function isVia(value: unknown): value is RequestLogEntry["via"] {
  return value === "chromium" || value === "node-http" || value === "undici";
}

export function parseRequestLog(text: string): ParsedRequestLog {
  const entries: RequestLogEntry[] = [];
  const peers = new Map<string, { ip: string; port: number }>();
  let header: ParsedRequestLog["header"] = null;
  let skippedLines = 0;
  let droppedEntries = 0;
  let invalidHosts = 0;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      skippedLines += 1;
      continue;
    }
    if (!isDynamicRecord(value)) {
      skippedLines += 1;
      continue;
    }
    if (value.type === "request-log") {
      if (typeof value.marker === "string" && typeof value.startedAt === "string" && typeof value.pid === "number") {
        header = { marker: value.marker, startedAt: value.startedAt, pid: value.pid };
      }
      continue;
    }
    if (value.type === "peer") {
      const { session, id, ip, port } = value;
      if (
        isLoggedSession(session) &&
        typeof id === "number" &&
        Number.isInteger(id) &&
        id >= 1 &&
        typeof ip === "string" &&
        isLoggedAddress(ip) &&
        typeof port === "number" &&
        Number.isInteger(port) &&
        port >= 1 &&
        port <= 65_535
      ) {
        peers.set(`${session}|${id}`, { ip, port });
      } else {
        skippedLines += 1;
      }
      continue;
    }
    const parsed = entryFields(value);
    if (!parsed.valid) skippedLines += 1;
    else if (parsed.entry === null) droppedEntries += 1;
    else {
      entries.push(parsed.entry);
      if (parsed.entry.host === INVALID_HOST) invalidHosts += 1;
    }
  }
  // A main-process entry is written before its connection exists; its peer record, of the same id, gives the address.
  const withPeers = entries.map((entry) => {
    const peer =
      entry.id === undefined || entry.session === undefined ? undefined : peers.get(`${entry.session}|${entry.id}`);
    return peer === undefined || entry.ip !== undefined ? entry : { ...entry, ip: peer.ip, port: peer.port };
  });
  const joined = joinAttempts(withPeers);
  return { header, entries: joined, skippedLines, droppedEntries, invalidHosts };
}

/**
 * A Chromium request writes its attempt (`phase: "sent"`) when its headers are sent and its completion, or failure,
 * later; both carry the same session and id. They are one request: the completion takes the attempt's place and keeps
 * its start time. An attempt that was never completed stays as the request that it is, with no status. A completion
 * with no attempt (a request that failed before it was sent) stands alone. A redirect sends headers again under the same
 * id, so the completion joins the latest open attempt for its own host, method and route.
 */
function joinAttempts(entries: readonly RequestLogEntry[]): RequestLogEntry[] {
  const result: RequestLogEntry[] = [];
  const open = new Map<string, number[]>();
  for (const entry of entries) {
    if (entry.session === undefined || entry.id === undefined || entry.via !== "chromium") {
      result.push(entry);
      continue;
    }
    const key = `${entry.session}|${entry.id}`;
    if (entry.phase === "sent") {
      open.set(key, [...(open.get(key) ?? []), result.length]);
      result.push(entry);
      continue;
    }
    const candidates = open.get(key) ?? [];
    const position = candidates.findLast((index) => {
      const attempt = result[index];
      return attempt !== undefined && attempt.host === entry.host && attempt.method === entry.method;
    });
    const attempt = position === undefined ? undefined : result[position];
    if (position === undefined || attempt === undefined) {
      result.push(entry);
      continue;
    }
    open.set(
      key,
      candidates.filter((index) => index !== position),
    );
    const { phase: _sent, ...completed } = entry;
    // The completion's details can lack the window that made the attempt a renderer request: renderer wins.
    const initiator = attempt.initiator === "renderer" || completed.initiator === "renderer" ? "renderer" : "main";
    result[position] = { ...completed, initiator, startedAt: attempt.at };
  }
  return result;
}

export interface HostSummary {
  host: string;
  requests: number;
  failed: number;
  methods: string[];
  initiators: string[];
  via: string[];
  ips: string[];
  samplePaths: string[];
}

const SAMPLE_PATHS = 5;

export function summarizeHosts(entries: readonly RequestLogEntry[]): HostSummary[] {
  const groups = new Map<string, RequestLogEntry[]>();
  for (const entry of entries) groups.set(entry.host, [...(groups.get(entry.host) ?? []), entry]);
  const unique = (values: readonly string[]) => [...new Set(values)].sort();
  return [...groups.entries()]
    .map(([host, items]) => {
      const pathCounts = new Map<string, number>();
      for (const item of items) {
        if (item.path !== undefined) pathCounts.set(item.path, (pathCounts.get(item.path) ?? 0) + 1);
      }
      const samplePaths = [...pathCounts.entries()]
        .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
        .slice(0, SAMPLE_PATHS)
        .map(([path]) => path);
      return {
        host,
        requests: items.length,
        failed: items.filter((item) => item.error !== undefined).length,
        methods: unique(items.map((item) => item.method)),
        initiators: unique(items.map((item) => item.initiator)),
        via: unique(items.map((item) => item.via)),
        ips: unique(items.flatMap((item) => (item.ip === undefined ? [] : [item.ip]))),
        samplePaths,
      };
    })
    .sort((left, right) => right.requests - left.requests || left.host.localeCompare(right.host));
}

export interface PeerInput {
  host: string;
  port: number;
  pids: number[];
  commands: string[];
  name: string | null;
}

export type PeerClass =
  | "in the request log"
  | "corroborated by DNS answers recorded during the run (not proof)"
  | "main-process request, not matched to an address"
  | "DNS resolver traffic"
  | "gap: Electron peer with no log entry"
  | "child process, not in the log by design";

export interface PeerCrossCheck extends PeerInput {
  classification: PeerClass;
  loggedHosts: string[];
}

function normalizeAddress(address: string): string {
  return address
    .replace(/^\[|\]$/gu, "")
    .replace(/^::ffff:/iu, "")
    .toLowerCase();
}

const ELECTRON_COMMAND = /^Electron(?: Helper.*)?$/u;

export type ResolvedHosts = Readonly<Record<string, readonly string[]>>;

const DEFAULT_PORTS: readonly number[] = [80, 443];

function splitHost(host: string): { name: string; ports: readonly number[] } {
  const match = /^(.*):(\d{1,5})$/u.exec(host);
  if (match === null || match[1] === undefined || (match[1].includes(":") && !match[1].endsWith("]"))) {
    return { name: host, ports: DEFAULT_PORTS };
  }
  return { name: match[1], ports: [Number(match[2])] };
}

function addTo<Key, Value>(map: Map<Key, Set<Value>>, key: Key, value: Value): void {
  map.set(key, new Set([...(map.get(key) ?? []), value]));
}

/**
 * An Electron peer is attributed only by an exact address and port. The log does not record the scheme, so a host
 * logged without a port stands for port 80 or 443; a host logged with a port stands for that port alone.
 */
export function crossCheckPeers(
  peers: readonly PeerInput[],
  entries: readonly RequestLogEntry[],
  resolved: ResolvedHosts = {},
): PeerCrossCheck[] {
  const hostsByAddressAndPort = new Map<string, Set<string>>();
  const hostsByLiteral = new Map<string, Set<string>>();
  const portsByName = new Map<string, Set<number>>();
  for (const entry of entries) {
    const { name, ports } = splitHost(entry.host);
    for (const port of ports) {
      addTo(portsByName, name, port);
      addTo(hostsByLiteral, `${normalizeAddress(name)}|${port}`, entry.host);
    }
    // A main-process request carries the port it really connected to; a Chromium entry stands for its host's ports.
    if (entry.ip !== undefined) {
      for (const port of entry.port === undefined ? ports : [entry.port]) {
        addTo(hostsByAddressAndPort, `${normalizeAddress(entry.ip)}|${port}`, entry.host);
      }
    }
  }
  const hostsByResolvedAddress = new Map<string, Set<string>>();
  for (const [host, addresses] of Object.entries(resolved)) {
    for (const address of addresses) {
      for (const port of portsByName.get(host) ?? []) {
        addTo(hostsByResolvedAddress, `${normalizeAddress(address)}|${port}`, host);
      }
    }
  }
  const nodeSideRequests = entries.some((entry) => entry.via !== "chromium");
  return peers.map((peer): PeerCrossCheck => {
    const electron = peer.commands.some((command) => ELECTRON_COMMAND.test(command));
    if (!electron) return { ...peer, classification: "child process, not in the log by design", loggedHosts: [] };
    const key = `${normalizeAddress(peer.host)}|${peer.port}`;
    const exact = [...(hostsByAddressAndPort.get(key) ?? [])].sort();
    if (exact.length > 0) return { ...peer, classification: "in the request log", loggedHosts: exact };
    const literal = [...(hostsByLiteral.get(key) ?? [])].sort();
    if (literal.length > 0) return { ...peer, classification: "in the request log", loggedHosts: literal };
    if (peer.port === 53) return { ...peer, classification: "DNS resolver traffic", loggedHosts: [] };
    const byLookup = [...(hostsByResolvedAddress.get(key) ?? [])].sort();
    if (byLookup.length > 0) {
      return {
        ...peer,
        classification: "corroborated by DNS answers recorded during the run (not proof)",
        loggedHosts: byLookup,
      };
    }
    if (peer.commands.includes("Electron") && nodeSideRequests) {
      return { ...peer, classification: "main-process request, not matched to an address", loggedHosts: [] };
    }
    return { ...peer, classification: "gap: Electron peer with no log entry", loggedHosts: [] };
  });
}

export function countClasses(peers: readonly PeerCrossCheck[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const peer of peers) counts[peer.classification] = (counts[peer.classification] ?? 0) + 1;
  return counts;
}

export interface Listener {
  pid: number;
  command: string;
  address: string;
  port: number;
  scope: "all interfaces" | "loopback" | "other address";
}

const SERVICE_HOST = /(?:^|\.)openbot\.(?:run|site)(?::\d+)?$|nightly-labs/u;
const APP_COMMAND = /^(?:electron|e6 code 2)/iu;
const UNATTRIBUTED_PEER = new Set([
  "gap: Electron peer with no log entry",
  "main-process request, not matched to an address",
]);

export function forbiddenHosts(hosts: readonly string[], options: { authApiPorts: readonly number[] }): string[] {
  const authApi = new RegExp(`^(?:127\\.0\\.0\\.1|localhost|\\[::1\\]):(?:${options.authApiPorts.join("|")})$`, "u");
  // A destination that could not be read is a destination that could not be cleared: it fails, it is not ignored.
  return hosts.filter(
    (host) =>
      host === INVALID_HOST || SERVICE_HOST.test(host) || (options.authApiPorts.length > 0 && authApi.test(host)),
  );
}

export function recordedAuthApiPort(
  records: readonly { supervisorPid: number; projectRoot: string; ports: readonly { name: string; port: number }[] }[],
  options: { projectRoot: string; owns: (supervisorPid: number) => boolean },
): number | null {
  const ports = new Set(
    records
      .filter((record) => record.projectRoot === options.projectRoot && options.owns(record.supervisorPid))
      .flatMap((record) => record.ports.filter((entry) => entry.name === "api").map((entry) => entry.port)),
  );
  const [only] = [...ports];
  return ports.size === 1 && only !== undefined ? only : null;
}

const MOUNT_CALLS = CENTRAL_IPC_CHANNELS;

export function centralIpcCalls(ipcLog: string | null): { ready: boolean; counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  if (ipcLog === null) return { ready: false, counts };
  const lines = ipcLog.split("\n").map((line) => line.trim());
  for (const line of lines) {
    const channel = MOUNT_CALLS.find((name) => name === line);
    if (channel !== undefined) counts[channel] = (counts[channel] ?? 0) + 1;
  }
  return { ready: lines.includes(IPC_CALL_LOG_HEADER), counts };
}

export function noCentralIpcVerdict(input: { mainLog: string | null; ipcLog: string | null }): {
  ok: boolean;
  detail: string;
} {
  if (input.mainLog === null) return { ok: false, detail: "The dev log could not be read." };
  if (input.mainLog.includes(IPC_CALL_LOG_FAILED)) {
    return { ok: false, detail: "The app could not write its IPC call log, so the invocations were not all counted." };
  }
  const calls = centralIpcCalls(input.ipcLog);
  if (!calls.ready) {
    return { ok: false, detail: "The app's IPC call log was not written, so the invocations could not be counted." };
  }
  const invoked = Object.entries(calls.counts).map(([channel, count]) => `${channel} x${count}`);
  const failed = mountCallErrors(input.mainLog);
  if (invoked.length > 0 || failed.length > 0) {
    return {
      ok: false,
      detail: `Central channels invoked: ${invoked.join(", ") || "none"}; failed in the main log: ${failed.join(", ") || "none"}.`,
    };
  }
  return {
    ok: true,
    detail:
      "hosted-servers:list, credits:get-state and auth:list-owner-transfers were invoked 0 times, and none failed.",
  };
}

export function mountCallErrors(mainLog: string): string[] {
  return MOUNT_CALLS.filter((channel) => mainLog.includes(`Error occurred in handler for '${channel}'`));
}

export function peerGaps(peers: readonly PeerCrossCheck[]): PeerCrossCheck[] {
  return peers.filter((peer) => UNATTRIBUTED_PEER.has(peer.classification));
}

export function appListenerVerdict(
  lsof: { status: number | null; failed: boolean; output: string },
  listeners: readonly Listener[],
): { ok: boolean; detail: string } {
  if (lsof.failed || lsof.status === null)
    return { ok: false, detail: "lsof did not run, so the app's listeners are unknown." };
  if (lsof.output.trim() === "")
    return { ok: false, detail: "lsof printed nothing, so the app's listeners are unknown." };
  if (lsof.status !== 0)
    return { ok: false, detail: `lsof exited with ${lsof.status}, so the listing may be partial.` };
  const mine = listeners.filter((item) => APP_COMMAND.test(item.command));
  if (mine.length === 0)
    return { ok: false, detail: "lsof showed no listening socket of the app itself, so nothing was checked." };
  const off = appListenersOffLoopback(listeners);
  if (off.length > 0) {
    return {
      ok: false,
      detail: `The app listens off loopback: ${off.map((item) => `${item.command} ${item.address}:${item.port}`).join(", ")}.`,
    };
  }
  return {
    ok: true,
    detail: `Every one of the ${mine.length} listening sockets of the app itself is on loopback. Sockets of the dev services are listed in the report.`,
  };
}

// Every listening socket of the run's own process tree, the dev services included, must be on loopback. The
// check is not limited to the app: a service that listens on all interfaces (the Auth API on 3100 and Signal
// on 3101 did, before stage 4b) is reachable from the local network.
export function devServiceListenerVerdict(
  lsof: { status: number | null; failed: boolean; output: string },
  listeners: readonly Listener[],
): { ok: boolean; detail: string } {
  if (lsof.failed || lsof.status === null)
    return { ok: false, detail: "lsof did not run, so the listeners of the dev services are unknown." };
  if (lsof.output.trim() === "")
    return { ok: false, detail: "lsof printed nothing, so the listeners of the dev services are unknown." };
  if (lsof.status !== 0)
    return { ok: false, detail: `lsof exited with ${lsof.status}, so the listing may be partial.` };
  const services = listeners.filter((item) => !APP_COMMAND.test(item.command));
  if (services.length === 0)
    return { ok: false, detail: "lsof showed no listening socket of a dev service, so nothing was checked." };
  const off = listeners.filter((item) => item.scope !== "loopback");
  if (off.length > 0) {
    return {
      ok: false,
      detail: `Listening off loopback: ${off.map((item) => `${item.command} ${item.address}:${item.port}`).join(", ")}.`,
    };
  }
  return {
    ok: true,
    detail: `All ${listeners.length} listening sockets of the run, ${services.length} of them of dev services, are on loopback.`,
  };
}

export function appListenersOffLoopback(listeners: readonly Listener[]): Listener[] {
  return listeners.filter((item) => APP_COMMAND.test(item.command) && item.scope !== "loopback");
}

export function parseListeners(lsofOutput: string): Listener[] {
  const found: Listener[] = [];
  let pid = 0;
  let command = "";
  for (const line of lsofOutput.split("\n")) {
    const tag = line.slice(0, 1);
    const value = line.slice(1);
    if (tag === "p") pid = Number(value);
    else if (tag === "c") command = value;
    else if (tag === "n") {
      const separator = value.lastIndexOf(":");
      if (separator < 0) continue;
      const address = value.slice(0, separator);
      const port = Number(value.slice(separator + 1));
      if (!Number.isInteger(port)) continue;
      const bare = normalizeAddress(address);
      const scope: Listener["scope"] =
        bare === "*" || bare === "0.0.0.0" || bare === "::"
          ? "all interfaces"
          : bare === "127.0.0.1" || bare === "::1" || bare === "localhost"
            ? "loopback"
            : "other address";
      found.push({ pid, command, address, port, scope });
    }
  }
  const seen = new Set<string>();
  return found.filter((listener) => {
    const key = `${listener.pid}|${listener.address}|${listener.port}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface RunStep {
  name: string;
  ok: boolean;
  detail: string;
}

export interface RunReport {
  /** The commit the run was on and whether its tracked files matched it, read when the run started. */
  git: GitState;
  startedAt: string | null;
  finishedAt: string | null;
  runId: string;
  runDirectory: string;
  worktree: string;
  outcome: "passed" | "failed" | "interrupted";
  passed: boolean;
  interrupted: { signal: string } | null;
  steps: RunStep[];
  ownership: {
    runnerPid: number | null;
    instancePid: number | null;
    descendantOfRunner: boolean;
    tokenSeenInPid: number | null;
  };
  setup: { state: string };
  requestLog: {
    path: string;
    headerSeen: boolean;
    entries: number;
    skippedLines: number;
    droppedEntries: number;
    invalidHosts: number;
    byInitiator: Record<string, number>;
    byVia: Record<string, number>;
    hosts: HostSummary[];
  };
  lsof: {
    forkProcesses: number;
    samples: number;
    pathsChecked: number;
    emptySamples: number;
    failedSamples: number;
    peers: PeerCrossCheck[];
    peerClasses: Record<string, number>;
    electronGaps: string[];
    openFilesUnderOpenBotRoots: OpenFileHit[];
    processes: Record<number, string>;
  };
  listeners: { all: Listener[]; allInterfaces: Listener[] };
  analytics: { sink: string; requests: number };
  environment: { overrides: Record<string, string>; freeKbBefore: number; freeKbAfter: number };
  stopError: string | null;
  collectError: string | null;
  survivors: { checked: number; pids: number[] };
  limits: string[];
  redactions: { invalidHostsInText: number };
}

const URL_IN_TEXT = /(?:https?|wss?):[\\/]*[^\s"'`<>]+/giu;
const ENCODED_URL_IN_TEXT = /(?:https?|wss?)%3A%2F%2F[^\s"'`<>]*/giu;

export interface RedactionTally {
  invalidHosts: number;
}

const MASKED_URL = /^(?:https?|wss?):\/\/\[invalid-host\](?:[/?#].*)?$/iu;

export function sanitizeUrl(url: string, tally?: RedactionTally): string {
  const cleaned = url.replace(/\\\//gu, "/");
  const protocol = /^(https?|wss?):/iu.exec(cleaned)?.[1]?.toLowerCase();
  if (protocol === undefined) return "[url]";
  if (MASKED_URL.test(cleaned)) return `${protocol}://${INVALID_HOST}`;
  const target = redactTarget(cleaned);
  if (target === null) return "[url]";
  if (target.host === INVALID_HOST) {
    if (tally !== undefined) tally.invalidHosts += 1;
    return `${protocol}://${INVALID_HOST}`;
  }
  return `${protocol}://${target.host}${target.path ?? ""}`;
}

export function sanitizeText(value: string, home: string, limit = 400, tally?: RedactionTally): string {
  return redactDiagnostic(
    value.replace(URL_IN_TEXT, (match) => sanitizeUrl(match, tally)).replace(ENCODED_URL_IN_TEXT, "[url]"),
    home,
    limit,
  );
}

const SAFE_OVERRIDES: ReadonlyMap<string, (value: string) => boolean> = new Map([
  ["OPENBOT_DEV_STRIPE_API_BASE", isLocalValue],
  ["OPENBOT_ANALYTICS_CAPTURE_URL", isLocalValue],
]);
const LOCAL_URL = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/u;
const PORT = /^\d{1,5}$/u;

function isLocalValue(value: string): boolean {
  return LOCAL_URL.test(value) || (PORT.test(value) && Number(value) <= 65535) || value === "true" || value === "false";
}

export function safeOverrides(overrides: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(overrides).filter(([key, value]) => SAFE_OVERRIDES.get(key)?.(value) === true),
  );
}

export function serializeReport(report: RunReport, home: string): string {
  const tally = { invalidHosts: 0 };
  JSON.stringify(report, (_key, value: unknown) =>
    typeof value === "string" ? sanitizeText(value, home, 400, tally) : value,
  );
  const fresh = { invalidHosts: 0 };
  return `${JSON.stringify(
    { ...report, redactions: { invalidHostsInText: report.redactions.invalidHostsInText + tally.invalidHosts } },
    (_key, value: unknown) => (typeof value === "string" ? sanitizeText(value, home, 400, fresh) : value),
    2,
  )}\n`;
}

/**
 * The text of a diagnostic file of a run (dev-stop.json, listeners.json): the same home-relative paths as the report,
 * and nothing else changed, so that line breaks and the whole output stay readable.
 */
export function serializeDiagnosticFile<Value extends object>(value: Value, home: string): string {
  return JSON.stringify(
    value,
    (_key, item: unknown) => (typeof item === "string" && home !== "" ? item.split(home).join("~") : item),
    2,
  );
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;
const ADDRESS = /^[0-9a-f:.]{2,45}$/iu;
const STEP_NAME = /^[a-z][a-z0-9-]{0,39}$/u;
const METHOD = /^[A-Z]{3,10}$/u;
const SIGNALS = new Set(["SIGINT", "SIGTERM"]);

function rawObject(value: unknown): DynamicRecord {
  return isDynamicRecord(value) ? value : {};
}

function rawArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function pidOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function isoOrNull(value: unknown): string | null {
  return typeof value === "string" && ISO_TIME.test(value) ? value : null;
}

function readScope(value: unknown): Listener["scope"] | null {
  return value === "all interfaces" || value === "loopback" || value === "other address" ? value : null;
}

function readOutcome(value: unknown): RunReport["outcome"] {
  return value === "passed" || value === "interrupted" ? value : "failed";
}

function counts(value: unknown, home: string, tally: RedactionTally): Record<string, number> {
  return Object.fromEntries(
    Object.entries(rawObject(value)).flatMap(([key, amount]) =>
      typeof amount === "number" && Number.isFinite(amount) ? [[sanitizeText(key, home, 80, tally), amount]] : [],
    ),
  );
}

export function sanitizeSavedReport(raw: unknown, home: string): RunReport {
  const input = rawObject(raw);
  const tally: RedactionTally = { invalidHosts: count(rawObject(input.redactions).invalidHostsInText) };
  const text = (value: unknown, limit = 400): string =>
    typeof value === "string" ? sanitizeText(value, home, limit, tally) : "";
  const textOrNull = (value: unknown): string | null =>
    typeof value === "string" ? sanitizeText(value, home, 400, tally) : null;
  const ownership = rawObject(input.ownership);
  const requestLog = rawObject(input.requestLog);
  const lsof = rawObject(input.lsof);
  const listeners = rawObject(input.listeners);
  const analytics = rawObject(input.analytics);
  const environment = rawObject(input.environment);
  const survivors = rawObject(input.survivors);
  const interrupted = rawObject(input.interrupted);
  const readListener = (value: unknown): Listener[] => {
    const item = rawObject(value);
    const scope = readScope(item.scope);
    if (
      typeof item.address !== "string" ||
      !ADDRESS.test(item.address.replace(/^\[|\]$|^\*$/gu, "0")) ||
      scope === null
    )
      return [];
    const port = pidOrNull(item.port);
    const pid = pidOrNull(item.pid);
    if (port === null || pid === null) return [];
    return [{ pid, command: text(item.command, 80), address: item.address, port, scope }];
  };
  return {
    startedAt: isoOrNull(input.startedAt),
    finishedAt: isoOrNull(input.finishedAt),
    runId: typeof input.runId === "string" && isRunId(input.runId) ? input.runId : "unknown",
    runDirectory: text(input.runDirectory),
    git: readGitState(input.git),
    worktree: text(input.worktree),
    outcome: readOutcome(input.outcome),
    passed: input.passed === true,
    interrupted:
      typeof interrupted.signal === "string" && SIGNALS.has(interrupted.signal) ? { signal: interrupted.signal } : null,
    steps: rawArray(input.steps).flatMap((value) => {
      const item = rawObject(value);
      return typeof item.name === "string" && STEP_NAME.test(item.name)
        ? [{ name: item.name, ok: item.ok === true, detail: text(item.detail) }]
        : [];
    }),
    ownership: {
      runnerPid: pidOrNull(ownership.runnerPid),
      instancePid: pidOrNull(ownership.instancePid),
      descendantOfRunner: ownership.descendantOfRunner === true,
      tokenSeenInPid: pidOrNull(ownership.tokenSeenInPid),
    },
    setup: { state: text(rawObject(input.setup).state) },
    requestLog: {
      path: "requests.jsonl",
      headerSeen: requestLog.headerSeen === true,
      entries: count(requestLog.entries),
      skippedLines: count(requestLog.skippedLines),
      droppedEntries: count(requestLog.droppedEntries),
      invalidHosts: count(requestLog.invalidHosts),
      byInitiator: counts(requestLog.byInitiator, home, tally),
      byVia: counts(requestLog.byVia, home, tally),
      hosts: rawArray(requestLog.hosts).flatMap((value): HostSummary[] => {
        const item = rawObject(value);
        if (typeof item.host !== "string" || !isLoggedHost(item.host)) return [];
        const strings = (list: unknown, accept: (entry: string) => boolean) =>
          rawArray(list).flatMap((entry) => (typeof entry === "string" && accept(entry) ? [entry] : []));
        return [
          {
            host: item.host.toLowerCase(),
            requests: count(item.requests),
            failed: count(item.failed),
            methods: strings(item.methods, (entry) => METHOD.test(entry)),
            initiators: strings(item.initiators, (entry) => entry === "main" || entry === "renderer"),
            via: strings(item.via, (entry) => ["chromium", "node-http", "undici"].includes(entry)),
            ips: strings(item.ips, (entry) => ADDRESS.test(entry)),
            samplePaths: strings(item.samplePaths, (entry) => allowedRoute(entry) !== undefined),
          },
        ];
      }),
    },
    lsof: {
      forkProcesses: count(lsof.forkProcesses),
      samples: count(lsof.samples),
      pathsChecked: count(lsof.pathsChecked),
      emptySamples: count(lsof.emptySamples),
      failedSamples: count(lsof.failedSamples),
      peers: rawArray(lsof.peers).flatMap((value): PeerCrossCheck[] => {
        const item = rawObject(value);
        const port = pidOrNull(item.port);
        if (typeof item.host !== "string" || !ADDRESS.test(item.host) || port === null) return [];
        return [
          {
            host: item.host,
            port,
            pids: rawArray(item.pids).flatMap((pid) => (pidOrNull(pid) === null ? [] : [Number(pid)])),
            commands: rawArray(item.commands).flatMap((command) =>
              typeof command === "string" ? [text(command, 80)] : [],
            ),
            name: typeof item.name === "string" && isValidHost(item.name) ? item.name : null,
            classification: "child process, not in the log by design",
            loggedHosts: [],
          },
        ];
      }),
      peerClasses: counts(lsof.peerClasses, home, tally),
      electronGaps: rawArray(lsof.electronGaps).flatMap((entry) =>
        typeof entry === "string" ? [text(entry, 120)] : [],
      ),
      openFilesUnderOpenBotRoots: rawArray(lsof.openFilesUnderOpenBotRoots).flatMap((value): OpenFileHit[] => {
        const item = rawObject(value);
        const pid = pidOrNull(item.pid);
        return typeof item.path === "string" && pid !== null
          ? [
              {
                path: text(item.path),
                pid,
                command: text(item.command, 120),
                firstSeen: isoOrNull(item.firstSeen) ?? "",
              },
            ]
          : [];
      }),
      processes: Object.fromEntries(
        Object.entries(rawObject(lsof.processes)).flatMap(([pid, command]) =>
          /^\d+$/u.test(pid) && typeof command === "string" ? [[Number(pid), text(command, 120)]] : [],
        ),
      ),
    },
    listeners: {
      all: rawArray(listeners.all).flatMap(readListener),
      allInterfaces: rawArray(listeners.allInterfaces).flatMap(readListener),
    },
    analytics: { sink: text(analytics.sink, 120), requests: count(analytics.requests) },
    environment: {
      overrides: safeOverrides(
        Object.fromEntries(
          Object.entries(rawObject(environment.overrides)).flatMap(([key, value]) =>
            typeof value === "string" ? [[key, value]] : [],
          ),
        ),
      ),
      freeKbBefore: count(environment.freeKbBefore),
      freeKbAfter: count(environment.freeKbAfter),
    },
    stopError: textOrNull(input.stopError),
    collectError: textOrNull(input.collectError),
    survivors: {
      checked: count(survivors.checked),
      pids: rawArray(survivors.pids).flatMap((pid) => (pidOrNull(pid) === null ? [] : [Number(pid)])),
    },
    limits: rawArray(input.limits)
      .flatMap((entry) => (typeof entry === "string" ? [text(entry, 600)] : []))
      .slice(0, 20),
    redactions: { invalidHostsInText: tally.invalidHosts },
  };
}

export function reanalyze(report: RunReport, logText: string, resolved: ResolvedHosts = {}): RunReport {
  const parsed = parseRequestLog(logText);
  const peers = crossCheckPeers(report.lsof.peers, parsed.entries, resolved);
  return {
    ...report,
    requestLog: {
      ...report.requestLog,
      path: "requests.jsonl",
      headerSeen: parsed.header !== null,
      entries: parsed.entries.length,
      skippedLines: parsed.skippedLines,
      droppedEntries: parsed.droppedEntries,
      invalidHosts: parsed.invalidHosts,
      byInitiator: countBy(parsed.entries.map((entry) => entry.initiator)),
      byVia: countBy(parsed.entries.map((entry) => entry.via)),
      hosts: summarizeHosts(parsed.entries),
    },
    lsof: {
      ...report.lsof,
      peers,
      peerClasses: countClasses(peers),
      electronGaps: peers
        .filter((peer) => peer.classification === "gap: Electron peer with no log entry")
        .map((peer) => `${peer.host}:${peer.port}${peer.name ? ` (${peer.name})` : ""}`),
    },
  };
}

function countBy(values: readonly string[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return result;
}
