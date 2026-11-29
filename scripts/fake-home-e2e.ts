import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { createOwnedTempFolder, OWNER_FILE, ROOT_PREFIX, ROOT_VARIABLE, TOKEN_VARIABLE } from "./fake-home";
import { helperUseProblems, ownHomeRestarts, runtimeHomeWrites, type WriteForm } from "./fake-home-scan";

const OUT = resolve(import.meta.dirname, "../.openbot-build/fake-home-e2e");
const HELPER = resolve(import.meta.dirname, "fake-home");
const ENTER = resolve(import.meta.dirname, "fake-home-enter");
const BACKEND = resolve(import.meta.dirname, "../src/backend");
const pinnedBun: string = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"),
).packageManager;
const OVERRIDES = ["CODEX_HOME", "CLAUDE_CONFIG_DIR", "XDG_CONFIG_HOME", "CLINE_DIR"];
const EXPECTED_CHECKS = 40;
const LONG_RUN_MS = 8_000;
const IGNORING_RUN_MS = 15_000;
const SECOND_SIGNAL_MS = 3_000;
const STOP_DEADLINE_MS = 20_000;

const sandboxFolder = createOwnedTempFolder("fake-home-check-");
const sandbox = realpathSync(sandboxFolder.path);

const MARKER = `import { appendFileSync } from "node:fs";
import { homedir } from "node:os";

appendFileSync(process.env.CHECK_MARKS ?? "", homedir() + "\\n");
export const marked = true;
`;

const PRELOAD = `import { appendFileSync } from "node:fs";
import { homedir } from "node:os";

const seen = ${JSON.stringify(OVERRIDES)}.filter((name) => process.env[name] !== undefined);
appendFileSync(process.env.CHECK_MARKS + ".preload", JSON.stringify({ home: homedir(), seen }) + "\\n");
`;

const STAND_IN = `import ${JSON.stringify(ENTER)};
import { spawn } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { OWNER_FILE } from ${JSON.stringify(HELPER)};
import "./marker";
import { fakeHome } from ${JSON.stringify(ENTER)};

const { root, home } = fakeHome;
const seen = {
  root,
  home,
  homedir: homedir(),
  argv: process.argv.slice(2),
  authority: Object.keys(process.env).filter((name) => name.startsWith("E6_FAKE_HOME_")),
  overrides: ${JSON.stringify(OVERRIDES)}.filter((name) => process.env[name] !== undefined),
};
writeFileSync(process.env.CHECK_SEEN ?? "", JSON.stringify(seen));
writeFileSync(join(root, "child-file"), "written by the child");
const mode = process.env.CHECK_MODE;
if (mode === "change-owner") writeFileSync(join(root, OWNER_FILE), "someone else");
if (mode === "link-root") {
  renameSync(root, root + "-moved");
  symlinkSync(process.env.CHECK_TARGET ?? "", root);
}
if (mode === "replace-root") {
  renameSync(root, root + "-moved");
  mkdirSync(root);
  copyFileSync(join(root + "-moved", OWNER_FILE), join(root, OWNER_FILE));
}
if (mode === "exit-7") process.exit(7);
if (mode === "exit-143") process.exit(143);
if (mode === "kill-self") {
  const own = process.env.CHECK_SIGNAL as NodeJS.Signals;
  if (own !== "SIGKILL") {
    const nothing = () => {};
    process.on(own, nothing);
    process.removeListener(own, nothing);
  }
  process.kill(process.pid, own);
  await new Promise((done) => setTimeout(done, 2_000));
}
if (mode?.startsWith("long")) {
  const marks = process.env.CHECK_SEEN ?? "";
  const stubbornPid = join(root, "stubborn.pid");
  const listener = 'trap "echo TERM > \\"$0.heard\\"; exit 0" TERM; sleep 30 & echo $$ > "$0"; wait';
  const listenerPid = marks + ".listener";
  const grandchild =
    mode === "long-listener"
      ? spawn("/bin/sh", ["-c", listener, listenerPid], { stdio: "ignore" })
      : mode === "long-stubborn"
      ? spawn("/bin/sh", ["-c", "trap '' INT TERM HUP QUIT ALRM; sleep 30 & echo $! > \\"$0\\"; wait", stubbornPid], { stdio: "ignore" })
      : spawn("/bin/sleep", ["30"], { stdio: "ignore" });
  const pids = [process.pid, grandchild.pid];
  if (mode === "long-listener") {
    while (!existsSync(listenerPid) || !readFileSync(listenerPid, "utf8").endsWith("\\n"))
      await new Promise((done) => setTimeout(done, 20));
  }
  if (mode === "long-stubborn") {
    while (!existsSync(stubbornPid) || !readFileSync(stubbornPid, "utf8").endsWith("\\n"))
      await new Promise((done) => setTimeout(done, 20));
    pids.push(Number(readFileSync(stubbornPid, "utf8")));
  }
  if (mode === "long-ignores") {
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => {});
  }
  if (mode === "long-then-usr1") process.on("SIGTERM", () => process.kill(process.pid, "SIGUSR1"));
  if (mode === "long-handles") {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, async () => {
        appendFileSync(marks + ".signals", signal + "\\n");
        await new Promise((done) => setTimeout(done, 400));
        writeFileSync(marks + ".teardown", JSON.stringify({ rootThere: existsSync(join(root, "child-file")) }));
        grandchild.kill("SIGKILL");
        process.exit(0);
      });
  }
  writeFileSync(marks + ".pids", JSON.stringify(pids));
  await new Promise((done) => setTimeout(done, Number(process.env.CHECK_LONG_RUN_MS)));
  writeFileSync(marks + ".finished", "the child finished its work");
  grandchild.kill("SIGKILL");
  process.exit(0);
}
`;

