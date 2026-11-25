import { defineMessages } from "../../message";

export const messages = defineMessages("startup", {
  "startup.failedTitle": "E6 Code 2 couldn’t start",
  "startup.failedBody":
    "{message}\n\nYour local data was not reset or overwritten. See the troubleshooting guide for recovery steps.",
  "startup.archiveChangedTitle": "E6 Code files were changed",
  "startup.archiveChangedBody":
    "Another program changed the E6 Code file app.asar. E6 Code runs now, but it will not open after you quit it.\n\nTo repair E6 Code, install it again. Your local data stays.",
  "startup.archiveChangedDownload": "Download E6 Code",
  "startup.filesDamagedBody":
    "Some E6 Code files are damaged or missing.\n\nTo repair E6 Code, install it again. Your local data stays.",
  "startup.newerDataUpdatingTitle": "Updating E6 Code",
  "startup.newerDataUpdatingBody":
    "A newer version of E6 Code saved your data. E6 Code installs the latest version and then opens again.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataTitle": "Install the latest E6 Code",
  "startup.newerDataBody":
    "A newer version of E6 Code saved your data, and this version ({version}) cannot open it. Install the latest version to open your data.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataDownload": "Download E6 Code",
  "startup.newerDataGuide": "Open guide",
  "startup.newerDataQuit": "Quit",
  "startup.newerDataNotYetTitle": "Your data is from a newer version",
  "startup.newerDataNotYetBody":
    "A newer version of E6 Code saved your data, and this version ({version}) cannot open it. Updates are not available yet in this build, so there is nothing to install from here.\n\nChoose Quit to close E6 Code without changing anything, then open the newer version. Your local data was not reset or overwritten.",
  "startup.newerDataLoopTitle": "The latest E6 Code did not open",
  "startup.newerDataLoopBody":
    "A newer version of E6 Code saved your data, and this version ({version}) cannot open it. E6 Code {loopVersion} stopped before it opened several times in a row, so it is not installed again.\n\nInstall a version newer than {loopVersion} when one is available. To get help, open the guide.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataReleases": "Show releases",
  "startup.recoveryWindowTitle": "E6 Code 2 recovery",
  "startup.recoveryTitle": "E6 Code did not open",
  "startup.recoveryBody": {
    one: "E6 Code {version} stopped before it opened, {count} time in a row. Your local data was not reset or overwritten.",
    other:
      "E6 Code {version} stopped before it opened, {count} times in a row. Your local data was not reset or overwritten.",
  },
  "startup.recoveryHint":
    "Try again, or install the last version that opened. To get help, export the diagnostics and send the file with your report.",
  "startup.recoveryHintLatest":
    "E6 Code found no earlier version that can open your data. Try again, or install the latest version. To get help, export the diagnostics and send the file with your report.",
  "startup.recoveryRetry": "Try again",
  "startup.recoveryPreviousVersion": "Download previous version",
  "startup.recoveryLatestVersion": "Download latest version",
  "startup.recoveryExportDiagnostics": "Export diagnostics",
  "startup.recoveryOpenDataFolder": "Open data folder",
  "startup.recoveryQuit": "Quit",
  "startup.recoveryDiagnosticsSaved": "The diagnostics file is saved.",
  "startup.recoveryActionFailed": "E6 Code could not do this action.",
});
