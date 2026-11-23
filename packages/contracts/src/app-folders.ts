export const APP_HOME_FOLDER_NAME = "E6";
export const INSTALLED_OPENBOT_HOME_FOLDER_NAME = "OpenBot";

const SHARED_FOLDER = "Shared/";

export function isSharedFileLocation(path: string): boolean {
  const normalized = path.replaceAll("\\", "/");
  return [APP_HOME_FOLDER_NAME, INSTALLED_OPENBOT_HOME_FOLDER_NAME].some(
    (name) =>
      normalized.startsWith(`~/${name}/${SHARED_FOLDER}`) ||
      normalized.startsWith(`${name}/${SHARED_FOLDER}`) ||
      normalized.includes(`/${name}/${SHARED_FOLDER}`),
  );
}
