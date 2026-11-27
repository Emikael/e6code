import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { centralServicesOff, onlyWhileCentralOn } from "../../central-services";
import { WEB_APP_INFO, webAppInfo } from "./web-app-info";

/**
 * The web client has its own app info. It carries the same central-services policy flag as the desktop app, so a web
 * session with stored history shows no Fix or Remove on a feedback card where central services are off (T7).
 */
describe("the web client's app info", () => {
  it("says central services are unavailable while the policy says so, and nothing otherwise", () => {
    expect(webAppInfo(false).centralServicesUnavailable).toBe(true);
    expect(webAppInfo(true).centralServicesUnavailable).toBeUndefined();
  });

  it("makes the web path treat central services as off, so the feedback change actions are not offered", () => {
    expect(centralServicesOff(WEB_APP_INFO)).toBe(true);
    const change = () => undefined;
    expect(onlyWhileCentralOn(centralServicesOff(WEB_APP_INFO), change)).toBeUndefined();
    expect(onlyWhileCentralOn(centralServicesOff(webAppInfo(true)), change)).toBe(change);
  });

  it("carries the web build's own type, so a development build shows its logo everywhere", () => {
    // Vitest runs as a development build.
    expect(import.meta.env.DEV).toBe(true);
    expect(WEB_APP_INFO.variant).toBe("dev");
  });

  it("is the app info that the web workspace provides to its platform", () => {
    const source = readFileSync(join(import.meta.dirname, "WebWorkspace.tsx"), "utf8");
    expect(source).toMatch(/<PlatformProvider appInfo=\{WEB_APP_INFO\}>/u);
    expect(source).toMatch(/import \{[^}]*\bWEB_APP_INFO\b[^}]*\} from "\.\/web-app-info"/u);
  });
});
