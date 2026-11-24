import { describe, expect, it } from "vitest";
import { CENTRAL_ONLY_SECTIONS } from "./ServerSettingsModal";

describe("the server settings sections hidden while central services are off", () => {
  it("are the ones that need accounts, remote people, remote desktop or hosted sites", () => {
    expect([...CENTRAL_ONLY_SECTIONS].sort()).toEqual(["audit", "desktop", "members", "roles", "sites"]);
  });

  it("leave the instance transfer, which reads and writes a local .zip file and copies between this computer's servers", () => {
    expect(CENTRAL_ONLY_SECTIONS.has("transfer")).toBe(false);
  });
});
