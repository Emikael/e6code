import { describe, expect, it } from "vitest";
import { CENTRAL_SERVICES_AVAILABLE } from "../src/main/central-services-policy";
import { WEB_CENTRAL_SERVICES_AVAILABLE } from "../src/renderer/src/features/web-client/web-app-info";

/** The renderer cannot import the main process policy, so the web build holds a copy; this pins the two together. */
describe("the web client's central-services policy", () => {
  it("is the policy of the desktop app", () => {
    expect(WEB_CENTRAL_SERVICES_AVAILABLE).toBe(CENTRAL_SERVICES_AVAILABLE);
  });
});
