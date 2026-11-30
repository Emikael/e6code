import { type HiddenFeatures, withoutHiddenCapabilities } from "@openbot/contracts/hidden-features";
import type { ServerSummary } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { STORY_SERVERS } from "../../preview/fixtures";
import { serverCanAdminister, serverSupportsCapability } from "./server-capabilities";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const local = STORY_SERVERS.find((server) => server.kind === "local");
const remote = STORY_SERVERS.find((server) => server.kind === "remote" && server.role === "owner");
if (!local || !remote) throw new Error("The fixtures need a local and a remote owner server.");
const advertising: ServerSummary = {
  ...remote,
  compatibility: {
    localAppVersion: "1.0.0",
    hostAppVersion: "1.0.0",
    localProtocol: { minimum: 1, maximum: 10 },
    hostProtocol: { minimum: 1, maximum: 10 },
    negotiatedProtocol: 10,
    capabilities: ["crm-v1", "hosted-sites-v1", "vault-v1"],
  },
};

describe("the capabilities that a hidden feature takes away, in the renderer", () => {
  it("are not supported by the local server, which otherwise supports every capability", () => {
    expect(serverSupportsCapability(local, "crm-v1", none)).toBe(true);
    expect(serverSupportsCapability(local, "crm-v1", { ...none, crm: true })).toBe(false);
    expect(serverCanAdminister(local, "crm-v1", none)).toBe(true);
    expect(serverCanAdminister(local, "crm-v1", { ...none, crm: true })).toBe(false);
  });

  it("are not supported by a remote server that advertises them", () => {
    expect(serverCanAdminister(advertising, "crm-v1", none)).toBe(true);
    expect(serverCanAdminister(advertising, "crm-v1", { ...none, crm: true })).toBe(false);
    expect(serverSupportsCapability(advertising, "hosted-sites-v1", { ...none, "hosted-sites": true })).toBe(false);
  });

  it("leave every other capability alone, and administering without a capability alone", () => {
    expect(serverSupportsCapability(advertising, "vault-v1", { ...none, crm: true, "hosted-sites": true })).toBe(true);
    expect(serverCanAdminister(local, undefined, { ...none, crm: true })).toBe(true);
    expect(serverCanAdminister(advertising, undefined, { ...none, crm: true })).toBe(true);
  });

  it("are this build's own by default: the CRM is not offered on any server", () => {
    expect(serverCanAdminister(local, "crm-v1")).toBe(false);
    expect(serverCanAdminister(advertising, "crm-v1")).toBe(false);
  });

  it("are taken out of a capability list that a web client reads from its host, and come back when flipped", () => {
    const list = ["crm-v1", "hosted-sites-v1", "vault-v1", "connectors-v1"];
    expect(withoutHiddenCapabilities(list, { ...none, crm: true })).toEqual([
      "hosted-sites-v1",
      "vault-v1",
      "connectors-v1",
    ]);
    expect(withoutHiddenCapabilities(list, { ...none, crm: true, "hosted-sites": true })).toEqual([
      "vault-v1",
      "connectors-v1",
    ]);
    expect(withoutHiddenCapabilities(list, none)).toEqual(list);
  });
});
