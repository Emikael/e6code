import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";

const REMOTE_ENTRY_ROUTES: ReadonlySet<string> = new Set([
  TEAM_API_ROUTES.join.invitationPreview,
  TEAM_API_ROUTES.join.server,
  TEAM_API_ROUTES.join.account,
  TEAM_API_ROUTES.auth.account,
]);

export function isRemoteEntryRoute(method: string, pathname: string): boolean {
  return method === "POST" && REMOTE_ENTRY_ROUTES.has(pathname);
}
