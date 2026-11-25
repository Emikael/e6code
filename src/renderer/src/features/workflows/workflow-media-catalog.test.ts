import { type WorkflowMediaCatalogModel, workflowCatalogMediaModel } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";

const entry = (overrides: Partial<WorkflowMediaCatalogModel>): WorkflowMediaCatalogModel => ({
  id: "sunra-flux",
  provider: "sunra",
  providerModel: "flux",
  name: "Flux",
  maker: "Black Forest Labs",
  kinds: ["image"],
  aspects: ["1:1"],
  durations: [],
  resolutions: ["1K"],
  transparent: false,
  ...overrides,
});

describe("which models of a host's media catalog are offered", () => {
  it("offers a model of Sunra or Higgsfield whose id belongs to that service", () => {
    expect(workflowCatalogMediaModel(entry({}))?.id).toBe("sunra-flux");
    expect(workflowCatalogMediaModel(entry({ id: "higgsfield-soul", provider: "higgsfield" }))?.id).toBe(
      "higgsfield-soul",
    );
  });

  it("never offers a credit model, whatever service its entry names", () => {
    expect(workflowCatalogMediaModel(entry({ id: "openbot-seedream", provider: "openbot" }))).toBeNull();
    expect(workflowCatalogMediaModel(entry({ id: "openbot-seedream", provider: "sunra" }))).toBeNull();
    expect(
      workflowCatalogMediaModel(entry({ id: "openbot-veo", provider: "higgsfield", kinds: ["video"], durations: [5] })),
    ).toBeNull();
  });

  it("does not offer a model whose id belongs to another service than its entry names", () => {
    expect(workflowCatalogMediaModel(entry({ id: "higgsfield-soul", provider: "sunra" }))).toBeNull();
    expect(workflowCatalogMediaModel(entry({ id: "plain-id", provider: "sunra" }))).toBeNull();
  });
});
