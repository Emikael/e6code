import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isInstalledOpenBotPath, isInstalledOpenBotPathSync } from "./app-home-folder";
import { isSharedPathReference, sharedPathFromInput, workspacePathFromInput } from "./workspace-paths";

describe("installed OpenBot guard", () => {
  let root = "";
  let home = "";
  let environment: { home: string; platform: NodeJS.Platform; env: NodeJS.ProcessEnv };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "e6-guard-")));
    home = join(root, "home");
    mkdirSync(join(home, "E6", "Shared"), { recursive: true });
    environment = { home, platform: process.platform, env: {} };
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("refuses a path that does not exist under OpenBot's home folder", async () => {
    const target = join(home, "OpenBot", "Downloads", "probe");
    expect(await isInstalledOpenBotPath(target, environment)).toBe(true);
    expect(isInstalledOpenBotPathSync(target, environment)).toBe(true);
  });

  it("leaves E6 folders alone", async () => {
    expect(await isInstalledOpenBotPath(join(home, "E6", "Shared", "x"), environment)).toBe(false);
    expect(await isInstalledOpenBotPath(join(home, ".config", "openbot-foo", "x"), environment)).toBe(false);
  });

  it("compares real paths when an OpenBot root is a symlink", async () => {
    const elsewhere = join(root, "volume", "OpenBotData");
    mkdirSync(elsewhere, { recursive: true });
    symlinkSync(elsewhere, join(home, "OpenBot"));
    expect(await isInstalledOpenBotPath(join(elsewhere, "Shared", "x"), environment)).toBe(true);
    expect(isInstalledOpenBotPathSync(join(elsewhere, "Shared", "x"), environment)).toBe(true);
  });

  it("follows a link inside E6 to a missing path in OpenBot", async () => {
    const link = join(home, "E6", "Shared", "probe-link");
    symlinkSync(join(home, "OpenBot", "Shared", "missing"), link);
    expect(await isInstalledOpenBotPath(link, environment)).toBe(true);
    expect(isInstalledOpenBotPathSync(link, environment)).toBe(true);
  });

  it("protects both the default and the overridden XDG folders", async () => {
    const custom = join(root, "xdg");
    mkdirSync(custom, { recursive: true });
    const withOverride = { ...environment, env: { XDG_CONFIG_HOME: custom } };
    expect(await isInstalledOpenBotPath(join(home, ".config", "openbot", "x"), withOverride)).toBe(true);
    expect(await isInstalledOpenBotPath(join(custom, "OpenBot", "x"), withOverride)).toBe(true);
  });

  it("matches the installed OpenBot's real names only", async () => {
    expect(await isInstalledOpenBotPath(join(home, ".config", "OpenBot Dev", "x"), environment)).toBe(true);
    expect(await isInstalledOpenBotPath(join(home, ".config", "openbot-container", "x"), environment)).toBe(true);
    expect(await isInstalledOpenBotPath(join(home, ".config", "openbotanical", "x"), environment)).toBe(false);
  });
});

describe("workspace path aliases", () => {
  let root = "";
  let previousHome: string | undefined;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "e6-alias-")));
    previousHome = process.env.HOME;
    process.env.HOME = root;
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(root, { recursive: true, force: true });
  });

  const shared = () => join(root, "E6", "Shared");
  const workspace = () => join(root, "E6", "Agents", "agent-a");

  it("maps ~/OpenBot paths into E6", () => {
    expect(workspacePathFromInput(workspace(), "agent-a", "~/OpenBot/Downloads/example.txt")).toBe(
      join(root, "E6", "Downloads", "example.txt"),
    );
    expect(workspacePathFromInput(workspace(), "agent-a", "~/OpenBot/Agents/agent-b/x")).toBe(
      join(root, "E6", "Agents", "agent-b", "x"),
    );
    expect(sharedPathFromInput(shared(), "OpenBot/Shared/x")).toBe(join(shared(), "x"));
    expect(isSharedPathReference("$HOME/OpenBot/Shared/x")).toBe(true);
  });

  it("refuses an alias suffix that leaves its root", () => {
    expect(() => sharedPathFromInput(shared(), "~/E6/Shared/../../OpenBot/x")).toThrow();
    expect(() => sharedPathFromInput(shared(), "~/OpenBot/Shared/../../x")).toThrow();
    expect(() => workspacePathFromInput(workspace(), "agent-a", "~/E6/Downloads/../../OpenBot/x")).toThrow();
    expect(() => workspacePathFromInput(workspace(), "agent-a", "~/E6/Agents/agent-a/../../../x")).toThrow();
  });

  it("keeps a raw absolute path as written for the guard to judge", () => {
    const written = join(root, "OpenBot", "Shared", "x");
    expect(workspacePathFromInput(workspace(), "agent-a", written)).toBe(written);
  });
});
