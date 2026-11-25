import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { childIsAlive, readinessUrl, waitUntilReady } from "./dev-readiness";

interface FakeService {
  url: string;
  requests: number;
  maxInFlight: number;
  close: () => Promise<void>;
}

const open: Server[] = [];
afterEach(async () => {
  for (const server of open.splice(0)) await new Promise<void>((done) => server.close(() => done()));
});

// A service in the state of a cold dev Auth API: its first request is slow to answer, and a request that the caller
// gives up on and replaces makes the next one start over. `answerAfterMs` is how long the first request must stay open.
async function service(options: {
  answerAfterMs: number;
  restartOnAbandon: boolean;
  statuses?: number[];
}): Promise<FakeService> {
  let firstOpenedAt: number | null = null;
  let inFlight = 0;
  const state: FakeService = { url: "", requests: 0, maxInFlight: 0, close: async () => undefined };
  const server = createServer((request, response) => {
    state.requests += 1;
    inFlight += 1;
    state.maxInFlight = Math.max(state.maxInFlight, inFlight);
    firstOpenedAt ??= Date.now();
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      inFlight -= 1;
    };
    request.on("close", () => {
      if (!response.writableEnded && options.restartOnAbandon) firstOpenedAt = null;
      done();
    });
    const wait = Math.max(0, options.answerAfterMs - (Date.now() - firstOpenedAt));
    setTimeout(() => {
      if (response.destroyed) return;
      const status = options.statuses?.[state.requests - 1] ?? 200;
      response.writeHead(status).end();
    }, wait);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  open.push(server);
  const address = server.address();
  state.url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/health/live`;
  return state;
}

const alive = () => true;
const base = {
  label: "development Auth API",
  isChildAlive: alive,
  deadlineMs: 4_000,
  requestTimeoutMs: 3_000,
  retryDelayMs: 20,
};

// The loop that dev-services.ts ran before: abort after 1 s, repeat every 100 ms, until the deadline.
async function oldLoop(url: string, deadlineMs: number): Promise<boolean> {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return true;
    } catch {}
    await new Promise((done) => setTimeout(done, 100));
  }
  return false;
}

describe("waiting for a development service to answer", () => {
  it("is the case the old 1 s abort loop never got through: it fails, one open request gets the answer", async () => {
    const stale = await service({ answerAfterMs: 1_500, restartOnAbandon: true });
    expect(await oldLoop(stale.url, 3_500)).toBe(false);
    const fake = await service({ answerAfterMs: 1_500, restartOnAbandon: true });
    await waitUntilReady({ ...base, url: fake.url });
    expect(fake.requests).toBe(1);
  });

  it("keeps one request open until a slow first answer comes, instead of aborting and repeating it", async () => {
    const fake = await service({ answerAfterMs: 700, restartOnAbandon: true });
    await waitUntilReady({ ...base, url: fake.url });
    expect(fake.requests).toBe(1);
    expect(fake.maxInFlight).toBe(1);
  });

  it("never has two requests in flight, also when the answer is an error first", async () => {
    const fake = await service({ answerAfterMs: 150, restartOnAbandon: false, statuses: [503, 503, 200] });
    await waitUntilReady({ ...base, url: fake.url });
    expect(fake.requests).toBe(3);
    expect(fake.maxInFlight).toBe(1);
  });

  it("waits through a refused connection until the service listens", async () => {
    const fake = await service({ answerAfterMs: 0, restartOnAbandon: false });
    const port = new URL(fake.url).port;
    await fake.close();
    const [server] = open.splice(0);
    await new Promise<void>((done) => server?.close(() => done()));
    const late = createServer((_request, response) => void response.writeHead(200).end());
    open.push(late);
    setTimeout(() => late.listen(Number(port), "127.0.0.1"), 300);
    await waitUntilReady({ ...base, url: fake.url });
  });

  it("still fails when the service never answers: a request that outlasts its limit is replaced, the deadline ends the wait", async () => {
    const fake = await service({ answerAfterMs: 60_000, restartOnAbandon: true });
    await expect(waitUntilReady({ ...base, url: fake.url, deadlineMs: 700, requestTimeoutMs: 250 })).rejects.toThrow(
      /did not become ready/u,
    );
    expect(fake.requests).toBeLessThanOrEqual(4);
  });

  it("stops at once when the child process has exited", async () => {
    const fake = await service({ answerAfterMs: 60_000, restartOnAbandon: false });
    await expect(waitUntilReady({ ...base, url: fake.url, isChildAlive: () => false })).rejects.toThrow(
      /stopped before it became ready/u,
    );
    expect(fake.requests).toBe(0);
  });

  it("never sleeps or starts a request past the deadline: the last abort ends the wait", async () => {
    const fake = await service({ answerAfterMs: 60_000, restartOnAbandon: true });
    const started = Date.now();
    await expect(
      waitUntilReady({ ...base, url: fake.url, deadlineMs: 500, requestTimeoutMs: 450, retryDelayMs: 300 }),
    ).rejects.toThrow(/did not become ready/u);
    expect(Date.now() - started).toBeLessThan(620);
    expect(fake.requests).toBe(1);
  });

  it("does not accept a success when the child has exited by the time the answer arrives", async () => {
    const fake = await service({ answerAfterMs: 150, restartOnAbandon: false });
    let calls = 0;
    await expect(
      waitUntilReady({
        ...base,
        url: fake.url,
        isChildAlive: () => {
          calls += 1;
          return calls < 2;
        },
      }),
    ).rejects.toThrow(/stopped before it became ready/u);
  });
});

describe("a child process that is gone", () => {
  it("is one that exited with a code or ended on a signal", () => {
    expect(childIsAlive({ exitCode: null, signalCode: null })).toBe(true);
    expect(childIsAlive({ exitCode: 1, signalCode: null })).toBe(false);
    expect(childIsAlive({ exitCode: null, signalCode: "SIGKILL" })).toBe(false);
  });
});

describe("the address that is probed", () => {
  it("is the effective bind address: the loopback address as it was bound, IPv6 in brackets", () => {
    expect(readinessUrl("127.0.0.1", 3100, "/health/live")).toBe("http://127.0.0.1:3100/health/live");
    expect(readinessUrl("::1", 3100, "/health/live")).toBe("http://[::1]:3100/health/live");
  });

  it("is the loopback address when the service listens on every interface or no address was set", () => {
    expect(readinessUrl("0.0.0.0", 8080, "/health/ready")).toBe("http://127.0.0.1:8080/health/ready");
    expect(readinessUrl(undefined, 8080, "/health/ready")).toBe("http://127.0.0.1:8080/health/ready");
    expect(readinessUrl("", 8080, "/health/ready")).toBe("http://127.0.0.1:8080/health/ready");
  });

  it("an IPv6-only service answers a probe built that way", async () => {
    const server = createServer((_request, response) => void response.writeHead(200).end());
    const listening = await new Promise<boolean>((done) => {
      server.once("error", () => done(false));
      server.listen(0, "::1", () => done(true));
    });
    if (!listening) return;
    open.push(server);
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    await waitUntilReady({ ...base, url: readinessUrl("::1", port, "/health/live") });
  });
});