const APP_STAND_IN = `import ${JSON.stringify(ENTER)};
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fakeHome } from ${JSON.stringify(ENTER)};

const backend = ${JSON.stringify(BACKEND)};
const { homeSkillRoot } = await import(backend + "/home-skills");
const { codexHomeDirectory, grokHomeDirectory } = await import(backend + "/process-confinement");
const { workspacePathFromInput } = await import(backend + "/workspace-paths");
const { isInstalledOpenBotPath, isInstalledOpenBotPathSync } = await import(backend + "/app-home-folder");
const { home } = fakeHome;
const answers = {
  "os.homedir()": homedir(),
  "homeSkillRoot()": homeSkillRoot(),
  "codexHomeDirectory()": codexHomeDirectory(),
  "grokHomeDirectory()": grokHomeDirectory(),
  "the ~/E6 lookup": workspacePathFromInput(join(home, "E6", "Agents", "agent-a"), "agent-a", "~/E6/Downloads/a.txt"),
};
const guard = {
  madeUpOpenBot: isInstalledOpenBotPathSync(join(home, "OpenBot", "Shared", "a.txt")),
  madeUpOpenBotAsync: await isInstalledOpenBotPath(join(home, "OpenBot", "Shared", "a.txt")),
  madeUpE6: isInstalledOpenBotPathSync(join(home, "E6", "Shared", "a.txt")),
};
const left = ${JSON.stringify(OVERRIDES)}.filter((name) => process.env[name] !== undefined);
const result = { home, answers, guard, overridesLeft: left, userProfile: process.env.USERPROFILE };
writeFileSync(process.env.CHECK_SEEN ?? "", JSON.stringify(result));
`;

