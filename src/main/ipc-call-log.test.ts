import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ipcCallRecorder } from "./ipc-call-log";
import { IPC_CALL_LOG_HEADER, ipcCallLogFile } from "./request-log-config";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("ipcCallRecorder", () => {
  it("writes a header, then one line for each call of the three central channels and nothing for other channels", () => {
    const directory = mkdtempSync(join(tmpdir(), "e6-ipc-"));
    directories.push(directory);
    const file = ipcCallLogFile(join(directory, "requests.jsonl"));
    const record = ipcCallRecorder(file);
    record({ name: "agent:list" });
    record({ name: "hosted-servers:list" });
    record({ name: "hosted-servers:list" });
    record({ name: "credits:get-state" });
    record({ name: "auth:list-owner-transfers" });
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
  });

  it("does not throw when the file cannot be written", () => {
    expect(() => ipcCallRecorder("/nonexistent-e6-directory/log.ipc")({ name: "credits:get-state" })).not.toThrow();
  });
});
