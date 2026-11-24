import { Marketplace } from "@openbot/ui/features/marketplace/Marketplace";
import { createMarketplaceListing } from "@openbot/ui/features/marketplace/marketplace-listing";
import type { MarketplaceModel } from "@openbot/ui/features/marketplace/marketplace-model";
import {
  createMarketplaceNavigation,
  MARKETPLACE_TABS,
  marketplaceTabs,
} from "@openbot/ui/features/marketplace/marketplace-view";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createRoot, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";

function fakeModel() {
  const calls = {
    listAgents: vi.fn(async () => ({ items: [], nextCursor: null })),
    listSkills: vi.fn(async () => ({ items: [], nextCursor: null })),
    readSkills: vi.fn(),
    loadAgent: vi.fn(async () => undefined),
    loadSkill: vi.fn(async () => undefined),
  };
  const known = {
    ...calls,
    apps: () => [],
    agents: () => [],
    error: () => null,
    notice: () => "",
    clearError: () => undefined,
    activeAgentId: () => "",
    canConnectApps: () => false,
  };
  const model: MarketplaceModel = Object.create(known);
  return { model, calls };
}

describe("marketplaceTabs", () => {
  it("is the apps tab alone while central services are off, and all three tabs otherwise", () => {
    expect(marketplaceTabs(true)).toEqual(["apps"]);
    expect(marketplaceTabs(false)).toEqual(MARKETPLACE_TABS);
  });
});

describe("the marketplace navigation with only the apps tab", () => {
  it("opens on apps and stays there, whatever tab or listing asks for", () => {
    const nav = createMarketplaceNavigation(() => ["apps"]);
    expect(nav.tabs()).toEqual(["apps"]);
    expect(nav.state.tab).toBe("apps");
    nav.show("agents");
    flush();
    expect(nav.state.tab).toBe("apps");
    nav.show("skills", { kind: "skillGroup", group: "yours" });
    flush();
    expect(nav.state.tab).toBe("apps");
    expect(nav.state.stack).toEqual([{ kind: "browse" }]);
  });

  it("still switches between all three tabs when they are all offered", () => {
    const nav = createMarketplaceNavigation();
    nav.show("agents");
    flush();
    expect(nav.state.tab).toBe("agents");
    nav.show("skills");
    flush();
    expect(nav.state.tab).toBe("skills");
  });
});

describe("a marketplace listing that is not enabled", () => {
  it("makes no request, not even for its first page", () => {
    const list = vi.fn(async () => ({ items: [], nextCursor: null }));
    createRoot(() => {
      createMarketplaceListing({ list, query: () => "", category: () => null, enabled: () => false });
    });
    flush();
    expect(list).not.toHaveBeenCalled();
  });

  it("loads when it is enabled", () => {
    const list = vi.fn(async () => ({ items: [], nextCursor: null }));
    createRoot(() => {
      createMarketplaceListing({ list, query: () => "", category: () => null, enabled: () => true });
    });
    flush();
    expect(list).toHaveBeenCalled();
  });
});

describe("the marketplace window with only the apps tab", () => {
  function open(tabs: () => ReturnType<typeof marketplaceTabs>) {
    const { model, calls } = fakeModel();
    const nav = createMarketplaceNavigation(tabs);
    render(() => <Marketplace model={model} nav={nav} open={true} onOpenChange={() => undefined} />);
    return { calls, nav };
  }

  it("lists the Apps tab and no Agents or Skills tab, and asks the catalogs for nothing", () => {
    const { calls } = open(() => ["apps"]);
    const kinds = screen.getByRole("navigation");
    expect(kinds).toHaveTextContent("Apps");
    expect(kinds).not.toHaveTextContent(/agents/iu);
    expect(kinds).not.toHaveTextContent(/skills/iu);
    expect(calls.listAgents).not.toHaveBeenCalled();
    expect(calls.listSkills).not.toHaveBeenCalled();
    expect(calls.readSkills).not.toHaveBeenCalled();
    expect(calls.loadAgent).not.toHaveBeenCalled();
    expect(calls.loadSkill).not.toHaveBeenCalled();
  });

  it("does not move to a hidden tab when a deep link asks for it", () => {
    const { calls, nav } = open(() => ["apps"]);
    nav.show("agents", { kind: "agentGroup", category: "coding" });
    flush();
    expect(nav.state.tab).toBe("apps");
    expect(screen.getByRole("navigation")).not.toHaveTextContent(/agents/iu);
    expect(calls.listAgents).not.toHaveBeenCalled();
  });

  it("keeps all three tabs, and asks the catalogs, when they are all offered", () => {
    const { calls } = open(() => MARKETPLACE_TABS);
    const kinds = screen.getByRole("navigation");
    expect(kinds).toHaveTextContent("Agents");
    expect(kinds).toHaveTextContent("Skills");
    fireEvent.click(screen.getByRole("button", { name: /^agents/iu }));
    expect(calls.listAgents).toHaveBeenCalled();
  });
});
