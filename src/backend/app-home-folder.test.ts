import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  type Stats,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Cause, Effect, Exit } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttachmentGateway, type AttachmentGatewayOptions } from "./agent/attachment-gateway";
import { handleChannelAgentTool } from "./agent/channel-agent-tools";
import {
  authorizedRealPath,
  isInstalledOpenBotPath,
  isInstalledOpenBotPathSync,
  isUnderIdentity,
} from "./app-home-folder";
import type { ChannelService } from "./channel-service";
import { createStagingFile } from "./exclusive-part-file";
import { isSharedPathReference, sharedPathFromInput, workspacePathFromInput } from "./workspace-paths";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, open: vi.fn(actual.open) };
});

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

describe("file-system identity", () => {
  it("runs under Node, which keeps the name it was given", () => {
    expect(process.versions.bun).toBeUndefined();
    expect(process.versions.node).toBeDefined();
  });

  it("finds a protected folder through any name that has its device and inode", async () => {
    const names = new Map([
      ["/real/OpenBot", "7:42"],
      ["/alias/home/OpenBot", "7:42"],
      ["/alias/home", "7:9"],
    ]);
    const identify = async (path: string) => names.get(path) ?? null;
    const protectedIds = new Set(["7:42"]);
    expect(await isUnderIdentity("/alias/home/OpenBot/Shared/new.txt", protectedIds, identify)).toBe(true);
    expect(await isUnderIdentity("/alias/home/E6/Shared/new.txt", protectedIds, identify)).toBe(false);
  });

  it.runIf(process.platform === "darwin" && existsSync("/System/Volumes/Data"))(
    "refuses a protected folder by its /System/Volumes/Data name as well as its normal name",
    async () => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), "e6-data-")));
      try {
        const home = join(root, "home");
        mkdirSync(join(home, "OpenBot", "Shared"), { recursive: true });
        writeFileSync(join(home, "OpenBot", "Shared", "secret.txt"), "private");
        const environment = { home, platform: process.platform, env: {} };
        const alternate = `/System/Volumes/Data${home}`;
        expect(realpathSync(alternate)).toBe(alternate);
        const aliasedHome = { home: alternate, platform: process.platform, env: {} };
        expect(await isInstalledOpenBotPath(join(home, "OpenBot", "Shared", "new.txt"), aliasedHome)).toBe(true);
        expect(isInstalledOpenBotPathSync(join(home, "OpenBot", "Shared", "new.txt"), aliasedHome)).toBe(true);
        for (const base of [home, alternate]) {
          expect(await isInstalledOpenBotPath(join(base, "OpenBot", "Shared", "secret.txt"), environment)).toBe(true);
          expect(await isInstalledOpenBotPath(join(base, "OpenBot", "Shared", "new.txt"), environment)).toBe(true);
          expect(isInstalledOpenBotPathSync(join(base, "OpenBot", "Shared", "secret.txt"), environment)).toBe(true);
          expect(await isInstalledOpenBotPath(join(base, "E6", "note.txt"), environment)).toBe(false);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );

  it("refuses a folder reached by a hard-to-spot alias when the home folder itself has another name", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "e6-alias-home-")));
    try {
      const real = join(root, "real-home");
      mkdirSync(join(real, "OpenBot"), { recursive: true });
      const alias = join(root, "alias-home");
      symlinkSync(real, alias);
      const environment = { home: real, platform: process.platform, env: {} };
      expect(await isInstalledOpenBotPath(join(alias, "OpenBot", "new.txt"), environment)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("staging files", () => {
  let folder = "";
  let previousHome: string | undefined;

  beforeEach(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), "e6-part-")));
    previousHome = process.env.HOME;
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(folder, { recursive: true, force: true });
  });

  it("creates its own unique staging file next to the destination", async () => {
    const destination = join(folder, "export.zip");
    const first = await createStagingFile(destination);
    const second = await createStagingFile(destination);
    await first.handle.close();
    await second.handle.close();
    expect(first.path).not.toBe(second.path);
    expect(dirname(first.path)).toBe(folder);
    expect(basename(first.path)).toMatch(/^\.e6-[0-9a-f]{16}\.part$/u);
    expect(readdirSync(folder).sort()).toEqual([basename(first.path), basename(second.path)].sort());
  });

  it("leaves an existing part file or link alone", async () => {
    const destination = join(folder, "export.zip");
    const target = join(folder, "target.txt");
    writeFileSync(target, "keep");
    writeFileSync(`${destination}.part`, "old export");
    symlinkSync(target, join(folder, "export.zip.link.part"));
    const staged = await createStagingFile(destination);
    await staged.handle.writeFile("new");
    await staged.handle.close();
    expect(readFileSync(`${destination}.part`, "utf8")).toBe("old export");
    expect(lstatSync(join(folder, "export.zip.link.part")).isSymbolicLink()).toBe(true);
    expect(readFileSync(target, "utf8")).toBe("keep");
    expect(readFileSync(staged.path, "utf8")).toBe("new");
  });

  it("keeps a destination name at the file-system limit working", async () => {
    const destination = join(folder, `${"a".repeat(251)}.zip`);
    const staged = await createStagingFile(destination);
    await staged.handle.writeFile("long");
    await staged.handle.close();
    renameSync(staged.path, destination);
    expect(readFileSync(destination, "utf8")).toBe("long");
  });

  it("refuses a destination inside OpenBot's folders and creates nothing", async () => {
    const home = join(folder, "home");
    mkdirSync(join(home, "OpenBot"), { recursive: true });
    process.env.HOME = home;
    await expect(createStagingFile(join(home, "OpenBot", "export.zip"))).rejects.toThrow(
      /installed OpenBot's folders/u,
    );
    expect(readdirSync(join(home, "OpenBot"))).toEqual([]);
  });
});

