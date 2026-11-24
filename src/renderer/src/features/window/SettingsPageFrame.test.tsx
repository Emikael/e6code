import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { serverSummary } from "../../test-support/server-summary";
import { ServerSettingsLink } from "./SettingsPageFrame";

const server = serverSummary();

describe("the server link in the footer of Settings", () => {
  it("names the server when central services are on", () => {
    render(() => <ServerSettingsLink server={server} onOpen={() => undefined} />);
    expect(screen.getByRole("button")).toHaveTextContent("Studio Mac server settings");
  });

  it("names the local child server that is active, and says it is on this computer", () => {
    const child = serverSummary({ id: "child-1", name: "Side project", kind: "remote", thisComputer: true });
    render(() => <ServerSettingsLink server={child} thisComputer onOpen={() => undefined} />);
    expect(screen.getByRole("button")).toHaveTextContent("Settings for Side project on this computer");
  });

  it("says it is for this computer, with no server name, when it opens the local server", () => {
    const onOpen = vi.fn();
    render(() => <ServerSettingsLink server={server} thisComputer onOpen={onOpen} />);
    const link = screen.getByRole("button");
    expect(link).toHaveTextContent(/this computer/iu);
    expect(link).not.toHaveTextContent("Studio Mac");
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
