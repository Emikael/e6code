import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { OWNER_FILE } from "./agent-channel-create-root";

const OUT = resolve(import.meta.dirname, "../.openbot-build/agent-channel-create-root-e2e");
const launcher = resolve(import.meta.dirname, "agent-channel-create-root.ts");
const sandbox = realpathSync(mkdtempSync(join(tmpdir(), "channel-root-check-")));
const sandboxEntry = lstatSync(sandbox);
const sandboxOwner = randomUUID();
writeFileSync(join(sandbox, OWNER_FILE), sandboxOwner, { flag: "wx" });
const standIn = join(sandbox, "stand-in.ts");

const STAND_IN = `import { copyFileSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { enterOwnedRoot, OWNER_FILE } from ${JSON.stringify(launcher)};

const root = await enterOwnedRoot(import.meta.filename);
const authority = Object.keys(process.env).filter((name) => name.startsWith("CHANNEL_CREATE_E2E_"));
writeFileSync(process.env.CHECK_SEEN ?? "", JSON.stringify({ root, home: homedir(), authority }));
writeFileSync(join(root, "child-file"), "written by the child");
if (process.env.CHECK_MODE === "change-owner") writeFileSync(join(root, OWNER_FILE), "someone else");
if (process.env.CHECK_MODE === "link-root") {
  renameSync(root, root + "-moved");
  symlinkSync(process.env.CHECK_TARGET ?? "", root);
}
if (process.env.CHECK_MODE === "replace-root") {
  renameSync(root, root + "-moved");
  mkdirSync(root);
  copyFileSync(join(root + "-moved", OWNER_FILE), join(root, OWNER_FILE));
}
`;

const checks: { name: string; passed: boolean; detail: string }[] = [];

function snapshot(folder: string): string {
  try {
    return readdirSync(folder, { recursive: true, encoding: "utf8" })
      .sort()
      .map((entry) => {
        const path = join(folder, entry);
        return statSync(path).isDirectory() ? `${entry}/` : `${entry}=${readFileSync(path, "utf8")}`;
      })
      .join("\n");
  } catch {
    return "(gone)";
  }
}

function removeSandbox() {
  const found = lstatSync(sandbox, { throwIfNoEntry: false });
  if (
    found?.isDirectory() &&
    found.dev === sandboxEntry.dev &&
    found.ino === sandboxEntry.ino &&
    dirname(realpathSync(sandbox)) === realpathSync(tmpdir()) &&
    readFileSync(join(sandbox, OWNER_FILE), "utf8") === sandboxOwner
  )
    rmSync(sandbox, { recursive: true, force: true });
  else process.stderr.write(`Left ${sandbox} in place: it is not provably the folder that this run created.\n`);
}

function setUp(name: string) {
  const base = join(sandbox, name);
  const temp = join(base, "temp");
  const userFolder = join(base, "user-folder");
  mkdirSync(temp, { recursive: true });
  mkdirSync(join(userFolder, "photos"), { recursive: true });
  writeFileSync(join(userFolder, "keep.txt"), "keep me");
  writeFileSync(join(userFolder, "photos", "one.txt"), "and me");
  return { temp, userFolder, seen: join(base, "seen.json") };
}

function launch(place: ReturnType<typeof setUp>, extra: Record<string, string>) {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith("CHANNEL_CREATE_E2E_")) delete env[name];
  const run = spawnSync(process.execPath, [standIn], {
    encoding: "utf8",
    env: { ...env, TMPDIR: place.temp, CHECK_SEEN: place.seen, ...extra },
  });
  let seen: { root: string; home: string; authority: string[] } | null = null;
  try {
    seen = JSON.parse(readFileSync(place.seen, "utf8"));
  } catch {}
  return { status: run.status, stderr: run.stderr, seen };
}

function forge(
  place: ReturnType<typeof setUp>,
  wrong: { name?: string; outside?: boolean; owner?: string | null; home?: boolean },
) {
  const folder = join(wrong.outside ? dirname(place.temp) : place.temp, wrong.name ?? "openbot-channel-create-forged");
  mkdirSync(join(folder, "home"), { recursive: true });
  writeFileSync(join(folder, "keep.txt"), "keep me");
  const owner = wrong.owner === undefined ? `${process.pid}:made-up` : wrong.owner;
  if (owner !== null) writeFileSync(join(folder, OWNER_FILE), owner);
  const env: Record<string, string> = { CHANNEL_CREATE_E2E_ROOT: folder, CHANNEL_CREATE_E2E_TOKEN: "made-up" };
  if (wrong.home !== false) env.HOME = join(folder, "home");
  return { folder, env };
}

function check(name: string, problems: (string | false)[]) {
  const found = problems.filter((problem) => problem !== false);
  checks.push({ name, passed: found.length === 0, detail: found.join("; ") });
}

