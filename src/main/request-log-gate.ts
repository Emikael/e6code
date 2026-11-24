import { app } from "electron";

export async function startRequestLogInDevelopment(): Promise<void> {
  if (__E6_REQUEST_LOG__ && !app.isPackaged) {
    const { resolveRequestLogFile } = await import("./request-log-config");
    const file = resolveRequestLogFile({
      buildEnabled: __E6_REQUEST_LOG__,
      packaged: app.isPackaged,
      env: process.env,
    });
    if (file !== null) {
      const { installRequestLog } = await import("./request-log-install");
      await installRequestLog(file);
    }
  }
}
