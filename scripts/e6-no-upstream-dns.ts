import { INVALID_HOST } from "../src/main/request-host";
import { parseRequestLog, type ResolvedHosts } from "./e6-no-upstream-report";

export type Lookup = (name: string) => Promise<readonly string[]>;

const POLL_MS = 1_000;
const LOOKUP_TIMEOUT_MS = 4_000;

export function resolvableName(host: string): string | null {
  const name = host.replace(/:\d+$/u, "");
  if (name === "" || name === "localhost" || name === INVALID_HOST) return null;
  if (/^[\d.]+$/u.test(name) || name.includes(":")) return null;
  return name;
}

/**
 * Resolves every host name of the request log once, when it first appears, while the app is still running. The
 * answers it keeps are the only DNS evidence the lsof check accepts; a lookup made after the run is not evidence.
 */
export class DuringRunDns {
  readonly #read: () => string;
  readonly #lookup: Lookup;
  readonly #answers = new Map<string, readonly string[]>();
  readonly #requested = new Set<string>();
  readonly #pending = new Set<Promise<void>>();
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor(read: () => string, lookup: Lookup) {
    this.#read = read;
    this.#lookup = lookup;
  }

  start(): void {
    this.poll();
    this.#timer = setInterval(() => this.poll(), POLL_MS);
  }

  poll(): void {
    for (const entry of parseRequestLog(this.#read()).entries) {
      const name = resolvableName(entry.host);
      if (name === null || this.#requested.has(name)) continue;
      this.#requested.add(name);
      const task = this.#lookup(name).then(
        (addresses) => {
          if (addresses.length > 0) this.#answers.set(name, addresses);
        },
        () => undefined,
      );
      this.#pending.add(task);
      void task.finally(() => this.#pending.delete(task));
    }
  }

  async flush(): Promise<void> {
    this.poll();
    await Promise.all([...this.#pending]);
  }

  async stop(): Promise<ResolvedHosts> {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    await Promise.all([...this.#pending]);
    return Object.fromEntries(this.#answers);
  }
}

export function withTimeout(lookup: Lookup, ms = LOOKUP_TIMEOUT_MS): Lookup {
  return (name) =>
    Promise.race([lookup(name), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}
