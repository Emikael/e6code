import { HIDDEN_FEATURES, type HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { ServerSummary } from "@openbot/contracts/ipc";
import { CONNECTOR_IDS } from "@openbot/ui/features/connectors/connectors";
import { createRoot } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { webGitHubConnectorPort } from "../web-client/web-github-connector";
import { connectorAccess } from "./connector-access";
import type { ConnectorController } from "./connector-controller";
import { type ConnectorSet, createConnectorRegistry } from "./connector-registry";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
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

  it("does not offer GitHub in this build, on this computer or a host, and offers it again when the entry is flipped", () => {
    const host: ServerSummary = Object.create({ id: "remote-1", kind: "remote", name: "A host" });
    expect(connectorAccess("github", server)).toBe("hidden");
    expect(connectorAccess("github", host)).toBe("hidden");
    expect(connectorAccess("github", server, { ...HIDDEN_FEATURES, "github-connector": false })).toBe("available");
    for (const id of ["onepassword", "bitwarden", "protonpass"] as const)
      expect(connectorAccess(id, server), id).toBe("available");
    const reloaded: string[] = [];
    const { value, dispose } = registry(HIDDEN_FEATURES, reloaded);
    expect(value.available().map((controller) => controller.id)).not.toContain("github");
    value.reload();
    expect(reloaded).not.toContain("github");
    dispose();
  });

  it("keeps GitHub and the password managers when only the chat apps are hidden", () => {
    for (const id of ["github", "onepassword", "bitwarden", "protonpass"] as const)
      expect(connectorAccess(id, server, hidden), id).toBe("available");
    for (const id of BRIDGES) expect(connectorAccess(id, server, hidden), id).toBe("hidden");
  });
});

const INSTALL_PAGE = "https://github.com/apps/openbotgit/installations/new";
const REFUSED = /not available in this build/u;

/**
 * The web client's connector port for a host that gives the install page as every GitHub address, with each request
 * the port sent and each tab or page it opened.
 */
function webPort(table?: HiddenFeatures) {
  const opened: string[] = [];
  const requests: string[] = [];
  const tab = () => ({
    opener: {},
    close: () => undefined,
    location: {
      set href(url: string) {
        opened.push(url);
      },
    },
  });
  vi.stubGlobal("window", {
    open: (url: string) => {
      opened.push(url);
      return url === "about:blank" ? tab() : null;
    },
  });
  const status = {
    available: true,
    state: "pending",
    login: null,
    avatarUrl: null,
    userCode: "ABCD-1234",
    verificationUri: INSTALL_PAGE,
    error: null,
    installUrl: INSTALL_PAGE,
    revokeUrl: INSTALL_PAGE,
  };
  const port = webGitHubConnectorPort(
    () => async (_method, path) => {
      requests.push(path);
      return Object.create(status);
    },
    table,
  );
  return { port, opened, requests };
}

const settled = (call: () => Promise<unknown>) => call().catch(() => undefined);

describe("the web client's GitHub connector (HIDE-1, github-connector)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("connect asks the host for nothing and opens no tab, also when the host would answer with the install page", async () => {
    const { port, opened, requests } = webPort();
    await settled(() => port.connect());
    expect(opened).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("opens no verification address that a host gave, also the install page after an earlier status", async () => {
    const { port, opened } = webPort();
    await settled(() => port.status());
    await settled(() => port.openVerification());
    expect(opened).toEqual([]);
  });

  it("refuses every call, with no request to the host and no tab", async () => {
    const { port, opened, requests } = webPort();
    const calls = {
      status: () => port.status(),
      connect: () => port.connect(),
      cancel: () => port.cancel(),
      disconnect: () => port.disconnect(),
      repositories: () => port.repositories(),
      openVerification: () => port.openVerification(),
      openInstall: () => port.openInstall(),
    };
    expect(Object.keys(port).sort()).toEqual([...Object.keys(calls), "onChanged"].sort());
    for (const [name, call] of Object.entries(calls)) await expect(call(), name).rejects.toThrow(REFUSED);
    port.onChanged(() => undefined)();
    expect(requests).toEqual([]);
    expect(opened).toEqual([]);
  });

  it("asks the host and opens its pages again when the entry is flipped", async () => {
    const { port, opened, requests } = webPort({ ...HIDDEN_FEATURES, "github-connector": false });
    await port.connect();
    await port.openVerification();
    await port.openInstall();
    expect(requests).toHaveLength(1);
    expect(opened).toEqual(["about:blank", INSTALL_PAGE, INSTALL_PAGE, INSTALL_PAGE]);
  });
});
