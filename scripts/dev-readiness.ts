export interface ReadinessOptions {
  url: string;
  /** What the message calls the service, for example "development Auth API". */
  label: string;
  isChildAlive: () => boolean;
  deadlineMs: number;
  /** How long one request may stay open before it is replaced. */
  requestTimeoutMs: number;
  retryDelayMs: number;
}

/**
 * Waits until `url` answers with a success status. One request is in flight at a time and it stays open up to
 * `requestTimeoutMs`; the next one starts only after a response or an error. The first request to a cold dev Auth API
 * is slow to answer (dependency optimizer and worker build), and a probe that aborts it after 1 s and repeats every
 * 100 ms never gets its answer: measured cold, the 1 s loop got none in 240 s (203 aborted requests), one request at a
 * time got a 200 in 22 s (Vite ready after 13 s). The deadline still ends a service that never answers.
 */
export async function waitUntilReady(options: ReadinessOptions, fetchImpl: typeof fetch = fetch): Promise<void> {
  const deadline = Date.now() + options.deadlineMs;
  while (Date.now() < deadline) {
    if (!options.isChildAlive()) throw new Error(`The ${options.label} stopped before it became ready.`);
    const limit = Math.min(options.requestTimeoutMs, Math.max(1, deadline - Date.now()));
    try {
      const response = await fetchImpl(options.url, { signal: AbortSignal.timeout(limit) });
      await response.body?.cancel();
      if (response.ok) {
        // An answer from a service whose process is already gone is not readiness.
        if (!options.isChildAlive()) throw new Error(`The ${options.label} stopped before it became ready.`);
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.message.endsWith("stopped before it became ready.")) throw error;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, Math.min(options.retryDelayMs, remaining)));
  }
  throw new Error(`The ${options.label} did not become ready on ${new URL(options.url).host}.`);
}

/** A child process that has neither exited with a code nor ended on a signal. */
export function childIsAlive(child: { exitCode: number | null; signalCode: NodeJS.Signals | null }): boolean {
  return child.exitCode === null && child.signalCode === null;
}

/**
 * The URL to probe a service that listens on `bind`. Every interface and an unset address are probed on the loopback
 * address; IPv6 goes in brackets.
 */
export function readinessUrl(bind: string | undefined, port: number, path: string): string {
  const host = bind === undefined || bind.trim() === "" || bind === "0.0.0.0" ? "127.0.0.1" : bind;
  return `http://${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}${path}`;
}
