import { UPDATES_AVAILABLE } from "../src/main/update-policy";

const IDLE_KEEPALIVE_MS = 2 ** 31 - 1;

interface HostManagerLoopOptions {
  run: () => void;
  intervalMs: number;
  updatesAvailable?: boolean;
}

export interface HostManagerLoop {
  active: boolean;
  stop: () => void;
}

export function startHostManagerLoop(options: HostManagerLoopOptions): HostManagerLoop {
  const active = options.updatesAvailable ?? UPDATES_AVAILABLE;
  if (!active) {
    const idle = setInterval(() => undefined, IDLE_KEEPALIVE_MS);
    return { active, stop: () => clearInterval(idle) };
  }
  options.run();
  const timer = setInterval(options.run, options.intervalMs);
  return { active, stop: () => clearInterval(timer) };
}