describe("authorized real path", () => {
  it("returns the real path that the guard checked", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "e6-real-")));
    try {
      const file = join(folder, "photo.jpg");
      writeFileSync(file, "x");
      const link = join(folder, "link.jpg");
      symlinkSync(file, link);
      expect(await authorizedRealPath(link)).toBe(file);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("the picture path of an agent tool", () => {
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  let root = "";
  let workspace = "";
  let protectedImage = "";
  let outsideImage = "";
  let sharedLink = "";
  let workspaceLink = "";
  let saved: Uint8Array | null = null;
  let created: Stats;
  const owner = randomUUID();

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "e6-picture-")));
    created = lstatSync(root);
    writeFileSync(join(root, "owner"), owner, { flag: "wx" });
    const home = join(root, "home");
    workspace = join(home, "E6", "Agents", "agent-a");
    const shared = join(home, "E6", "Shared");
    const openbot = join(home, "OpenBot", "Shared");
    for (const folder of [workspace, shared, openbot]) mkdirSync(folder, { recursive: true });
    protectedImage = join(openbot, "protected.png");
    outsideImage = join(root, "outside.png");
    sharedLink = join(shared, "linked.png");
    workspaceLink = join(workspace, "linked.png");
    for (const path of [protectedImage, outsideImage, join(workspace, "own.png")]) writeFileSync(path, PNG);
    for (const link of [sharedLink, workspaceLink]) symlinkSync(protectedImage, link);
    saved = null;
    vi.stubEnv("HOME", home);
    vi.mocked(open).mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    const found = lstatSync(root);
    const own =
      found.isDirectory() &&
      found.dev === created.dev &&
      found.ino === created.ino &&
      dirname(root) === realpathSync(tmpdir()) &&
      readFileSync(join(root, "owner"), "utf8") === owner;
    if (!own) throw new Error(`Left ${root} in place: it is not provably the folder that this test created.`);
    rmSync(root, { recursive: true, force: true });
  });

  function createChannel(imagePath: string) {
    const agent = { id: "agent-a", name: "A", workspacePath: workspace };
    const conversation: AttachmentGatewayOptions["conversation"] = Object.create(null);
    Object.assign(conversation, { requireKnownAgent: () => agent });
    const channel = { id: "channel-a", name: "n", members: [], archived: false };
    const channels: ChannelService = Object.create(null);
    Object.assign(channels, {
      agentSave: () => Effect.succeed(channel),
      setImage: (_id: string, image: { bytes: Uint8Array }) => {
        saved = image.bytes;
        return Effect.succeed(channel);
      },
    });
    const listAgents: Parameters<typeof handleChannelAgentTool>[2]["listAgents"] = () => {
      const summary = Object.assign(Object.create(null), agent);
      return [summary];
    };
    return Effect.runPromiseExit(
      handleChannelAgentTool(
        {
          threadId: "thread",
          turnId: "turn",
          callId: "call",
          namespace: "openbot",
          tool: "create_channel",
          arguments: { name: "n", memberAgentIds: [agent.id], imagePath },
        },
        agent.id,
        {
          channels,
          listAgents,
          decodeAvatar: null,
          attachments: new AttachmentGateway({
            conversation,
            mailbox: Object.create(null),
            sharedRoot: join(root, "home", "E6", "Shared"),
            hooks: { emit: () => {}, emitError: () => {} },
          }),
        },
      ),
    );
  }

  const text = (exit: Exit.Exit<unknown, unknown>) => (Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "succeeded");

  it.each([
    ["a file under OpenBot's folders", () => protectedImage],
    ["a link in Shared to it", () => sharedLink],
    ["a link in the agent's folder to it", () => workspaceLink],
  ])("refuses %s with the guard, before any open", async (_what, path) => {
    const exit = await createChannel(path());
    expect(open).not.toHaveBeenCalled();
    expect(text(exit)).toContain(`so it refuses ${path()}.`);
    expect(saved).toBeNull();
  });

  it("refuses a file outside the agent's folders and Shared, before any open", async () => {
    const exit = await createChannel(outsideImage);
    expect(open).not.toHaveBeenCalled();
    expect(text(exit)).toContain("the file is outside these folders");
    expect(saved).toBeNull();
  });

  it("opens and stores a file in the agent's own folder", async () => {
    expect(text(await createChannel("own.png"))).toBe("succeeded");
    expect(vi.mocked(open).mock.calls.map(([path]) => path)).toEqual([join(workspace, "own.png")]);
    expect(saved && Buffer.from(saved)).toEqual(PNG);
  });
});
