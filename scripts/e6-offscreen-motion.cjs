// The hidden window of scripts/e6-offscreen-motion-e2e.ts: it brings the built page into each condition, has the page
// watch itself, and prints the readings as one line of JSON. It judges nothing.
const { app, BrowserWindow } = require("electron");
const { join } = require("node:path");

const [pageFile, profile, plant = ""] = process.argv.slice(2);
// Longer than two blink periods of 4.8 s, and long enough for the working faces to change.
const WATCH_MS = 10_300;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
app.setPath("userData", profile);

app.whenReady().then(async () => {
  try {
    const window = new BrowserWindow({
      show: false,
      width: 1000,
      height: 700,
      useContentSize: true,
      webPreferences: { backgroundThrottling: false, offscreen: true },
    });
    const page = (code) => window.webContents.executeJavaScript(code);
    const load = () => window.loadFile(join(pageFile), { query: { plant } });
    await load();
    window.webContents.debugger.attach("1.3");
    const focus = () =>
      window.webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
    await focus();
    await load();
    await focus();
    const readings = [];
    const read = async (condition) => {
      await sleep(900);
      readings.push({ condition, items: await page(`window.e6Offscreen.watch(${WATCH_MS})`) });
    };
    const scrollTo = async (top) => {
      const reached = await page(
        `(() => { const s = document.getElementById("scroller"); s.scrollTop = ${top}; return s.scrollTop; })()`,
      );
      // A list that did not scroll would leave everything on screen.
      if (top > 0 && reached < 1000) throw new Error(`The list scrolled only to ${reached}.`);
    };
    await read("on screen");
    await scrollTo(3000);
    await read("off screen");
    await scrollTo(0);
    await read("back on screen");
    if (plant !== "no-still-faces") await page(`document.documentElement.setAttribute("data-openbot-still-faces", "")`);
    await read("still faces");
    process.stdout.write(`E6-READINGS ${JSON.stringify({ visible: window.isVisible(), readings })}\n`);
    app.exit(0);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    app.exit(1);
  }
});
