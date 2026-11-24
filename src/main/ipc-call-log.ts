import { appendFileSync } from "node:fs";
import { CENTRAL_IPC_CHANNELS, IPC_CALL_LOG_FAILED, IPC_CALL_LOG_HEADER } from "./request-log-config";

const WATCHED: readonly string[] = CENTRAL_IPC_CHANNELS;

function reportFailure(): void {
  process.stderr.write(`${IPC_CALL_LOG_FAILED}\n`);
}

export function ipcCallRecorder(file: string, onFailure: () => void = reportFailure): (channel: string) => void {
  const append = (line: string): void => {
    try {
      appendFileSync(file, `${line}\n`, { mode: 0o600 });
    } catch {
      onFailure();
    }
  };
  append(IPC_CALL_LOG_HEADER);
  return (channel) => {
    if (WATCHED.includes(channel)) append(channel);
  };
}
