import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(import.meta.dirname, "index.ts"), "utf8");

describe("main process folders", () => {
  it("validates the user data folder, then sets the logs folder, before anything reads logs", () => {
    const validated = source.indexOf("refuseInstalledOpenBotFolder(userDataFolder)");
    const logsSet = source.indexOf("app.setAppLogsPath(join(userDataFolder");
    const logsRead = source.indexOf('["sessionData", "logs", "crashDumps"]');
    const named = source.indexOf('app.setName("');
    expect(validated).toBeGreaterThan(0);
    expect(logsSet).toBeGreaterThan(validated);
    expect(logsRead).toBeGreaterThan(logsSet);
    expect(named).toBeGreaterThan(logsRead);
  });

  it("does not read the logs folder anywhere before it is set", () => {
    const logsSet = source.indexOf("app.setAppLogsPath(");
    expect(source.slice(0, logsSet)).not.toMatch(/getPath\(\s*"logs"\s*\)/u);
  });
});
