import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServerSettingsStory, serverSettingsArgs } from "../../../stories/server-settings-story";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
};

const hostedSites = {
  api: { list: async () => ({ sites: [], limit: 3, used: 0 }), delete: async () => undefined },
  onOpenSite: () => undefined,
};

async function sectionTitles(
  hiddenFeatures: HiddenFeatures | undefined,
  centralServicesUnavailable: boolean,
): Promise<string[]> {
  render(() => (
    <ServerSettingsStory
      settings={{ ...serverSettingsArgs(), hostedSites, hiddenFeatures, centralServicesUnavailable }}
    />
  ));
  await waitFor(() => expect(screen.getAllByRole("tab").length).toBeGreaterThan(0));
  await new Promise((resolve) => setTimeout(resolve, 50));
  return screen.getAllByRole("tab").map((tab) => tab.textContent?.trim() ?? "");
}

describe("the Server Settings sections with a hosted-sites capability", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lists Sites while the feature is switched off in the table and central services are available", async () => {
    expect(await sectionTitles(none, false)).toContain("Sites");
  });

  it("does not list Sites when hosted sites are hidden, even though central services are available and the host has the capability (HIDE-1's own rule, not T7's)", async () => {
    const titles = await sectionTitles({ ...none, "hosted-sites": true }, false);
    expect(titles).not.toContain("Sites");
    expect(titles).toContain("General");
  });

  it("does not list Sites in this build's own table either (no table passed: the web client and the desktop use the default)", async () => {
    expect(await sectionTitles(undefined, false)).not.toContain("Sites");
  });

  it("changes nothing else in the list when the entry is flipped", async () => {
    const hidden = await sectionTitles({ ...none, "hosted-sites": true }, false);
    cleanup();
    const shown = await sectionTitles(none, false);
    expect(shown.filter((title) => !hidden.includes(title))).toEqual(["Sites"]);
    expect(hidden.filter((title) => !shown.includes(title))).toEqual([]);
  });

  it("still hides Sites under T7's rule when central services are unavailable and the entry is off", async () => {
    expect(await sectionTitles(none, true)).not.toContain("Sites");
  });

  describe("when the modal is asked to open Sites (initialSection)", () => {
    async function openSites(hiddenFeatures: HiddenFeatures) {
      const list = vi.fn(async () => ({ sites: [], limit: 3, used: 0 }));
      const remove = vi.fn(async () => undefined);
      render(() => (
        <ServerSettingsStory
          settings={{
            ...serverSettingsArgs(),
            hostedSites: { api: { list, delete: remove }, onOpenSite: () => undefined },
            hiddenFeatures,
            centralServicesUnavailable: false,
            initialSection: "sites",
          }}
        />
      ));
      await waitFor(() => expect(screen.getAllByRole("tab").length).toBeGreaterThan(0));
      await new Promise((resolve) => setTimeout(resolve, 100));
      return { list, remove };
    }

    it("makes no hosted-site call and shows no Sites panel while hosted sites are hidden", async () => {
      const { list, remove } = await openSites({ ...none, "hosted-sites": true });
      expect(list).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(screen.queryByRole("tab", { name: "Sites" })).toBeNull();
      expect(document.querySelector('[data-tab="sites"]')).toBeNull();
    });

    it("lists the sites once the entry is flipped (so the check above is about the rule, not about the setup)", async () => {
      const { list } = await openSites(none);
      expect(list).toHaveBeenCalled();
      expect(screen.getByRole("tab", { name: "Sites" })).toBeTruthy();
    });
  });
});
