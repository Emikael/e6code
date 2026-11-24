import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { reserveFreshProfile } from "./e6-fresh-profile";
import { closeQuietly, runOrClose } from "./e6-release-on-failure";

const directories: string[] = [];
const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

async function listener(): Promise<{ server: Server; close: () => Promise<void> }> {
  const server = createServer((_request, response) => response.writeHead(204).end());
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    server,
    close: () => new Promise<void>((done, fail) => server.close((error) => (error ? fail(error) : done()))),
  };
}

function root(): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "e6-release-")));
  directories.push(directory);
  return directory;
}

describe("runOrClose", () => {
  it("leaves no open listener when the profile reservation fails, for a missing, linked or existing path", async () => {
    const base = root();
    const linked = join(base, "linked");
    mkdirSync(join(base, "real"));
    symlinkSync(join(base, "real"), linked);
    const taken = join(base, "taken");
    mkdirSync(taken);
    reserveFreshProfile("/work/tree", "run-1", taken);
    for (const appData of [join(base, "missing"), linked, taken]) {
      const sink = await listener();
      await expect(runOrClose(sink, () => reserveFreshProfile("/work/tree", "run-1", appData))).rejects.toThrow();
      expect(sink.server.listening).toBe(false);
    }
  });

  it("keeps the listener open and returns the result when the step succeeds", async () => {
    const sink = await listener();
    const result = await runOrClose(sink, () => 42);
    expect(result).toBe(42);
    expect(sink.server.listening).toBe(true);
  });
});

describe("closeQuietly", () => {
  it("closes a listener, and closing it a second time does not throw", async () => {
    const sink = await listener();
    await closeQuietly(sink);
    expect(sink.server.listening).toBe(false);
    await expect(closeQuietly(sink)).resolves.toBeUndefined();
    await expect(closeQuietly(null)).resolves.toBeUndefined();
  });
});
