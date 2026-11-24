import { isAbsolute } from "node:path";
import { isInstalledOpenBotPathSync } from "../backend/app-home-folder";

export const REQUEST_LOG_ENV = "E6_REQUEST_LOG";

export interface RequestLogSwitch {
  buildEnabled: boolean;
  packaged: boolean;
  env: Readonly<Record<string, string | undefined>>;
  isProtected?: (path: string) => boolean;
}

export function resolveRequestLogFile(input: RequestLogSwitch): string | null {
  if (!input.buildEnabled || input.packaged) return null;
  const value = input.env[REQUEST_LOG_ENV];
  if (value === undefined || value.trim() === "" || !isAbsolute(value)) return null;
  const isProtected = input.isProtected ?? isInstalledOpenBotPathSync;
  return isProtected(value) ? null : value;
}

export const CENTRAL_IPC_CHANNELS = ["hosted-servers:list", "credits:get-state", "auth:list-owner-transfers"] as const;

export const IPC_CALL_LOG_HEADER = "# e6-ipc-call-log";

/** Printed to the app's own output when the call log cannot be written, which makes the run's verdict invalid. */
export const IPC_CALL_LOG_FAILED = "e6-ipc-call-log-write-failed";

export function ipcCallLogFile(requestLogFile: string): string {
  return `${requestLogFile}.ipc`;
}
