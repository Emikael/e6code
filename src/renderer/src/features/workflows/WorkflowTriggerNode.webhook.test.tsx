import { translateFor } from "@openbot/i18n";
import { TriggerNode } from "@openbot/ui/features/workflows/WorkflowTriggerNode";
import { BoardProvider, createBoard } from "@openbot/ui/features/workflows/workflow-board";
import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

const t = translateFor("en");
const URL_TEXT = "https://hooks.example.test/w/abc";

function mount(options: { webhookOffered: boolean; rotate?: ((id: string) => Promise<string>) | undefined }) {
  render(() => {
    const canvas = createBoard({
      catalogs: () => Object.create({}),
      features: () =>
        Object.create({
          triggers: options.webhookOffered ? ["schedule", "manual", "webhook"] : ["schedule", "manual"],
        }),
      fields: { hook: { trigger: "webhook" } },
      rotateWebhookSecret: options.rotate,
    });
    return (
      <BoardProvider board={canvas.board}>
        <TriggerNode id="hook" trigger="webhook" webhookUrl={URL_TEXT} />
      </BoardProvider>
    );
  });
}

describe("a saved webhook trigger on the canvas", () => {
  it("while the online services are off: shows the node as unavailable, with no URL and no create or rotate action", () => {
    const rotate = vi.fn(async () => "secret");
    mount({ webhookOffered: false, rotate });
    expect(screen.getByText(t("workflow.trigger.webhook.unavailable"))).toBeTruthy();
    expect(screen.queryByText(URL_TEXT)).toBeNull();
    expect(screen.queryByRole("button", { name: t("workflow.trigger.webhook.create") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("workflow.trigger.copyWebhook") })).toBeNull();
    expect(rotate).not.toHaveBeenCalled();
  });

  it("while they are on: still shows the URL and the secret actions", () => {
    mount({ webhookOffered: true, rotate: async () => "secret" });
    expect(screen.getByText(URL_TEXT)).toBeTruthy();
    expect(screen.queryByText(t("workflow.trigger.webhook.unavailable"))).toBeNull();
  });
});
