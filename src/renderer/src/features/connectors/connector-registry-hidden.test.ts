import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { ServerSummary } from "@openbot/contracts/ipc";
import { CONNECTOR_IDS } from "@openbot/ui/features/connectors/connectors";
import { createRoot } from "solid-js";
import { describe, expect, it } from "vitest";
import { connectorAccess } from "./connector-access";
import type { ConnectorController } from "./connector-controller";
import { type ConnectorSet, createConnectorRegistry } from "./connector-registry";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
};
const hidden: HiddenFeatures = { ...none, "chat-bridges": true };
const BRIDGES = ["slack", "discord", "telegram", "whatsapp"] as const;
const isBridge = (id: string) => BRIDGES.some((bridge) => bridge === id);

const server: ServerSummary = Object.create({ id: "local", kind: "local", name: "This computer" });

/** One controller per connector id, each ready and available, and a record of every reload. */
function controllers(reloaded: string[]): ConnectorSet {
  return Object.fromEntries(
    CONNECTOR_IDS.map((id) => {
      const controller: ConnectorController = Object.create({
        id,
        ready: () => true,
        available: () => true,
        busy: () => false,
        detail: Object.create({}),
        reload: () => void reloaded.push(id),
        watch: () => () => undefined,
      });
      return [id, controller];
    }),
  );
}

function registry(table: HiddenFeatures, reloaded: string[]) {
  const set = controllers(reloaded);
  return createRoot((dispose) => ({
    dispose,
    value: createConnectorRegistry(() => server, { computer: set, server: set }, table),
  }));
}

describe("the connector registry (Marketplace apps, Settings search rows, the suggestion card)", () => {
  it("lists exactly the connectors that are not chat apps while the chat bridges are hidden, and reloads none of the four", () => {
    const reloaded: string[] = [];
    const { value, dispose } = registry(hidden, reloaded);
    expect(value.available().map((controller) => controller.id)).toEqual(CONNECTOR_IDS.filter((id) => !isBridge(id)));
    for (const id of BRIDGES) expect(value.get(id).access, id).toBe("hidden");
    value.reload();
    expect(reloaded.filter(isBridge)).toEqual([]);
    dispose();
  });

  it("lists all of them again when the entry is flipped", () => {
    const { value, dispose } = registry(none, []);
    expect(value.available().map((controller) => controller.id)).toEqual([...CONNECTOR_IDS]);
    dispose();
  });

  it("keeps GitHub and the password managers", () => {
    for (const id of ["github", "onepassword", "bitwarden", "protonpass"] as const)
      expect(connectorAccess(id, server, hidden), id).toBe("available");
    for (const id of BRIDGES) expect(connectorAccess(id, server, hidden), id).toBe("hidden");
  });
});
