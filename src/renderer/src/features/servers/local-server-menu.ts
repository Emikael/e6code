import type { ServerSummary } from "@openbot/contracts/ipc";
import type { ServerMenuProps } from "@openbot/ui/features/servers/ServerMenu";

type LocalServerMenu = Pick<
  ServerMenuProps,
  | "servers"
  | "view"
  | "onViewChange"
  | "hideLayout"
  | "onSelect"
  | "onCreateLocal"
  | "onSetMuted"
  | "onOpenNotificationSettings"
  | "onOpenSettings"
>;

/**
 * The server menu while central services are off: this computer's server and its local child servers, switching
 * between them and creating a new one. No remote, join, hosted, install, plan, credit, leave, delete or hide entry.
 */
export function localServerMenu(input: {
  servers: ServerSummary[];
  select: ServerMenuProps["onSelect"];
  createLocal: (() => void) | undefined;
  onSetMuted: ServerMenuProps["onSetMuted"];
  onOpenNotificationSettings: ServerMenuProps["onOpenNotificationSettings"];
  onOpenSettings: ServerMenuProps["onOpenSettings"];
}): LocalServerMenu {
  return {
    servers: input.servers,
    view: "menu",
    onViewChange: () => undefined,
    hideLayout: true,
    onSelect: input.select,
    onCreateLocal: input.createLocal,
    onSetMuted: input.onSetMuted,
    onOpenNotificationSettings: input.onOpenNotificationSettings,
    onOpenSettings: input.onOpenSettings,
  };
}
