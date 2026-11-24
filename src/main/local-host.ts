import { randomBytes } from "node:crypto";
import { Effect } from "effect";
import type { RemoteWorkflowError } from "./remote-service-effects";
import type { TeamStore } from "./team-store";

export const LOCAL_HOST_OWNER_USERNAME = "owner";

interface LocalHostProvisioning {
  store: Pick<TeamStore, "configured" | "configure">;
  host: { startLoopbackOnly(): Effect.Effect<unknown, RemoteWorkflowError> };
  serverName: string;
}

export const provisionLocalHost = Effect.fn("LocalHost.provision")(function* ({
  store,
  host,
  serverName,
}: LocalHostProvisioning) {
  if (!store.configured) {
    yield* store.configure(serverName, LOCAL_HOST_OWNER_USERNAME, randomBytes(32).toString("base64url"));
  }
  return yield* host.startLoopbackOnly();
});
