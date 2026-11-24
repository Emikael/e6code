import { describe, expect, it, vi } from "vitest";
import { DuringRunDns, resolvableName, withTimeout } from "./e6-no-upstream-dns";

const line = (host: string) =>
  JSON.stringify({ at: "2026-11-24T10:00:00.000Z", method: "GET", host, initiator: "main", via: "chromium" });
const header = JSON.stringify({ format: "e6-request-log", version: 1 });

describe("resolvableName", () => {
  it("keeps DNS names and drops literals, localhost and the invalid-host marker", () => {
    expect(resolvableName("api.test:443")).toBe("api.test");
    expect(resolvableName("127.0.0.1:3100")).toBeNull();
    expect(resolvableName("[::1]:3100")).toBeNull();
    expect(resolvableName("localhost:5173")).toBeNull();
    expect(resolvableName("[invalid-host]")).toBeNull();
  });
});

describe("DuringRunDns", () => {
  it("resolves a host once, when it first shows up in the log, and keeps the answers", async () => {
    let text = [header, line("a.test")].join("\n");
    const asked: string[] = [];
    const dns = new DuringRunDns(
      () => text,
      async (name) => {
        asked.push(name);
        return [`${name}-1`];
      },
    );
    dns.poll();
    text = [header, line("a.test"), line("b.test:443"), line("a.test")].join("\n");
    await dns.flush();
    await dns.flush();
    expect(asked).toEqual(["a.test", "b.test"]);
    expect(await dns.stop()).toEqual({ "a.test": ["a.test-1"], "b.test": ["b.test-1"] });
  });

  it("never resolves a forbidden name: OpenBot, nightly-labs and the other forbidden hosts are skipped before any lookup", async () => {
    const text = [
      header,
      line("api.openbot.run:443"),
      line("hooks.openbot.site"),
      line("registry.nightly-labs.dev"),
      line("ok.test"),
    ].join("\n");
    const asked: string[] = [];
    const dns = new DuringRunDns(
      () => text,
      async (name) => {
        asked.push(name);
        return ["9.9.9.9"];
      },
    );
    dns.poll();
    await dns.flush();
    expect(await dns.stop()).toEqual({ "ok.test": ["9.9.9.9"] });
    expect(asked).toEqual(["ok.test"]);
  });

  it("gives no answer for a lookup that times out, so the peer stays a gap", async () => {
    const text = [header, line("slow.test")].join("\n");
    const dns = new DuringRunDns(
      () => text,
      withTimeout(() => new Promise<never>(() => undefined), 20),
    );
    dns.poll();
    expect(await dns.stop()).toEqual({});
  });

  it("looks up nothing and corroborates nothing for a host that first appears after the app's stop began", async () => {
    let text = [header, line("before.test")].join("\n");
    const asked: string[] = [];
    const dns = new DuringRunDns(
      () => text,
      async (name) => {
        asked.push(name);
        return ["9.9.9.9"];
      },
    );
    dns.poll();
    await dns.flush();
    dns.seal();
    text = [header, line("before.test"), line("after.test")].join("\n");
    dns.poll();
    await dns.flush();
    expect(asked).toEqual(["before.test"]);
    expect(await dns.stop()).toEqual({ "before.test": ["9.9.9.9"] });
  });

  it("stops the timer when sealed, so the harness's wait after the stop cannot trigger a lookup", async () => {
    vi.useFakeTimers();
    try {
      let text = [header].join("\n");
      const asked: string[] = [];
      const dns = new DuringRunDns(
        () => text,
        async (name) => {
          asked.push(name);
          return ["9.9.9.9"];
        },
      );
      dns.start();
      dns.seal();
      text = [header, line("late.test")].join("\n");
      await vi.advanceTimersByTimeAsync(5_000);
      expect(asked).toEqual([]);
      expect(await dns.stop()).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards an answer that arrived after the seal, even for a host that was asked before it", async () => {
    const text = [header, line("slow.test")].join("\n");
    let answer: (addresses: string[]) => void = () => undefined;
    let clock = 100;
    const dns = new DuringRunDns(
      () => text,
      () => new Promise<string[]>((done) => (answer = done)),
      () => clock,
    );
    dns.poll();
    clock = 200;
    dns.seal();
    clock = 300;
    answer(["9.9.9.9"]);
    expect(await dns.stop()).toEqual({});
  });

  it("discards an answer that arrives after the seal even when the clock has not moved", async () => {
    const text = [header, line("slow.test")].join("\n");
    let answer: (addresses: string[]) => void = () => undefined;
    const dns = new DuringRunDns(
      () => text,
      () => new Promise<string[]>((done) => (answer = done)),
      () => 100,
    );
    dns.poll();
    dns.seal();
    answer(["9.9.9.9"]);
    expect(await dns.stop()).toEqual({});
  });

  it("keeps an answer that arrived before the seal", async () => {
    const text = [header, line("fast.test")].join("\n");
    let clock = 100;
    const dns = new DuringRunDns(
      () => text,
      async () => ["9.9.9.9"],
      () => clock,
    );
    dns.poll();
    await dns.flush();
    clock = 200;
    dns.seal();
    expect(await dns.stop()).toEqual({ "fast.test": ["9.9.9.9"] });
  });

  it("does not look up a host that first appears after it stopped, and drops failed and empty answers", async () => {
    let text = [header, line("bad.test"), line("empty.test")].join("\n");
    const asked: string[] = [];
    const dns = new DuringRunDns(
      () => text,
      async (name) => {
        asked.push(name);
        if (name === "bad.test") throw new Error("ENOTFOUND");
        return [];
      },
    );
    dns.poll();
    expect(await dns.stop()).toEqual({});
    text = [header, line("late.test")].join("\n");
    await Promise.resolve();
    expect(asked).toEqual(["bad.test", "empty.test"]);
  });
});
