import type { ServerSummary } from "@openbot/contracts/ipc";

export function serverSummary(overrides: Partial<ServerSummary> = {}): ServerSummary {
  return {
    notificationsMuted: false,
    notificationsMutedUntil: null,
    notificationLevel: "all",
    id: "local",
    name: "Studio Mac",
    kind: "local",
    state: "online",
    apiUrl: null,
    remoteDesktopAvailable: false,
    logoUrl: null,
    role: "owner",
    active: true,
    ...overrides,
  };
}
