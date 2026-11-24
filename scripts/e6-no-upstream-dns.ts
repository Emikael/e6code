import { INVALID_HOST } from "../src/main/request-host";
import { forbiddenHosts, parseRequestLog, type ResolvedHosts } from "./e6-no-upstream-report";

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
 * Resolves every host name of the request log once, when it first appears, while the app is still running. Only an
 * answer taken before `seal()` counts, and `seal()` is called before the first stop signal: after it, no host is
 * looked up and a late answer is dropped. A lookup made after the run is not evidence.
 */
export class DuringRunDns {
  readonly #read: () => string;
  readonly #lookup: Lookup;
  readonly #now: () => number;
  readonly #answers = new Map<string, { addresses: readonly string[]; at: number }>();
  readonly #requested = new Set<string>();
  readonly #pending = new Set<Promise<void>>();
  #timer: ReturnType<typeof setInterval> | null = null;
  #sealedAt: number | null = null;

  constructor(read: () => string, lookup: Lookup, now: () => number = Date.now) {
    this.#read = read;
    this.#lookup = lookup;
    this.#now = now;
  }

  start(): void {
    this.poll();
    this.#timer = setInterval(() => this.poll(), POLL_MS);
  }

  poll(): void {
    if (this.#sealedAt !== null) return;
    for (const entry of parseRequestLog(this.#read()).entries) {
      const name = resolvableName(entry.host);
      if (name === null || this.#requested.has(name)) continue;
      if (forbiddenHosts([name], { authApiPorts: [] }).length > 0) continue;
      this.#requested.add(name);
      const task = this.#lookup(name).then(
        (addresses) => {
          if (addresses.length > 0) this.#answers.set(name, { addresses, at: this.#now() });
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

  /** Called before the app's stop begins: no timer, no new lookup, and later answers do not count. */
  seal(): void {
    if (this.#sealedAt !== null) return;
    this.#sealedAt = this.#now();
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  async stop(): Promise<ResolvedHosts> {
    this.seal();
    await Promise.all([...this.#pending]);
    const sealedAt = this.#sealedAt ?? this.#now();
    return Object.fromEntries(
      [...this.#answers]
        .filter(([, answer]) => answer.at <= sealedAt)
        .map(([name, answer]) => [name, answer.addresses]),
    );
  }
}

export function withTimeout(lookup: Lookup, ms = LOOKUP_TIMEOUT_MS): Lookup {
  return (name) =>
    Promise.race([lookup(name), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}
