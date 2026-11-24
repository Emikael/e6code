import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ipcCallRecorder } from "./ipc-call-log";
import { IPC_CALL_LOG_HEADER, ipcCallLogFile } from "./request-log-config";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("ipcCallRecorder", () => {
  it("writes a header, then one line for each entry into one of the three central channels and none for others", () => {
    const directory = mkdtempSync(join(tmpdir(), "e6-ipc-"));
    directories.push(directory);
    const file = ipcCallLogFile(join(directory, "requests.jsonl"));
    const failed = vi.fn();
    const record = ipcCallRecorder(file, failed);
    record("agent:list");
    record("hosted-servers:list");
    record("hosted-servers:list");
    record("credits:get-state");
    record("auth:list-owner-transfers");
    expect(readFileSync(file, "utf8")).toBe(
      [
        IPC_CALL_LOG_HEADER,
        "hosted-servers:list",
        "hosted-servers:list",
        "credits:get-state",
        "auth:list-owner-transfers",
        "",
      ].join("\n"),
    );
    expect(failed).not.toHaveBeenCalled();
  });

  it("reports a failed header write and a failed entry write instead of staying quiet", () => {
    const failed = vi.fn();
    const record = ipcCallRecorder("/nonexistent-e6-directory/log.ipc", failed);
    expect(failed).toHaveBeenCalledTimes(1);
    record("credits:get-state");
    expect(failed).toHaveBeenCalledTimes(2);
    record("agent:list");
    expect(failed).toHaveBeenCalledTimes(2);
  });
});
