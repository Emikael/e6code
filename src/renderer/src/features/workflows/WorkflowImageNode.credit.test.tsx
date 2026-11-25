import { translateFor } from "@openbot/i18n";
import { ImageNode } from "@openbot/ui/features/workflows/WorkflowImageNode";
import { BoardProvider, createBoard } from "@openbot/ui/features/workflows/workflow-board";
import type { WorkflowImageModel } from "@openbot/ui/features/workflows/workflow-model";
import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";

const t = translateFor("en");

const SUNRA: WorkflowImageModel = {
  id: "sunra-flux",
  provider: "sunra",
  name: "Flux",
  maker: "Sunra",
  subscription: "Sunra",
  credits: true,
  kinds: ["image"],
  voices: false,
  aspects: ["1:1"],
};

function mount(model: string | undefined, models: readonly WorkflowImageModel[]) {
  render(() => {
    const canvas = createBoard({
      catalogs: () => Object.create({ imageModels: models }),
      fields: { pic: { media: "image", prompt: "a cat", ...(model === undefined ? {} : { model }) } },
    });
    return (
      <BoardProvider board={canvas.board}>
        <ImageNode id="pic" prompt="a cat" />
      </BoardProvider>
    );
  });
}

describe("a stored credit step on the canvas", () => {
  it("is shown as unavailable, and its run button is off", () => {
    mount("openbot-seedream", []);
    expect(screen.getByText(t("workflow.image.creditUnavailable"))).toBeTruthy();
    const run = screen.getAllByRole("button").filter((button) => button.classList.contains("wfn-run-pill"));
    expect(run.length).toBeGreaterThan(0);
    for (const button of run) expect(button.hasAttribute("disabled")).toBe(true);
  });

  it("is shown as unavailable even if a stale catalog still lists a credit model of that id", () => {
    mount("openbot-seedream", [{ ...SUNRA, id: "openbot-seedream", provider: "openbot" }]);
    expect(screen.getByText(t("workflow.image.creditUnavailable"))).toBeTruthy();
  });

  it("is not shown for a step of a service that is not paid with credits, or for a step with no model", () => {
    mount("sunra-flux", [SUNRA]);
    expect(screen.queryByText(t("workflow.image.creditUnavailable"))).toBeNull();
  });

  it("is not shown for a step with no model", () => {
    mount(undefined, [SUNRA]);
    expect(screen.queryByText(t("workflow.image.creditUnavailable"))).toBeNull();
  });
});
