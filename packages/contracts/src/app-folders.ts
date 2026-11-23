export const APP_HOME_FOLDER_NAME = "E6";
export const INSTALLED_OPENBOT_HOME_FOLDER_NAME = "OpenBot";

const HOME_VARIABLE = /^(?:\$HOME|\$\{HOME\})\//u;
const INSTALLED_OPENBOT_HOME_ALIAS = /^(?:~\/)?openbot(?=\/|$)/iu;
const SHARED_FOLDER = "Shared/";

export function appHomeAlias(path: string): string {
  const normalized = path.replaceAll("\\", "/").replace(HOME_VARIABLE, "~/");
  return normalized.replace(INSTALLED_OPENBOT_HOME_ALIAS, `~/${APP_HOME_FOLDER_NAME}`);
}

export function isSharedFileLocation(path: string): boolean {
  const normalized = appHomeAlias(path);
  return (
    normalized.startsWith(`~/${APP_HOME_FOLDER_NAME}/${SHARED_FOLDER}`) ||
    normalized.startsWith(`${APP_HOME_FOLDER_NAME}/${SHARED_FOLDER}`) ||
    normalized.includes(`/${APP_HOME_FOLDER_NAME}/${SHARED_FOLDER}`) ||
    normalized.includes(`/${INSTALLED_OPENBOT_HOME_FOLDER_NAME}/${SHARED_FOLDER}`)
  );
}
