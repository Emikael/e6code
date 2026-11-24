import { describe, expect, it } from "vitest";
import { DuringRunDns, resolvableName } from "./e6-no-upstream-dns";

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
