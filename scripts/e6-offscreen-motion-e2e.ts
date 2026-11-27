import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import solidPlugin from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { Schema } from "effect";
import { build } from "vite";
import { OffscreenReading, offscreenMotionVerdict } from "./e6-offscreen-motion";

/**
 * T11 (BRAND-2, 11g): the logo and the avatars move on screen, hold still once scrolled out of view, and move again
 * when they are back; an avatar also holds still where still faces are asked for. It builds a page with the app's real
 * components, runs it in a hidden Electron window with its own temporary profile, and never starts the app. It writes
 * `.openbot-build/e6-offscreen-motion/<run>/verdict.json` and exits with 1 on any wrong state. It takes about a minute.
 * With a planted fault it must fail.
 *
 *   bun scripts/e6-offscreen-motion-e2e.ts [--plant never-off-screen|no-still-faces|brief-motion|lost-loop|paused-breathe]
 */

const ROOT = resolve(import.meta.dirname, "..");
const PLANTS = ["never-off-screen", "no-still-faces", "brief-motion", "lost-loop", "paused-breathe"] as const;
const RUN_TIMEOUT_MS = 120_000;
const decodePlant = Schema.decodeUnknownSync(Schema.Literals(["", ...PLANTS]));
const decodeAnswer = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ visible: Schema.Boolean, readings: Schema.Array(OffscreenReading) })),
);

async function run(): Promise<boolean> {
  const logger = createOpenBotLogger("e6-offscreen-motion");
  const args = process.argv.slice(2);
  if (args.length > 0 && (args[0] !== "--plant" || args.length !== 2))
    throw new Error(`Usage: [--plant ${PLANTS.join("|")}]`);
  const plant = decodePlant(args[1] ?? "");
  const folder = join(ROOT, ".openbot-build", "e6-offscreen-motion", randomUUID());
  mkdirSync(folder, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "e6-offscreen-motion-"));
  const commit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
  const write = (verdict: { passed: boolean; failures: string[]; readings?: readonly OffscreenReading[] }) =>
    writeFileSync(join(folder, "verdict.json"), `${JSON.stringify({ commit, plant, ...verdict }, null, 2)}\n`, {
      flag: "wx",
    });
  try {
    await build({
      configFile: false,
      root: join(ROOT, "scripts", "e6-offscreen-motion-page"),
      base: "./",
      logLevel: "warn",
      plugins: [solidPlugin(), tailwindcss({ optimize: false })],
      resolve: { dedupe: ["solid-js", "@solidjs/web"] },
      build: { outDir: join(folder, "page"), emptyOutDir: false, modulePreload: false },
    });
    // Resolved from the repository, so that the window runs on the Electron that the app uses.
    const electron: string = createRequire(join(ROOT, "package.json"))("electron");
    const window = spawnSync(
      electron,
      [join(ROOT, "scripts", "e6-offscreen-motion.cjs"), join(folder, "page", "index.html"), profile, plant],
      { cwd: ROOT, encoding: "utf8", timeout: RUN_TIMEOUT_MS },
    );
    const line = window.stdout.split("\n").find((each) => each.startsWith("E6-READINGS "));
    if (window.status !== 0 || !line)
      throw new Error(`The hidden window gave no readings (exit ${window.status}): ${window.stderr.slice(-600)}`);
    const answer = decodeAnswer(line.slice("E6-READINGS ".length));
    const verdict = offscreenMotionVerdict(answer.readings);
    if (answer.visible) verdict.failures.push("The window was not hidden.");
    const passed = verdict.passed && !answer.visible;
    write({ passed, failures: verdict.failures, readings: answer.readings });
    for (const failure of verdict.failures) logger.error(failure);
    logger.info(
      `${passed ? "PASS" : "FAIL"} (motion state only: loops, blinks and face changes): ${join(folder, "verdict.json")}`,
    );
    return passed;
  } catch (error) {
    write({ passed: false, failures: [error instanceof Error ? error.message : String(error)] });
    throw error;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}

if (process.argv[1] === import.meta.filename) process.exit((await run()) ? 0 : 1);
