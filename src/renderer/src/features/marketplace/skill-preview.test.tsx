import { SkillPreview } from "@openbot/ui/components/SkillPreview";
import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";

function preview(iconUrl: string | null) {
  return (
    <SkillPreview
      onOpenUrl={async () => undefined}
      skill={{
        name: "Linear skill",
        description: "Works with Linear.",
        iconUrl,
        instructions: "Do the thing.",
        examplePrompt: "Do the thing",
      }}
    />
  );
}

describe("the skill preview of an installed skill", () => {
  it("does not fetch an icon from a vendor's host: no image is drawn for a remote address", () => {
    const { container } = render(() => preview("https://cdn.example.test/linear.png"));
    expect(screen.getByText("Works with Linear.")).toBeInTheDocument();
    expect(container.getElementsByTagName("img")).toHaveLength(0);
  });

  it("does not follow an address that only looks relative", () => {
    const { container } = render(() => preview("/\\cdn.example.test/linear.png"));
    expect(container.getElementsByTagName("img")).toHaveLength(0);
  });

  it("loads an icon that is on this computer", () => {
    const { container } = render(() => preview("data:image/png;base64,AAAA"));
    const images = container.getElementsByTagName("img");
    expect(images.length).toBeGreaterThan(0);
    for (const image of Array.from(images)) expect(image.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });
});
