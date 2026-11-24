import { ServerMenu } from "@openbot/ui/features/servers/ServerMenu";
import { fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { serverSummary } from "../../test-support/server-summary";
import { localServerMenu } from "./local-server-menu";

const local = serverSummary({ id: "local", name: "Studio Mac", active: true });
const child = serverSummary({ id: "child-1", name: "Side project", kind: "remote", thisComputer: true, active: false });

function handlers() {
  return {
    select: vi.fn(),
    createLocal: vi.fn(),
    onSetMuted: vi.fn(),
    onOpenNotificationSettings: vi.fn(),
    onOpenSettings: vi.fn(),
  };
}

describe("localServerMenu", () => {
  it("lists the local server and its local children, switches, creates and opens settings, and nothing else", () => {
    const menu = localServerMenu({ servers: [local, child], ...handlers() });
    expect(Object.keys(menu).sort()).toEqual(
      [
        "hideLayout",
        "onCreateLocal",
        "onOpenNotificationSettings",
        "onOpenSettings",
        "onSelect",
        "onSetMuted",
        "onViewChange",
        "servers",
        "view",
      ].sort(),
    );
    expect(menu.servers).toEqual([local, child]);
    expect(menu.view).toBe("menu");
  });

  it("offers no add-remote, join, hosted, install, plan, credit, leave, delete, restart, remove or hide", () => {
    const keys = Object.keys(localServerMenu({ servers: [local], ...handlers() }));
    for (const key of [
      "onAdd",
      "addCreatesServer",
      "onInstallServer",
      "hiddenLocal",
      "credits",
      "planDeletesAt",
      "onRenewPlan",
      "onLeave",
      "onDelete",
      "canDelete",
      "onRestart",
      "canRestart",
      "onRemove",
      "canRemove",
      "onHide",
      "canHide",
    ]) {
      expect(keys, key).not.toContain(key);
    }
  });

  it("shows every server even when the saved preference hides the local one", () => {
    const menu = localServerMenu({ servers: [local, child], ...handlers() });
    expect(menu.servers.map((server) => server.id)).toEqual(["local", "child-1"]);
  });
});

describe("the server menu in a local-only build", () => {
  function open() {
    const calls = handlers();
    const menu = localServerMenu({ servers: [local, child], ...calls });
    const remote = vi.fn();
    vi.stubGlobal("openbot", {
      hostedServers: { list: remote, openCheckout: remote },
      auth: { onEvent: remote },
      servers: { join: remote },
    });
    render(() => <ServerMenu {...menu} serverName={local.name} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: /open server menu/iu }), {
      button: 0,
      pointerType: "mouse",
    });
    return { calls, remote };
  }

  it("lists the local server and the local child, and nothing about remote servers, hosting, plans or credits", async () => {
    open();
    const menu = await screen.findByRole("menu", { name: /server menu/iu });
    expect(within(menu).getByText("Studio Mac")).toBeInTheDocument();
    expect(within(menu).getByText("Side project")).toBeInTheDocument();
    expect(within(menu).getByText("New server on this computer")).toBeInTheDocument();
    for (const text of [/another computer/iu, /remote/iu, /join/iu, /hosted/iu, /plan/iu, /credit/iu, /invite/iu]) {
      expect(within(menu).queryByText(text)).toBeNull();
    }
    expect(within(menu).queryByText(/layout/iu)).toBeNull();
  });

  it("switches to a local child without any central call", async () => {
    const { calls, remote } = open();
    const menu = await screen.findByRole("menu", { name: /server menu/iu });
    fireEvent.click(within(menu).getByText("Side project"));
    await waitFor(() => expect(calls.select).toHaveBeenCalledWith("child-1"));
    expect(remote).not.toHaveBeenCalled();
  });

  it("creates a local server without any central call", async () => {
    const { calls, remote } = open();
    const menu = await screen.findByRole("menu", { name: /server menu/iu });
    const item = within(menu).getByRole("menuitem", { name: /new server on this computer/iu });
    item.focus();
    fireEvent.keyDown(item, { key: "Enter" });
    await waitFor(() => expect(calls.createLocal).toHaveBeenCalledTimes(1));
    expect(remote).not.toHaveBeenCalled();
  });
});
