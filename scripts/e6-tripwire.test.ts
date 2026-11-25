import { connect } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { hitLabel, startTripwire } from "./e6-tripwire";

describe("the tripwire", () => {
  it("counts a request to its address and to localhost at the same port, and stops listening when closed", async () => {
    const tripwire = await startTripwire();
    try {
      expect(tripwire.hits).toEqual([]);
      await fetch(`${tripwire.url}/v1/compatibility`);
      await fetch(`${tripwire.inviteApiUrl}v1/me`);
      expect(tripwire.hits).toEqual(["GET other", "GET other"]);
    } finally {
      await tripwire.close();
    }
    await expect(fetch(`${tripwire.url}/`)).rejects.toThrow();
  });

  it("counts an accepted connection that never sends a request", async () => {
    const tripwire = await startTripwire();
    try {
      const port = Number(new URL(tripwire.url).port);
      expect(tripwire.connections).toBe(0);
      await new Promise<void>((done, fail) => {
        const socket = connect(port, "127.0.0.1", () => {
          socket.destroy();
          done();
        });
        socket.once("error", fail);
      });
      await vi.waitFor(() => expect(tripwire.connections).toBe(1));
      expect(tripwire.hits).toEqual([]);
    } finally {
      await tripwire.close();
    }
  });

  it("ends a connection that is still open when it is closed, so close resolves", async () => {
    const tripwire = await startTripwire();
    const port = Number(new URL(tripwire.url).port);
    const socket = connect(port, "127.0.0.1");
    await new Promise<void>((done) => socket.once("connect", () => done()));
    await vi.waitFor(() => expect(tripwire.connections).toBe(1));
    await tripwire.close();
    await vi.waitFor(() => expect(socket.destroyed).toBe(true));
  });
});

describe("what the tripwire reports about a request", () => {
  it("never holds the path: a token in it is gone, whatever the query", () => {
    const label = hitLabel("GET", "/join/abcdefghijklmnopqrstuvwxyz0123456789?invite=secretvalue#frag");
    expect(label).toBe("GET other");
    expect(hitLabel("POST", "/v2/hooks/0123456789abcdef0123456789abcdef/webhook")).toBe("POST other");
  });

  it("keeps a route that the request log allowlists, as a fixed label", () => {
    expect(hitLabel("GET", "/health/live?x=1")).toBe("GET /health/live");
    expect(hitLabel("GET", "/v1/signal")).toBe("GET /v1/signal");
  });

  it("does not repeat a method it does not know", () => {
    expect(hitLabel("BREW", "/health/live")).toBe("OTHER /health/live");
    expect(hitLabel(undefined, undefined)).toBe("OTHER other");
  });

  it("writes nothing of the path into the hits list", async () => {
    const tripwire = await startTripwire();
    try {
      await fetch(`${tripwire.url}/tokens/secret-token-123?invite=secret-two`);
      expect(JSON.stringify(tripwire.hits)).not.toContain("secret");
      expect(JSON.stringify(tripwire.hits)).not.toContain("tokens");
    } finally {
      await tripwire.close();
    }
  });
});

describe("the IPv6 side of the tripwire", () => {
  const failing = (code: string) => async (server: { listening: boolean }, host: string, port: number) => {
    void server;
    if (host === "::1") throw Object.assign(new Error(code), { code });
    return port === 0 ? 4321 : port;
  };

  it("is dropped, and said so, only where the host has no IPv6 loopback", async () => {
    for (const code of ["EADDRNOTAVAIL", "EAFNOSUPPORT"]) {
      const tripwire = await startTripwire(failing(code));
      expect(tripwire.ipv6).toBe(false);
      await tripwire.close();
    }
  });

  it("fails on any other bind error instead of silently losing the coverage", async () => {
    await expect(startTripwire(failing("EADDRINUSE"))).rejects.toThrow(/::1.*EADDRINUSE/u);
    await expect(startTripwire(failing("EACCES"))).rejects.toThrow(/::1/u);
  });

  it("is watched when the host has it", async () => {
    const tripwire = await startTripwire();
    try {
      expect(typeof tripwire.ipv6).toBe("boolean");
    } finally {
      await tripwire.close();
    }
  });
});
