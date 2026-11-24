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

const AUTHORITY = /^\s*[a-z][a-z0-9+.-]*:(?:\\?\/){2}([^/\\?#]*)/iu;

export function authorityIsPlain(rawUrl: string): boolean {
  const authority = AUTHORITY.exec(rawUrl)?.[1];
  if (authority === undefined) return false;
  const hostPart = authority.slice(authority.lastIndexOf("@") + 1);
  return !/[^\x21-\x7e]/u.test(hostPart) && !hostPart.includes("%");
}

export function safeHost(rawUrl: string, hostname: string, port: string): string {
  if (!authorityIsPlain(rawUrl)) return INVALID_HOST;
  const host = `${hostname.toLowerCase()}${port === "" ? "" : `:${port}`}`;
  return isValidHost(host) ? host : INVALID_HOST;
}
