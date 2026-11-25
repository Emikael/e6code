import { connect } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { startTripwire } from "./e6-tripwire";

describe("the tripwire", () => {
  it("counts a request to its address and to localhost at the same port, and stops listening when closed", async () => {
    const tripwire = await startTripwire();
    try {
      expect(tripwire.hits).toEqual([]);
      await fetch(`${tripwire.url}/v1/compatibility`);
      await fetch(`${tripwire.inviteApiUrl}v1/me`);
      expect(tripwire.hits).toEqual(["GET /v1/compatibility", "GET /v1/me"]);
    } finally {
      await tripwire.close();
    }
    await expect(fetch(`${tripwire.url}/`)).rejects.toThrow();
  });

  it("counts an accepted connection that never sends a request, on both loopback addresses", async () => {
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
      await fetch(`${tripwire.url}/x`);
      expect(tripwire.connections).toBeGreaterThanOrEqual(2);
    } finally {
      await tripwire.close();
    }
  });
});
