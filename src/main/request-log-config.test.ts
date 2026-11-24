import { describe, expect, it } from "vitest";
import { REQUEST_LOG_ENV, resolveRequestLogFile } from "./request-log-config";

const file = "/tmp/e6/requests.jsonl";
const never = () => false;

describe("request log switch", () => {
  const enabled = { buildEnabled: true, packaged: false, env: { [REQUEST_LOG_ENV]: file }, isProtected: never };

  it("is on only for a development build with an absolute path in the environment", () => {
    expect(resolveRequestLogFile(enabled)).toBe(file);
  });

  it("is off in a packaged app, even when the environment asks for it", () => {
    expect(resolveRequestLogFile({ ...enabled, packaged: true })).toBeNull();
  });

  it("is off when the build did not enable it", () => {
    expect(resolveRequestLogFile({ ...enabled, buildEnabled: false })).toBeNull();
  });

  it("is off without a usable path", () => {
    expect(resolveRequestLogFile({ ...enabled, env: {} })).toBeNull();
    expect(resolveRequestLogFile({ ...enabled, env: { [REQUEST_LOG_ENV]: "" } })).toBeNull();
    expect(resolveRequestLogFile({ ...enabled, env: { [REQUEST_LOG_ENV]: "relative/requests.jsonl" } })).toBeNull();
  });

  it("refuses a path inside the installed OpenBot's folders", () => {
    expect(resolveRequestLogFile({ ...enabled, isProtected: () => true })).toBeNull();
  });
});
