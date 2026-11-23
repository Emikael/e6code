import { type BrowserWindow, type OpenDialogOptions } from "electron";
import { showOpenDialogGuarded } from "./guarded-dialog";

let picking = false;

export async function pickFolder(
  parent: BrowserWindow | null,
  options: OpenDialogOptions,
): Promise<string | undefined> {
  if (picking) return undefined;
  picking = true;
  const result = await showOpenDialogGuarded(parent, options).finally(
    () => {
      picking = false;
    },
  );
  return result.canceled ? undefined : result.filePaths[0];
}
