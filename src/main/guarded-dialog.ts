import {
  type BaseWindow,
  dialog,
  type OpenDialogOptions,
  type OpenDialogReturnValue,
  type SaveDialogOptions,
  type SaveDialogReturnValue,
} from "electron";
import { authorizedRealPath } from "../backend/app-home-folder";

export async function showOpenDialogGuarded(
  parent: BaseWindow | null | undefined,
  options: OpenDialogOptions,
): Promise<OpenDialogReturnValue> {
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
  if (result.canceled) return result;
  return { ...result, filePaths: await Promise.all(result.filePaths.map((path) => authorizedRealPath(path))) };
}

export async function showSaveDialogGuarded(
  parent: BaseWindow | null | undefined,
  options: SaveDialogOptions,
): Promise<SaveDialogReturnValue> {
  const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return result;
  return { ...result, filePath: await authorizedRealPath(result.filePath) };
}
