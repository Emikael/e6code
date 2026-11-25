import { subscribe } from "node:diagnostics_channel";
import { mkdirSync, openSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { app, session } from "electron";
import { formatEntry, formatHeader, formatPeer, subscribeChromiumRequests, subscribeNodeRequests } from "./request-log";

export function installRequestLog(filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const descriptor = openSync(filePath, "a", 0o600);
  writeSync(descriptor, formatHeader(new Date(), process.pid));
  const append = (line: string) => {
    try {
      writeSync(descriptor, line);
    } catch {}
  };
  const write = (entry: Parameters<typeof formatEntry>[0]) => append(formatEntry(entry));
  subscribeNodeRequests({
    write,
    writePeer: (peer) => append(formatPeer(peer)),
    sources: { subscribe },
  });
  void app.whenReady().then(() => {
    const hooks = session.defaultSession.webRequest;
    subscribeChromiumRequests({
      write,
      chromium: {
        onSendHeaders: (listener) => hooks.onSendHeaders((details) => listener(details)),
        onCompleted: (listener) => hooks.onCompleted((details) => listener(details)),
        onErrorOccurred: (listener) => hooks.onErrorOccurred((details) => listener(details)),
      },
    });
  });
}
