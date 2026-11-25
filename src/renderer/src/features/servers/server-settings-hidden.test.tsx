import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { VaultState } from "@openbot/contracts/ipc";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServerSettingsStory, serverSettingsArgs } from "../../../stories/server-settings-story";
import { createVaultStore } from "../vault/stores/vault-store";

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

  describe("with a CRM host (the Experimental section holds only the CRM switch)", () => {
    const crm = {
      overview: async () => {
        throw new Error("not used");
      },
      settings: async () => ({ enabled: false }),
      setSettings: async () => ({ enabled: true }),
      onChanged: () => () => undefined,
    };

    async function titles(hiddenFeatures: HiddenFeatures | undefined): Promise<string[]> {
      render(() => (
        <ServerSettingsStory
          settings={{
            ...serverSettingsArgs(),
            crm: Object.create(crm),
            hiddenFeatures,
            centralServicesUnavailable: false,
          }}
        />
      ));
      await waitFor(() => expect(screen.getAllByRole("tab").length).toBeGreaterThan(0));
      await new Promise((resolve) => setTimeout(resolve, 50));
      return screen.getAllByRole("tab").map((tab) => tab.textContent?.trim() ?? "");
    }

    it("lists Experimental while the CRM is not hidden", async () => {
      expect(await titles(none)).toContain("Experimental");
    });

    it("lists no Experimental section when the CRM is hidden, whether the table is passed or is this build's own", async () => {
      expect(await titles({ ...none, crm: true })).not.toContain("Experimental");
      cleanup();
      expect(await titles(undefined)).not.toContain("Experimental");
    });

    it("changes nothing else in the list when the CRM entry is flipped", async () => {
      const hidden = await titles({ ...none, crm: true });
      cleanup();
      const shown = await titles(none);
      expect(shown.filter((title) => !hidden.includes(title))).toEqual(["Experimental"]);
      expect(hidden.filter((title) => !shown.includes(title))).toEqual([]);
    });
  });
});

describe("the Vault line of Server Settings", () => {
  afterEach(cleanup);

  const state: VaultState = { status: "ready", items: [] };
  const store = createVaultStore({
    list: async () => state,
    save: async () => state,
    remove: async () => state,
    reveal: async () => "",
    copy: async () => undefined,
    reset: async () => state,
    codes: async () => ({ codes: [] }),
    onChanged: () => () => undefined,
  });
  const link = {
    state: { status: { state: "disconnected", email: null, error: null } },
    refresh: async () => undefined,
    subscribe: () => () => undefined,
    connect: async () => undefined,
    cancel: async () => undefined,
    disconnect: async () => undefined,
  } as const;

  async function vaultLine(hiddenFeatures: HiddenFeatures | undefined): Promise<string> {
    render(() => (
      <ServerSettingsStory
        settings={{
          ...serverSettingsArgs(),
          vault: { store, apiKeys: false, twoStep: false, link, hiddenFeatures },
          hiddenFeatures,
          centralServicesUnavailable: true,
          initialSection: "vault",
        }}
      />
    ));
    await waitFor(() => expect(screen.getAllByRole("tab").length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 100));
    return (
      Array.from(document.querySelectorAll("p, div, span"))
        .filter((element) => element.children.length === 0)
        .map((element) => element.textContent?.trim() ?? "")
        .find((text) => text.startsWith("Save logins, ")) ?? ""
    );
  }

  it("names no card while cards are hidden, with the table passed or the build's own", async () => {
    expect(await vaultLine({ ...none, "vault-cards": true })).toBe(
      "Save logins, contact info and API keys for the agents on this server.",
    );
    cleanup();
    expect(await vaultLine(undefined)).toBe("Save logins, contact info and API keys for the agents on this server.");
  });

  it("keeps the old line when the entry is flipped", async () => {
    expect(await vaultLine(none)).toBe("Save logins, cards, contact info and API keys for the agents on this server.");
  });
});
