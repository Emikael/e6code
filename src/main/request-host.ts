import { isIP } from "node:net";

export const INVALID_HOST = "[invalid-host]";

const DNS_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const PORT = /^\d{1,5}$/u;
const MAX_NAME_LENGTH = 253;

function validPort(port: string): boolean {
  return PORT.test(port) && Number(port) <= 65535;
}

export function isValidHostname(name: string): boolean {
  if (name.startsWith("[") && name.endsWith("]")) return isIP(name.slice(1, -1)) === 6;
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) return false;
  if (/^[\d.]+$/u.test(name)) return isIP(name) === 4;
  return DNS_NAME.test(name);
}

export function isValidHost(value: string): boolean {
  const bracketed = /^(\[[0-9a-f:]{2,45}\])(?::(\d+))?$/u.exec(value);
  if (bracketed !== null)
    return isValidHostname(bracketed[1] ?? "") && (bracketed[2] === undefined || validPort(bracketed[2]));
  const separator = value.lastIndexOf(":");
  if (separator < 0) return isValidHostname(value);
  return isValidHostname(value.slice(0, separator)) && validPort(value.slice(separator + 1));
}

export function isValidAddress(value: string): boolean {
  return value.length <= 47 && isIP(value.replace(/^\[|\]$/gu, "")) !== 0;
}

const PLAIN_URL = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/iu;

export function authorityOf(rawUrl: string): string | null {
  const authority = PLAIN_URL.exec(rawUrl)?.[1];
  if (authority === undefined || authority === "") return null;
  if (/[\s\\]/u.test(authority)) return null;
  const parts = authority.split("@");
  if (parts.length > 2) return null;
  const hostPart = parts[parts.length - 1] ?? "";
  if (hostPart === "" || /[^\x21-\x7e]/u.test(hostPart) || hostPart.includes("%")) return null;
  return authority;
}

export function authorityIsPlain(rawUrl: string): boolean {
  return authorityOf(rawUrl) !== null;
}

function rawHostName(authority: string): string {
  const hostPart = authority.slice(authority.lastIndexOf("@") + 1);
  if (hostPart.startsWith("[")) return hostPart.slice(0, hostPart.indexOf("]") + 1).toLowerCase();
  return (hostPart.split(":")[0] ?? "").toLowerCase();
}

/**
 * `host.example.` and `host.example` are the same name for DNS: one terminal dot is dropped from a name that is
 * valid without it, so the host is logged, and matched, in one form. Two dots, a lone dot and an address are left as
 * they are (and so are invalid or unchanged).
 */
export function withoutTerminalDot(hostname: string): string {
  if (!hostname.endsWith(".") || hostname.startsWith("[")) return hostname;
  const name = hostname.slice(0, -1);
  return name !== "" && !name.endsWith(".") && !/^[\d.]+$/u.test(name) && isValidHostname(name) ? name : hostname;
}

/** The same for `name:port`, as the host and the port of a CONNECT target or an origin are written together. */
export function authorityWithoutTerminalDot(authority: string): string {
  if (authority.startsWith("[")) return authority;
  const separator = authority.lastIndexOf(":");
  if (separator < 0) return withoutTerminalDot(authority);
  return `${withoutTerminalDot(authority.slice(0, separator))}${authority.slice(separator)}`;
}

export function safeHost(rawUrl: string, hostname: string, port: string): string {
  const authority = authorityOf(rawUrl);
  if (authority === null || rawHostName(authority) !== hostname.toLowerCase()) return INVALID_HOST;
  const host = `${withoutTerminalDot(hostname.toLowerCase())}${port === "" ? "" : `:${port}`}`;
  return isValidHost(host) ? host : INVALID_HOST;
}