const OWNED_STAND_IN = `import { copyFileSync, existsSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createOwnedTempFolder, OWNER_FILE } from ${JSON.stringify(`${HELPER}.ts`)};

const temp = process.env.TMPDIR;
const external = process.env.CHECK_TARGET;
const results = {};
const make = () => {
  const folder = createOwnedTempFolder("owned-");
  writeFileSync(join(folder.path, "made.txt"), "made here");
  return folder;
};
const neighbour = join(temp, "owned-neighbour");
mkdirSync(neighbour);
writeFileSync(join(neighbour, "keep.txt"), "keep me");

let folder = make();
results.removesItsOwn = folder.remove() === true && !existsSync(folder.path);
results.removesOnce = folder.remove() === false;
results.keepsNeighbour = existsSync(join(neighbour, "keep.txt"));

folder = make();
writeFileSync(join(folder.path, OWNER_FILE), "someone else");
results.keepsChangedOwner = folder.remove() === false && existsSync(join(folder.path, "made.txt"));

folder = make();
renameSync(folder.path, folder.path + "-moved");
results.keepsMoved = folder.remove() === false && existsSync(join(folder.path + "-moved", "made.txt"));

folder = make();
renameSync(folder.path, folder.path + "-moved");
mkdirSync(folder.path);
copyFileSync(join(folder.path + "-moved", OWNER_FILE), join(folder.path, OWNER_FILE));
writeFileSync(join(folder.path, "theirs.txt"), "theirs");
results.keepsReplacement = folder.remove() === false && existsSync(join(folder.path, "theirs.txt"));

folder = make();
renameSync(folder.path, folder.path + "-moved");
symlinkSync(external, folder.path);
results.keepsLinkAndTarget = folder.remove() === false && existsSync(join(external, "keep.txt")) && existsSync(folder.path);

folder = make();
const elsewhere = join(temp, "elsewhere");
mkdirSync(elsewhere);
process.env.TMPDIR = elsewhere;
results.keepsOutsideTempFolder = folder.remove() === false && existsSync(join(folder.path, "made.txt"));

writeFileSync(process.env.CHECK_SEEN, JSON.stringify(results));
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

function setUp(name: string) {
  const base = join(sandbox, name);
  const temp = join(base, "temp");
  const userFolder = join(base, "user-folder");
  mkdirSync(temp, { recursive: true });
  mkdirSync(join(userFolder, "photos"), { recursive: true });
  writeFileSync(join(userFolder, "keep.txt"), "keep me");
  writeFileSync(join(userFolder, "photos", "one.txt"), "and me");
  return { temp, userFolder, seen: join(base, "seen.json"), marks: join(base, "marks.txt") };
}

type Place = ReturnType<typeof setUp>;

function environment(place: Place, extra: Record<string, string>) {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env[ROOT_VARIABLE];
  delete env[TOKEN_VARIABLE];
  return {
    ...env,
    BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
    TMPDIR: place.temp,
    CHECK_SEEN: place.seen,
    CHECK_MARKS: place.marks,
    ...extra,
  };
}

function read<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

interface Seen {
  root: string;
  home: string;
  homedir: string;
  argv: string[];
  authority: string[];
  overrides: string[];
}

function launch(place: Place, extra: Record<string, string>, script = "stand-in.ts", args: string[] = []) {
  const run = spawnSync(process.execPath, [join(sandbox, script), ...args], {
    encoding: "utf8",
    env: environment(place, extra),
  });
  return { status: run.status, signal: run.signal, stderr: run.stderr, seen: read<Seen>(place.seen) };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const pause = (milliseconds: number) => new Promise<null>((done) => setTimeout(() => done(null), milliseconds));

async function until(condition: () => boolean, milliseconds: number): Promise<boolean> {
  const deadline = Date.now() + milliseconds;
  while (!condition() && Date.now() < deadline) await pause(25);
  return condition();
}

async function stopLongRun(
  label: string,
  mode: string,
  signal: NodeJS.Signals,
  target: "first" | "group",
  options: { runMs?: number; again?: NodeJS.Signals } = {},
) {
  const place = setUp(label);
  const first = spawn(process.execPath, [join(sandbox, "stand-in.ts")], {
    stdio: "ignore",
    detached: target === "group",
    env: environment(place, { CHECK_MODE: mode, CHECK_LONG_RUN_MS: String(options.runMs ?? LONG_RUN_MS) }),
  });
  const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) =>
    first.once("exit", (code, endedBy) => done({ code, signal: endedBy })),
  );
  const pidsFile = `${place.seen}.pids`;
  await until(() => read(pidsFile) !== null, 20_000);
  const pids = read<number[]>(pidsFile) ?? [];
  const id = first.pid ?? 0;
  if (id > 1 && pids.length > 0) process.kill(target === "group" ? -id : id, signal);
  const signalled = Date.now();
  if (options.again) {
    await pause(SECOND_SIGNAL_MS);
    first.kill(options.again);
  }
  const inTime = await Promise.race([ended, pause(STOP_DEADLINE_MS)]);
  const tookMs = Date.now() - signalled;
  if (inTime === null) first.kill("SIGKILL");
  const outcome = inTime ?? (await ended);
  await until(() => !pids.some(alive), 3_000);
  const survivors = pids.filter(alive);
  for (const pid of survivors) process.kill(pid, "SIGKILL");
  const lines = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").trim().split("\n") : []);
  return {
    started: pids.length > 0,
    inTime: inTime !== null,
    tookMs,
    outcome,
    survivors,
    finished: existsSync(`${place.seen}.finished`),
    signals: lines(`${place.seen}.signals`),
    teardown: read<{ rootThere: boolean }>(`${place.seen}.teardown`),
    heard: lines(`${place.seen}.listener.heard`),
    roots: readdirSync(place.temp).length,
  };
}

type Stopped = Awaited<ReturnType<typeof stopLongRun>>;

const stoppedCleanly = (run: Stopped, signal: NodeJS.Signals): (string | false)[] => [
  !run.started && "the script did not start",
  !run.inTime && "the first process did not end in time",
  run.finished && "the script finished its long work",
  run.outcome.signal !== signal && `the caller got exit ${run.outcome.code}, signal ${run.outcome.signal}`,
  run.survivors.length > 0 && `${run.survivors.length} processes were still running`,
  run.roots !== 0 && "the made-up home was not removed",
];

function forge(place: Place, wrong: { name?: string; outside?: boolean; owner?: string | null; home?: boolean }) {
  const folder = join(wrong.outside ? dirname(place.temp) : place.temp, wrong.name ?? `${ROOT_PREFIX}forged`);
  mkdirSync(join(folder, "home"), { recursive: true });
  writeFileSync(join(folder, "keep.txt"), "keep me");
  const owner = wrong.owner === undefined ? `${process.pid}:made-up` : wrong.owner;
  if (owner !== null) writeFileSync(join(folder, OWNER_FILE), owner);
  const env: Record<string, string> = { [ROOT_VARIABLE]: folder, [TOKEN_VARIABLE]: "made-up" };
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
    run.seen !== null && "the script ran past the helper",
    !run.stderr.includes("Refusing to start") && "no refusal message",
  ]);
}

const isRoot = (place: Place, root: string) => dirname(root) === place.temp && basename(root).startsWith(ROOT_PREFIX);

try {
  writeFileSync(join(sandbox, "marker.ts"), MARKER);
  writeFileSync(join(sandbox, "stand-in.ts"), STAND_IN);
  writeFileSync(join(sandbox, "preload.ts"), PRELOAD);
  writeFileSync(join(sandbox, "app-stand-in.ts"), APP_STAND_IN);
  writeFileSync(join(sandbox, "owned-stand-in.ts"), OWNED_STAND_IN);

  refused("an inherited root that names an existing folder is never removed or written", (userFolder) => ({
    [ROOT_VARIABLE]: userFolder,
  }));
  refused("an inherited root and token without an owner file are refused", (userFolder) => ({
    [ROOT_VARIABLE]: userFolder,
    [TOKEN_VARIABLE]: "made-up",
  }));
  refused("a token without a root is refused", () => ({ [TOKEN_VARIABLE]: "made-up" }));

  const wrongInOneThing = [
    ["a folder name that is not the helper's", { name: "someone-elses-folder" }],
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
      snapshot(forged.folder) !== before &&
        `the folder changed: ${snapshot(forged.folder)
          .split("\n")
          .filter((line) => !before.split("\n").includes(line))
          .map((line) => line.split("=")[0])
          .slice(0, 4)
          .join(", ")}`,
      run.status === 0 && "the run did not fail",
      run.seen !== null && "the script ran past the helper",
      !run.stderr.includes("Refusing to start") && "no refusal message",
    ]);
  }

  {
    const place = setUp("forged-all-right");
    const forged = forge(place, {});
    const overrides = Object.fromEntries(OVERRIDES.map((name) => [name, place.userFolder]));
    const run = launch(place, { ...forged.env, ...overrides });
    check("a child never removes its root, also when every proof was forged, and still drops folder variables", [
      run.seen === null && "the child did not run, so this case proves nothing",
      run.seen?.overrides.length !== 0 && "the child kept an inherited folder variable",
      !snapshot(forged.folder).includes("keep.txt=keep me") && "the folder or its file is gone",
    ]);
  }

  {
    const place = setUp("normal");
    const bystander = join(place.temp, `${ROOT_PREFIX}bystander`);
    mkdirSync(bystander);
    writeFileSync(join(bystander, "keep.txt"), "keep me");
    const run = launch(place, {});
    const root = run.seen?.root ?? "";
    check("a normal run creates its own root in the temp folder and removes exactly that one", [
      run.status !== 0 && `exit ${run.status}: ${run.stderr.slice(0, 300)}`,
      run.seen === null && "the child did not run",
      !isRoot(place, root) && "unexpected root",
      (run.seen?.home !== join(root, "home") || run.seen?.homedir !== join(root, "home")) &&
        "the child's home is not inside the root",
      run.seen?.authority.length !== 0 && "the child passes the root or token on",
      snapshot(root) !== "(gone)" && "the root was not removed",
      snapshot(bystander) !== "keep.txt=keep me" && "a neighbour folder changed",
      readdirSync(place.temp).join() !== `${ROOT_PREFIX}bystander` && "the temp folder has other leftovers",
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

  {
    const place = setUp("arguments");
    const args = ["--model=one", "two words", "--", "-x"];
    const run = launch(place, { CHECK_MODE: "exit-7" }, "stand-in.ts", args);
    check("the script gets its arguments, the caller gets its exit code, and the root is removed", [
      JSON.stringify(run.seen?.argv) !== JSON.stringify(args) && `arguments: ${JSON.stringify(run.seen?.argv)}`,
      run.status !== 7 && `exit ${run.status}`,
      readdirSync(place.temp).length !== 0 && "the temp folder has leftovers",
    ]);
  }

  {
    const wrong = (["SIGKILL", "SIGTERM", "SIGINT", "SIGPIPE"] as const).flatMap((own) => {
      const place = setUp(`killed-${own}`);
      const run = launch(place, { CHECK_MODE: "kill-self", CHECK_SIGNAL: own });
      const left = readdirSync(place.temp).length;
      if (run.seen !== null && run.signal === own && left === 0) return [];
      return [`${own}: exit ${run.status}, signal ${run.signal}, ${left} temp entries`];
    });
    check("a script that a signal of its own ends makes the caller end by that signal, and the root is removed", [
      wrong.length > 0 && wrong.join(" | "),
    ]);
  }

  {
    const place = setUp("killed-unlisted");
    const run = launch(place, { CHECK_MODE: "kill-self", CHECK_SIGNAL: "SIGUSR1" });
    check("for a signal that Bun may misname, the run fails with the reported name and ends by no signal", [
      run.seen === null && "the child did not run",
      (run.status !== 1 || run.signal !== null) && `exit ${run.status}, signal ${run.signal}`,
      !/ended by a signal that Bun reports as SIG[A-Z0-9]+\./u.test(run.stderr) &&
        `no message with the reported name: ${run.stderr.slice(0, 200)}`,
      readdirSync(place.temp).length !== 0 && "the temp folder has leftovers",
    ]);
  }

  {
    const place = setUp("exit-143");
    const run = launch(place, { CHECK_MODE: "exit-143" });
    check("a script that only exits with 143 stays a plain exit, not a signal", [
      run.seen === null && "the child did not run",
      (run.status !== 143 || run.signal !== null) && `exit ${run.status}, signal ${run.signal}`,
      readdirSync(place.temp).length !== 0 && "the temp folder has leftovers",
    ]);
  }

  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP", "SIGALRM"] as const) {
    const run = await stopLongRun(`stop-${signal}`, "long", signal, "first");
    check(
      `${signal} to the first process alone stops the script and its child, removes the home, and is not a success`,
      stoppedCleanly(run, signal),
    );
  }

  {
    const run = await stopLongRun("ignored", "long-ignores", "SIGTERM", "first", { runMs: IGNORING_RUN_MS });
    check("a script that ignores the signal is killed 5 seconds after it, and the run ends by that signal", [
      ...stoppedCleanly(run, "SIGTERM"),
      (run.tookMs < 4_500 || run.tookMs > 9_000) && `the run took ${run.tookMs} ms after the signal`,
    ]);
  }

  {
    const run = await stopLongRun("ignored-twice", "long-ignores", "SIGTERM", "first", {
      runMs: IGNORING_RUN_MS,
      again: "SIGINT",
    });
    check("the 5 seconds count from the first stop signal: a later one does not restart them or change the result", [
      ...stoppedCleanly(run, "SIGTERM"),
      (run.tookMs < 4_500 || run.tookMs > 7_500) && `the run took ${run.tookMs} ms after the first signal`,
    ]);
  }

  {
    const run = await stopLongRun("then-usr1", "long-then-usr1", "SIGTERM", "first");
    check("a stop signal still ends the caller when the script then dies by a signal that Bun may misname", [
      ...stoppedCleanly(run, "SIGTERM"),
    ]);
  }

  {
    const run = await stopLongRun("handled", "long-handles", "SIGTERM", "first");
    check("a script that handles the signal and exits 0 finishes its teardown first, and the run still fails", [
      ...stoppedCleanly(run, "SIGTERM"),
      run.teardown?.rootThere !== true && "the script's teardown did not finish while its home was there",
    ]);
  }

  {
    const run = await stopLongRun("group", "long-handles", "SIGINT", "group");
    check("a stop signal to the caller's whole group reaches the script exactly once", [
      ...stoppedCleanly(run, "SIGINT"),
      run.signals.join() !== "SIGINT" && `the script got: ${run.signals.join() || "nothing"}`,
    ]);
  }

  {
    const run = await stopLongRun("listener", "long-listener", "SIGTERM", "first");
    check("the signal also reaches a program that the script started, so that it can clean up", [
      ...stoppedCleanly(run, "SIGTERM"),
      run.heard.join() !== "TERM" && `the started program got: ${run.heard.join() || "no stop signal"}`,
    ]);
  }

  {
    const run = await stopLongRun("stubborn", "long-stubborn", "SIGTERM", "first");
    check("a process that the script started and that ignores the signal is ended before the home is removed", [
      ...stoppedCleanly(run, "SIGTERM"),
    ]);
  }

  for (const target of ["first", "group"] as const) {
    const run = await stopLongRun(`kill-${target}`, "long", "SIGKILL", target);
    const what = target === "first" ? "the first process alone" : "the caller's whole group";
    check(`after KILL to ${what}, the script and its child end, and the home is left`, [
      !run.started && "the script did not start",
      run.finished && "the script finished its long work",
      run.outcome.signal !== "SIGKILL" && `the caller got exit ${run.outcome.code}, signal ${run.outcome.signal}`,
      run.survivors.length > 0 && `${run.survivors.length} processes were still running`,
      run.roots !== 1 && `${run.roots} entries in the temp folder`,
    ]);
  }

  {
    const place = setUp("no-replace");
    writeFileSync(join(sandbox, "no-replace.ts"), "Object.assign(process, { execve: undefined });\n");
    const run = spawnSync(
      process.execPath,
      ["--preload", join(sandbox, "no-replace.ts"), join(sandbox, "stand-in.ts")],
      {
        encoding: "utf8",
        env: environment(place, {}),
      },
    );
    check("where Bun cannot replace its own process, the helper refuses and runs nothing", [
      run.status === 0 && "the run did not fail",
      read(place.seen) !== null && "the script ran",
      readdirSync(place.temp).length !== 0 && "the temp folder has entries",
      !run.stderr.includes(`Bun ${process.versions.bun} has no process.execve`) &&
        "the message does not name the running Bun",
      !run.stderr.includes(`The repository pins ${pinnedBun}`) && "the message does not name the pinned Bun",
      !run.stderr.includes("Nothing was changed.") && "the message does not say that nothing changed",
    ]);
  }

  {
    const place = setUp("static-imports");
    const run = launch(place, {});
    const marks = existsSync(place.marks) ? readFileSync(place.marks, "utf8").trim().split("\n") : [];
    check("a module imported after the helper runs only in the child, with the made-up home", [
      run.status !== 0 && `exit ${run.status}`,
      marks.length !== 1 && `ran ${marks.length} times`,
      marks[0] !== run.seen?.home && "ran with another home",
    ]);
  }

  {
    const place = setUp("preload");
    const overrides = Object.fromEntries(OVERRIDES.map((name) => [name, place.userFolder]));
    const run = spawnSync(process.execPath, ["--preload", join(sandbox, "preload.ts"), join(sandbox, "stand-in.ts")], {
      encoding: "utf8",
      env: environment(place, overrides),
    });
    const loads: { home: string; seen: string[] }[] = existsSync(`${place.marks}.preload`)
      ? readFileSync(`${place.marks}.preload`, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : [];
    const child = loads.at(-1);
    check("Bun's own options are kept, and nothing in the child ever sees an inherited folder variable", [
      run.status !== 0 && `exit ${run.status}: ${run.stderr.slice(0, 300)}`,
      loads.length !== 2 && `the preload ran ${loads.length} times`,
      child?.home !== read<Seen>(place.seen)?.home && "the preload did not run with the made-up home",
      child?.seen.length !== 0 && `the child's preload saw: ${child?.seen.join(", ")}`,
    ]);
  }

  {
    const place = setUp("app-home");
    const overrides = Object.fromEntries(OVERRIDES.map((name) => [name, place.userFolder]));
    const run = launch(place, overrides, "app-stand-in.ts");
    const result = read<{
      home: string;
      answers: Record<string, string>;
      guard: Record<string, boolean>;
      overridesLeft: string[];
      userProfile: string;
    }>(place.seen);
    const outside = Object.entries(result?.answers ?? {}).filter(([, path]) => !path.startsWith(`${result?.home}/`));
    const wrong = outside.filter(([name, path]) => !(name === "os.homedir()" && path === result?.home));
    check("under the helper, the app's home-folder functions and its guard use the made-up home", [
      run.status !== 0 && `exit ${run.status}: ${run.stderr.slice(0, 600)}`,
      Object.keys(result?.answers ?? {}).length !== 5 && "the functions did not all answer",
      wrong.length > 0 && `outside the made-up home: ${wrong.map(([name]) => name).join(", ")}`,
      !result?.guard.madeUpOpenBot && "the guard does not refuse the made-up OpenBot folder",
      !result?.guard.madeUpOpenBotAsync && "the async guard does not refuse the made-up OpenBot folder",
      result?.guard.madeUpE6 !== false && "the guard refuses the made-up E6 folder",
      result?.overridesLeft.length !== 0 && `inherited folder variables left: ${result?.overridesLeft.join(", ")}`,
      result?.userProfile !== result?.home && "USERPROFILE is not the made-up home",
    ]);
  }

  {
    const writes: [string, WriteForm][] = [
      ["process.env.HOME = x;", "assigns HOME"],
      ['process.env["USERPROFILE"] ??= x;', "assigns HOME"],
      ["const env = process.env; env.HOME = x;", "assigns HOME"],
      ["const { env } = process; env.HOME = x;", "assigns HOME"],
      ["Bun.env.HOME = x;", "assigns HOME"],
      ["process.env = {};", "replaces process.env"],
      ["Object.assign(process.env, { HOME: x });", "assigns HOME"],
      ["Object.assign(process.env, make());", "copies into process.env"],
      ["Object.assign(process.env, { A: 1, ...saved });", "copies into process.env"],
      ['Reflect.set(process.env, "HOME", x);', "assigns HOME"],
      ['Object.defineProperty(process.env, "HOME", {});', "assigns HOME"],
      ["process.env[name] = x;", "assigns a computed variable name"],
      [`process.env[\`HO\${rest}\`] = x;`, "assigns a computed variable name"],
      [
        'for (const [name] of [["HOME", "h"], ["XDG_CONFIG_HOME", "c"]] as const) process.env[name] = x;',
        "assigns HOME",
      ],
      [
        "const saved = { HOME: 1 }; for (const [key, value] of Object.entries(saved)) process.env[key] = value;",
        "assigns HOME",
      ],
      ['const KEY = "HOME"; process.env[KEY] = x;', "assigns HOME"],
      ['import { env } from "node:process"; env.HOME = x;', "assigns HOME"],
      ['import { env as variables } from "process"; variables.HOME = x;', "assigns HOME"],
      ["globalThis.process.env.HOME = x;", "assigns HOME"],
      ["globalThis.process.env = {};", "replaces process.env"],
    ];
    const missed = writes.filter(([source, form]) => {
      const found = runtimeHomeWrites(source, "sample.ts");
      return found.length !== 1 || found[0]?.form !== form;
    });
    check("the guard finds each form of a HOME change in the running script", [
      missed.length > 0 && `missed: ${missed.map(([source]) => source).join(" | ")}`,
    ]);
  }

  {
    const harmless = [
      "const env = { ...process.env }; env.HOME = x;",
      'spawn("a", [], { env: { ...process.env, HOME: x } });',
      "Object.assign(process.env, { CODEX_HOME: x });",
      "delete process.env.HOME;",
      'const saved = { GEMINI_HOME: 1 }; for (const [key] of Object.entries(saved)) process.env[key] = "1";',
      'const names = ["A_PATH", "B_PATH"]; const saved = names.map((name) => [name, 1] as const); for (const [name] of saved) process.env[name] = "1";',
      'process.env[codex ? "A_PATH" : "B_PATH"] = x;',
      `process.env[\`OPENBOT_\${provider}_PATH\`] = x;`,
      'const text = "process.env.HOME = 1";',
    ];
    const flagged = harmless.filter((source) => runtimeHomeWrites(source, "sample.ts").length > 0);
    const first = 'import "./fake-home-enter";\nimport { fakeHome } from "./fake-home-enter";\n';
    const uses: [string, number][] = [
      [`${first}await rm(join(fakeHome.root, "cache"));`, 0],
      ["await rm(root, { recursive: true });", 0],
      ['import { fakeHome } from "./fake-home-enter";\n', 1],
      ['import { join } from "node:path";\nimport "./fake-home-enter";\n', 1],
      [`const early = 1;\n${first}`, 1],
      [`${first}const { root } = fakeHome;\nawait rm(root, { recursive: true, force: true });`, 1],
      [`${first}rmSync(fakeHome.home, { recursive: true });`, 1],
      [`${first}const root = await mkdtemp(prefix);\nawait rm(root, { recursive: true });`, 0],
      [`${first}const folder = await realpath(fakeHome.home);\nawait rm(folder, { recursive: true });`, 1],
      [`${first}const { root: folder } = fakeHome;\nrmSync(folder, { recursive: true });`, 1],
    ];
    const wrong = uses.filter(([source, count]) => helperUseProblems(source, "sample.ts").length !== count);
    check("the guard leaves other variables and child environments alone, and holds the helper's two rules", [
      flagged.length > 0 && `flagged: ${flagged.join(" | ")}`,
      wrong.length > 0 && `wrong helper-use result: ${wrong.map(([source]) => source).join(" | ")}`,
    ]);
  }

  {
    const restarts = [
      "spawnSync(process.execPath, [import.meta.filename], { env: { ...process.env, HOME: x } });",
      'const env = { ...process.env, HOME: home }; spawnSync(process.execPath, [import.meta.filename], { stdio: "inherit", env });',
      "const env: NodeJS.ProcessEnv = { ...process.env }; env.HOME = home; spawn(process.execPath, [import.meta.path], { env });",
      "Bun.spawn([process.execPath, import.meta.path], { env: { HOME: x } });",
      'const self = fileURLToPath(import.meta.url); spawn("bun", [self], { env: { USERPROFILE: x } });',
      "spawn(process.execPath, [process.argv[1]], { env: { HOME } });",
      "const base = { HOME: x }; const options = { env: { ...base } }; execFileSync(process.execPath, [import.meta.filename], options);",
    ];
    const missed = restarts.filter((source) => ownHomeRestarts(source, "sample.ts").length !== 1);
    check("the guard finds a script that starts itself again with a HOME of its own making", [
      missed.length > 0 && `missed: ${missed.join(" | ")}`,
    ]);
  }

  {
    const others = [
      'spawn("claude", ["--version"], { env: { ...process.env, HOME: x } });',
      'spawn(process.execPath, [import.meta.filename, "--child"], { stdio: "inherit" });',
      'spawn(process.execPath, [import.meta.filename], { env: { ...process.env, MODE: "x" } });',
      'const env = { ...process.env, HOME: x }; spawn("git", ["init"], { env }); spawn(process.execPath, [import.meta.filename], { env: { ...process.env } });',
      'spawn(process.execPath, [join(import.meta.dirname, "other.ts")], { env: { HOME: x } });',
      'const text = "spawn(process.execPath, [import.meta.filename], { env: { HOME: x } })";',
    ];
    const flagged = others.filter((source) => ownHomeRestarts(source, "sample.ts").length > 0);
    check("the guard leaves a HOME for another program, and a restart that keeps HOME, alone", [
      flagged.length > 0 && `flagged: ${flagged.join(" | ")}`,
    ]);
  }

  for (const [runtime, program] of [
    ["Bun", process.execPath],
    ["Node", "node"],
  ] as const) {
    const place = setUp(`owned-${runtime}`);
    const before = snapshot(place.userFolder);
    const run = spawnSync(program, [join(sandbox, "owned-stand-in.ts")], {
      encoding: "utf8",
      env: environment(place, { CHECK_TARGET: place.userFolder }),
    });
    const results = read<Record<string, boolean>>(place.seen) ?? {};
    const failed = Object.entries(results).filter(([, ok]) => !ok);
    check(`under ${runtime}, an owned temp folder removes only the folder that it created`, [
      run.status !== 0 && `exit ${run.status}: ${run.stderr.slice(0, 600)}`,
      Object.keys(results).length !== 8 && `${Object.keys(results).length} of 8 results`,
      failed.length > 0 && failed.map(([name]) => name).join(", "),
      snapshot(place.userFolder) !== before && "the outside folder changed",
    ]);
  }
} finally {
  const passed = checks.length === EXPECTED_CHECKS && checks.every((entry) => entry.passed);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ checks, passed }, null, 2)}\n`);
  for (const entry of checks)
    process.stdout.write(
      `${entry.passed ? "ok  " : "FAIL"} ${entry.name}${entry.passed ? "" : ` -> ${entry.detail}`}\n`,
    );
  if (!sandboxFolder.remove()) process.stderr.write(`Left ${sandbox} in place.\n`);
  process.stdout.write(`${passed ? "PASS" : "FAIL"} ${checks.length} checks, ${join(OUT, "report.json")}\n`);
  if (!passed) process.exitCode = 1;
}