function refused(name: string, prepare: (userFolder: string) => Record<string, string>) {
  const place = setUp(`refused-${checks.length}`);
  const extra = prepare(place.userFolder);
  const before = snapshot(place.userFolder);
  const run = launch(place, extra);
  const after = snapshot(place.userFolder);
  check(name, [
    after !== before && `the folder changed: ${after === "(gone)" ? "it was removed" : "entries differ"}`,
    run.status === 0 && "the run did not fail",
    run.seen !== null && "the script ran past the launcher",
    !run.stderr.includes("Refusing to start") && "no refusal message",
  ]);
}

try {
  writeFileSync(standIn, STAND_IN);

  refused("an inherited root that names an existing folder is never removed or written", (userFolder) => ({
    CHANNEL_CREATE_E2E_ROOT: userFolder,
  }));
  refused("an inherited root and token without an owner file are refused", (userFolder) => ({
    CHANNEL_CREATE_E2E_ROOT: userFolder,
    CHANNEL_CREATE_E2E_TOKEN: "made-up",
  }));
  refused("a token without a root is refused", () => ({ CHANNEL_CREATE_E2E_TOKEN: "made-up" }));

  const wrongInOneThing = [
    ["a folder name that is not this script's", { name: "someone-elses-folder" }],
    ["a folder outside the temp folder", { outside: true }],
    ["an owner file that names another process", { owner: "1:made-up" }],
    ["no owner file", { owner: null }],
    ["a process that does not run in the root's home", { home: false }],
  ] as const;
  for (const [what, wrong] of wrongInOneThing) {
    const place = setUp(`forged-${checks.length}`);
    const forged = forge(place, wrong);
    const before = snapshot(forged.folder);
    const run = launch(place, forged.env);
    check(`a forged root with everything right but ${what} is refused and left as it was`, [
      snapshot(forged.folder) !== before && "the folder changed",
      run.status === 0 && "the run did not fail",
      run.seen !== null && "the script ran past the launcher",
      !run.stderr.includes("Refusing to start") && "no refusal message",
    ]);
  }

  {
    const place = setUp("forged-all-right");
    const forged = forge(place, {});
    const run = launch(place, forged.env);
    check("a child never removes its root, also when every proof was forged", [
      run.seen === null && "the child did not run, so this case proves nothing",
      !snapshot(forged.folder).includes("keep.txt=keep me") && "the folder or its file is gone",
    ]);
  }

  {
    const place = setUp("normal");
    const bystander = join(place.temp, "openbot-channel-create-bystander");
    mkdirSync(bystander);
    writeFileSync(join(bystander, "keep.txt"), "keep me");
    const run = launch(place, {});
    const root = run.seen?.root ?? "";
    check("a normal run creates its own root in the temp folder and removes exactly that one", [
      run.status !== 0 && `exit ${run.status}: ${run.stderr.slice(0, 200)}`,
      run.seen === null && "the child did not run",
      (dirname(root) !== place.temp || !basename(root).startsWith("openbot-channel-create-")) && "unexpected root",
      run.seen?.home !== join(root, "home") && "the child's home is not inside the root",
      run.seen?.authority.length !== 0 && "the child passes the root or token on",
      snapshot(root) !== "(gone)" && "the root was not removed",
      snapshot(bystander) !== "keep.txt=keep me" && "a neighbour folder changed",
      readdirSync(place.temp).join() !== "openbot-channel-create-bystander" && "the temp folder has other leftovers",
    ]);
  }

  for (const [mode, name] of [
    ["change-owner", "the parent keeps a root whose owner file changed"],
    ["link-root", "the parent keeps a root that was swapped for a link, and the link's target"],
    ["replace-root", "the parent keeps another folder put at the root's path, also with a copied owner file"],
  ] as const) {
    const place = setUp(mode);
    const before = snapshot(place.userFolder);
    const run = launch(place, { CHECK_MODE: mode, CHECK_TARGET: place.userFolder });
    const root = run.seen?.root ?? "";
    check(name, [
      run.seen === null && "the child did not run",
      run.status === 0 && "the run did not fail",
      !readdirSync(place.temp).includes(basename(root)) && "the entry at the root's path was removed",
      snapshot(place.userFolder) !== before && "the other folder changed",
      !run.stderr.includes("Left ") && "no message that the folder was left",
    ]);
  }
} finally {
  const passed = checks.length === 13 && checks.every((entry) => entry.passed);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ checks, passed }, null, 2)}\n`);
  removeSandbox();
  for (const entry of checks)
    process.stdout.write(
      `${entry.passed ? "ok  " : "FAIL"} ${entry.name}${entry.passed ? "" : ` -> ${entry.detail}`}\n`,
    );
  process.stdout.write(`${passed ? "PASS" : "FAIL"} ${join(OUT, "report.json")}\n`);
  if (!passed) process.exitCode = 1;
}
