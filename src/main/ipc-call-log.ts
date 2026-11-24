import { appendFileSync } from "node:fs";
import { CENTRAL_IPC_CHANNELS, IPC_CALL_LOG_HEADER } from "./request-log-config";

const WATCHED: readonly string[] = CENTRAL_IPC_CHANNELS;

export function ipcCallRecorder(file: string): (call: { name: string }) => void {
  try {
    appendFileSync(file, `${IPC_CALL_LOG_HEADER}\n`, { mode: 0o600 });
  } catch {}
  return (call) => {
    if (!WATCHED.includes(call.name)) return;
    try {
      appendFileSync(file, `${call.name}\n`, { mode: 0o600 });
    } catch {}
  };
}
