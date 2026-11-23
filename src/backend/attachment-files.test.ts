import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Cause, Effect, Exit } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AttachmentFiles } from "./attachment-files";

describe("attachment sources", () => {
  let root = "";
  let home = "";
  let previousHome: string | undefined;
  let files: AttachmentFiles;

  beforeEach(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "e6-attach-")));
    home = join(root, "home");
    mkdirSync(join(home, "OpenBot", "Shared"), { recursive: true });
    mkdirSync(join(home, "E6", "Shared"), { recursive: true });
    writeFileSync(join(home, "OpenBot", "Shared", "secret.txt"), "private");
    writeFileSync(join(home, "E6", "Shared", "note.txt"), "ok");
    previousHome = process.env.HOME;
    process.env.HOME = home;
    files = new AttachmentFiles({ userDataPath: join(root, "userData"), sharedRoot: join(home, "E6", "Shared") });
    await Effect.runPromise(files.initialize());
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(root, { recursive: true, force: true });
  });

  const failure = (exit: Exit.Exit<unknown, unknown>) => (Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "");

  it("refuses a draft source inside OpenBot's folders", async () => {
    const exit = await Effect.runPromiseExit(files.prepareDrafts([join(home, "OpenBot", "Shared", "secret.txt")], []));
    expect(failure(exit)).toMatch(/installed OpenBot's folders/u);
  });

  it("refuses a file an agent sends from OpenBot's folders and copies nothing", async () => {
    const exit = await Effect.runPromiseExit(
      files.commitMessageTransfer(
        "transfer-1",
        { kind: "agent", agentId: "agent-a" },
        ["agent-b"],
        "message-1",
        "2026-01-01T00:00:00.000Z",
        [join(home, "OpenBot", "Shared", "secret.txt")],
      ),
    );
    expect(failure(exit)).toMatch(/installed OpenBot's folders/u);
    expect(readdirSync(join(home, "E6", "Shared", "Transfers"))).toEqual([]);
  });

  it("still copies a file from E6's folders", async () => {
    const drafts = await Effect.runPromise(files.prepareDrafts([join(home, "E6", "Shared", "note.txt")], []));
    expect(drafts).toHaveLength(1);
  });
});
