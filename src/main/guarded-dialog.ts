import {
  type BaseWindow,
  dialog,
  type OpenDialogOptions,
  type OpenDialogReturnValue,
  type SaveDialogOptions,
  type SaveDialogReturnValue,
} from "electron";
import { assertNotInstalledOpenBotPath } from "../backend/app-home-folder";

export async function showOpenDialogGuarded(
  parent: BaseWindow | null | undefined,
  options: OpenDialogOptions,
): Promise<OpenDialogReturnValue> {
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
  if (!result.canceled) await Promise.all(result.filePaths.map((path) => assertNotInstalledOpenBotPath(path)));
  return result;
}

export async function showSaveDialogGuarded(
  parent: BaseWindow | null | undefined,
  options: SaveDialogOptions,
): Promise<SaveDialogReturnValue> {
  const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
  if (!result.canceled && result.filePath) await assertNotInstalledOpenBotPath(result.filePath);
  return result;
}
