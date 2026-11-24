import { describe, expect, it } from "vitest";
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
});
