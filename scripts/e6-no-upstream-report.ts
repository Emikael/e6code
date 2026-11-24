import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import type { RequestLogEntry } from "../src/main/request-log";

export interface ParsedRequestLog {
  header: { marker: string; startedAt: string; pid: number } | null;
  entries: RequestLogEntry[];
  skippedLines: number;
}

function isInitiator(value: unknown): value is RequestLogEntry["initiator"] {
  return value === "main" || value === "renderer" || value === "worker";
}

function isVia(value: unknown): value is RequestLogEntry["via"] {
  return value === "chromium" || value === "node-http" || value === "undici";
}

export function parseRequestLog(text: string): ParsedRequestLog {
  const entries: RequestLogEntry[] = [];
  let header: ParsedRequestLog["header"] = null;
  let skippedLines = 0;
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
    if (
      typeof value.at === "string" &&
      typeof value.method === "string" &&
      typeof value.host === "string" &&
      typeof value.path === "string" &&
      isInitiator(value.initiator) &&
      isVia(value.via)
    ) {
      entries.push({
        at: value.at,
        method: value.method,
        host: value.host,
        path: value.path,
        initiator: value.initiator,
        via: value.via,
        ...(typeof value.ip === "string" ? { ip: value.ip } : {}),
        ...(typeof value.status === "number" ? { status: value.status } : {}),
        ...(typeof value.error === "string" ? { error: value.error } : {}),
      });
    } else {
      skippedLines += 1;
    }
  }
  return { header, entries, skippedLines };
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
      for (const item of items) pathCounts.set(item.path, (pathCounts.get(item.path) ?? 0) + 1);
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

export function crossCheckPeers(peers: readonly PeerInput[], entries: readonly RequestLogEntry[]): PeerCrossCheck[] {
  const hostsByIp = new Map<string, Set<string>>();
  for (const entry of entries) {
    if (entry.ip === undefined) continue;
    const key = normalizeAddress(entry.ip);
    hostsByIp.set(key, new Set([...(hostsByIp.get(key) ?? []), entry.host]));
  }
  return peers.map((peer) => {
    const logged = [...(hostsByIp.get(normalizeAddress(peer.host)) ?? [])].sort();
    const electron = peer.commands.some((command) => ELECTRON_COMMAND.test(command));
    const classification: PeerClass =
      logged.length > 0
        ? "in the request log"
        : electron
          ? "gap: Electron peer with no log entry"
          : "child process, not in the log by design";
    return { ...peer, classification, loggedHosts: logged };
  });
}

export interface Listener {
  pid: number;
  command: string;
  address: string;
  port: number;
  scope: "all interfaces" | "loopback" | "other address";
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
