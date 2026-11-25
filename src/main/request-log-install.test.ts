import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => {
  const resolvers: (() => void)[] = [];
  const registered: string[] = [];
  let whenReadyCalls = 0;
  return {
    resolvers,
    registered,
    whenReadyCalls: () => whenReadyCalls,
    app: {
      whenReady: () => {
        whenReadyCalls += 1;
        return new Promise<void>((resolve) => {
          resolvers.push(resolve);
        });
      },
    },
    session: {
      defaultSession: {
        webRequest: {
          onSendHeaders: () => registered.push("onSendHeaders"),
          onCompleted: () => registered.push("onCompleted"),
          onErrorOccurred: () => registered.push("onErrorOccurred"),
        },
      },
    },
  };
});

vi.mock("electron", () => ({ app: electron.app, session: electron.session }));

import { installRequestLog } from "./request-log-install";

describe("installRequestLog", () => {
  const directories: string[] = [];

  beforeEach(() => {
    electron.resolvers.length = 0;
    electron.registered.length = 0;
  });

  afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  it("returns at once, so the app's own start-up code still runs before the app is ready", () => {
    const directory = mkdtempSync(join(tmpdir(), "e6-request-log-"));
    directories.push(directory);
    const file = join(directory, "requests.jsonl");
    const outcome = installRequestLog(file);
    expect(outcome).toBeUndefined();
    expect(electron.resolvers).toHaveLength(1);
    expect(electron.registered).toEqual([]);
    expect(JSON.parse(readFileSync(file, "utf8").trim())).toMatchObject({ type: "request-log" });
  });

  it("attaches the three Chromium observer hooks only after the app is ready", async () => {
    const directory = mkdtempSync(join(tmpdir(), "e6-request-log-"));
    directories.push(directory);
    installRequestLog(join(directory, "requests.jsonl"));
    for (const resolve of electron.resolvers) resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(electron.registered).toEqual(["onSendHeaders", "onCompleted", "onErrorOccurred"]);
  });
});
