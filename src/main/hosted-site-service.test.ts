import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Cause, Effect, Exit } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HostedSiteDesktopService } from "./hosted-site-service";

describe("hosted site publishing", () => {
  let root = "";
  let previousHome: string | undefined;
  const service = new HostedSiteDesktopService({ requestAuthorized: () => Effect.die("The site was uploaded.") });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "e6-site-")));
    previousHome = process.env.HOME;
    process.env.HOME = root;
    writeFileSync(join(root, "index.html"), "<html></html>");
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(root, { recursive: true, force: true });
  });

  it("refuses a chosen parent folder that holds OpenBot's folder, before it opens a file inside", async () => {
    mkdirSync(join(root, "OpenBot"), { recursive: true });
    writeFileSync(join(root, "OpenBot", "page.html"), "<html></html>");
    const exit = await Effect.runPromiseExit(
      service.publish({ sourcePath: root, title: "Site", description: "Probe" }),
    );
    expect(Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "").toMatch(/installed OpenBot's folders/u);
  });

  it("refuses framework files that link into OpenBot's folders before it reads them", async () => {
    const outside = join(root, "elsewhere");
    mkdirSync(join(root, "OpenBot", "Shared"), { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(root, "OpenBot", "Shared", "package.json"), '{"dependencies":{"astro":"1"}}');
    writeFileSync(join(outside, "index.html"), "<html></html>");
    symlinkSync(join(root, "OpenBot", "Shared", "package.json"), join(outside, "package.json"));
    const exit = await Effect.runPromiseExit(
      service.publish({ sourcePath: outside, title: "Site", description: "Probe" }),
    );
    expect(Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "").toMatch(/installed OpenBot's folders/u);
  });

  it("reaches the upload for a folder without OpenBot's folders", async () => {
    const exit = await Effect.runPromiseExit(
      service.publish({ sourcePath: root, title: "Site", description: "Probe" }),
    );
    expect(Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "").toContain("The site was uploaded.");
  });
});
