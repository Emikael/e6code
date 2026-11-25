import { PluginIcon } from "@openbot/ui/features/marketplace/PluginIcon";
import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";

describe("the Marketplace icon of an app", () => {
  it("is not fetched from a vendor's host: a placeholder with the app's initials is drawn instead", () => {
    const { container } = render(() => <PluginIcon iconUrl="https://cdn.example.test/linear.png" name="Linear" />);
    expect(container.getElementsByTagName("img")).toHaveLength(0);
    expect(screen.getByText("LI")).toBeInTheDocument();
  });

  it("shows the generic glyph when there is neither an icon on this computer nor a name", () => {
    const { container } = render(() => <PluginIcon iconUrl="https://cdn.example.test/linear.png" />);
    expect(container.getElementsByTagName("img")).toHaveLength(0);
    expect(container.getElementsByTagName("svg")).toHaveLength(1);
  });

  it("loads an icon that is on this computer", () => {
    const { container } = render(() => <PluginIcon iconUrl="data:image/png;base64,AAAA" name="Linear" />);
    const images = container.getElementsByTagName("img");
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(screen.queryByText("LI")).toBeNull();
  });
});
