import { HIDDEN_FEATURES, type HiddenFeatures, hiddenValues } from "@openbot/contracts/hidden-features";
import type { ServerSummary } from "@openbot/contracts/ipc";
import { CONNECTORS, type ConnectorId } from "@openbot/ui/features/connectors/connectors";
import { remoteAdminServer } from "../servers/server-capabilities";

export type ConnectorAccess = "available" | "local-only" | "hidden";

export function connectorAccess(
  id: ConnectorId,
  server: ServerSummary | undefined,
  hiddenFeatures: HiddenFeatures = HIDDEN_FEATURES,
): ConnectorAccess {
  // HIDE-1: an app that a hidden feature takes away (the four chat apps) is not offered anywhere: not in Marketplace,
  // not in the Settings search, not in the suggestion card, and its controller is never reached.
  if (hiddenValues("marketplaceAppIds", hiddenFeatures).includes(id)) return "hidden";
  if (!server) return "hidden";
  if (server.kind === "local") return "available";
  const capability = CONNECTORS[id].server;
  if (capability === null) return "local-only";
  return remoteAdminServer(server, capability) ? "available" : "hidden";
}
