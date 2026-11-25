import { AgentImportView, type AgentImportViewProps } from "@openbot/ui/features/import/AgentImportView";
import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

function guide(overrides: Partial<AgentImportViewProps> = {}) {
  return (
    <AgentImportView
      source="hermes-agent"
      phase="idle"
      setup="folder"
      exportSkill="skill text"
      onSetupChange={vi.fn()}
      onOpenExportAgent={vi.fn()}
      onSaveExportSkill={vi.fn()}
      onReadFolder={vi.fn()}
      onChoose={vi.fn()}
      onImport={vi.fn()}
      onCancel={vi.fn()}
      onDone={vi.fn()}
      onOpenAgent={vi.fn()}
      {...overrides}
    />
  );
}

describe("the Hermes import guide", () => {
  it("offers the local folder and the skill file, and no install command that names another project's repository", () => {
    render(() => guide());
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent?.trim())).toHaveLength(2);
    expect(screen.queryByText(/install with a command/iu)).toBeNull();
    expect(document.body.textContent).not.toMatch(/nightly-labs|\/skills install/iu);
  });

  it("offers the skill file alone when there is no folder to read", () => {
    render(() => guide({ setup: "skill", onReadFolder: undefined }));
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/nightly-labs|\/skills install/iu);
  });
});
