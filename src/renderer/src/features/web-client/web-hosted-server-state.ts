import { createEffect, createSignal } from "solid-js";
import { createWebHostedServerCalls } from "./web-hosted-servers";

export interface WebHostedServersOptions {
  accountFetch: typeof fetch;
  hosts: () => readonly { hostId: string; role: string }[];
  onJoin: () => void;
}

export function createWebHostedServers(options: WebHostedServersOptions) {
  const calls = createWebHostedServerCalls(options.accountFetch);
  const [available, setAvailable] = createSignal(false);
  const [loaded, setLoaded] = createSignal(false);
  const [hostedIds, setHostedIds] = createSignal<ReadonlySet<string>>(new Set());
  let listRequest = 0;
  async function refresh(): Promise<boolean> {
    const request = ++listRequest;
    const list = await calls.list().catch(() => null);
    if (!list) return available();
    if (request !== listRequest) return list.available;
    setAvailable(list.available);
    setLoaded(true);
    setHostedIds(new Set(list.servers.map((server) => server.serverId)));
    return list.available;
  }
  void refresh();
  const readOwnedHostIds = new Set<string>();
  createEffect(
    () =>
      options
        .hosts()
        .filter((host) => host.role === "owner" && !readOwnedHostIds.has(host.hostId))
        .map((host) => host.hostId),
    (hostIds) => {
      if (hostIds.length === 0) return;
      for (const hostId of hostIds) readOwnedHostIds.add(hostId);
      void refresh();
    },
  );

  return {
    calls,
    available,
    loaded,
    isHosted: (serverId: string) => hostedIds().has(serverId),
    ownsHostedServer: () => hostedIds().size > 0,
    refresh,
    /** Adding a server is joining one: there is nothing to buy. */
    openJoin: options.onJoin,
  };
}
