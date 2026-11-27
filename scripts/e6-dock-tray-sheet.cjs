// Draws the Dock and menu-bar images at their sizes in a hidden window, for scripts/e6-dock-tray-evidence.ts. It reads
// images.json from the directory it is given and writes sheet.png there. A menu-bar template is black on transparent;
// macOS draws it light on a dark bar, which is shown here with an inversion.
const { app, BrowserWindow } = require("electron");
const { readFileSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const directory = process.argv[2];
// Its profile stays out of the evidence folder.
app.setPath("userData", join(tmpdir(), "e6-dock-tray-sheet-profile"));
app.commandLine.appendSwitch("force-device-scale-factor", "2");

const picture = (path, size, style = "") =>
  `<img src="data:image/png;base64,${readFileSync(path).toString("base64")}" width="${size}" height="${size}" style="${style}" alt="">`;
const label = (name) => `<span style="width:190px;font:13px system-ui">${name}</span>`;
const row = (content, background, color) =>
  `<div style="display:flex;gap:24px;align-items:center;padding:6px 16px;background:${background};color:${color}">${content}</div>`;

app.whenReady().then(async () => {
  const images = JSON.parse(readFileSync(join(directory, "images.json"), "utf8"));
  const dock = images
    .filter((image) => image.surface === "dock")
    .map((image) =>
      row(
        `${label(image.name)}${picture(image.path, 128)}${picture(image.path, 64)}${picture(image.path, 32)}`,
        "#3a3a3c",
        "#ffffff",
      ),
    );
  // The @2x file is the one a 2x display draws into the same 18 points.
  const bars = images
    .filter((image) => image.surface === "menu-bar")
    .flatMap((image) => [
      row(`${label(`${image.name}, light bar`)}${picture(image.path, 18)}`, "#ececec", "#000000"),
      row(`${label(`${image.name}, dark bar`)}${picture(image.path, 18, "filter:invert(1)")}`, "#2b2b2b", "#ffffff"),
    ]);
  const html = `<!doctype html><meta charset="utf-8"><body style="margin:0">${[...bars, ...dock].join("")}</body>`;
  const height = bars.length * 32 + dock.length * 140;
  const window = new BrowserWindow({
    show: false,
    width: 560,
    height,
    useContentSize: true,
    enableLargerThanScreen: true,
    webPreferences: { offscreen: true },
  });
  writeFileSync(join(directory, "sheet.html"), html);
  await window.loadFile(join(directory, "sheet.html"));
  await new Promise((resolve) => setTimeout(resolve, 800));
  writeFileSync(join(directory, "sheet.png"), (await window.webContents.capturePage()).toPNG());
  app.quit();
});
