import { defineMessages } from "../../../message";

export const messages = defineMessages("error.update", {
  "error.update.unsupported": "Updates are available in installed desktop builds.",
  "error.update.notYet": "Updates are not available yet in this build of E6 Code.",
  "error.update.notReady": "An update is not ready to install.",
  "error.update.restartFailed": "E6 Code could not restart to install the update.",
  "error.update.downloadStalled": "The update download stopped responding. Try again.",
  "error.update.installFailed": "Could not install the update. Quit and reopen E6 Code, then try again.",
  "error.update.notInstalled": "The last restart did not install the update. Restart to try again.",
  "error.update.downloadFailed": "Could not download the update. Try again.",
  "error.update.signatureNotConfirmed":
    "E6 Code could not verify the update. Try again. If this error continues, download the latest release and install it again.",
  "error.update.checkFailed": "Could not check for updates. Try again.",
  "error.update.checkStalled": "The update check stopped responding. Try again.",
  "error.update.checkOffline": "Could not reach the update service. Check your internet connection, then try again.",
  "error.update.checkUnavailable":
    "The update service did not answer. E6 Code tries again on its own in a few minutes.",
  "error.update.checkNoRelease":
    "No published update was found for this platform. E6 Code tries again on its own in a few minutes.",
  "error.update.managedByNix": "Nix installs updates for this copy of E6 Code. Update it with Nix.",
  "error.update.managedByHost":
    "Updates on this Mac are installed by the host. The update stays ready until the host's maintenance runs.",
  "error.update.siblingSession":
    "Another E6 Code session is still running from this application. Stop E6 Code in every other macOS user account first, then install the update again.",
  "error.update.siblingSessionSameAccount":
    "Another E6 Code process is still running in this user account. Quit it, then install the update again.",
  "error.update.siblingCheckFailed": "Could not verify other E6 Code sessions. Try again before installing.",
  "error.update.readOnlyLocation":
    "E6 Code cannot install updates from this location. Quit E6 Code 2. In Finder, drag E6 Code 2 into the Applications folder (if it is already there, drag it out and back in). Then open E6 Code 2 and install the update again.",
  "error.update.appImageMissing":
    "E6 Code cannot install the update because its AppImage file was moved, renamed or replaced. Quit E6 Code, then open the AppImage file again.",
  "error.update.appImageReadOnly":
    "E6 Code cannot install updates in the folder of its AppImage file. Quit E6 Code, move the AppImage file to a folder in your home folder, then open it and install the update again.",
  "error.update.remoteDisabled": "Updates from server admins are turned off on this computer.",
  "error.update.restartStarted": "E6 Code is already restarting to install the update.",
  "error.update.alreadyRestarting": "E6 Code is already restarting.",
});
