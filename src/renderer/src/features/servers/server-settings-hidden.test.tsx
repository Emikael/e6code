import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { VaultItemSummary, VaultState } from "@openbot/contracts/ipc";
import { translateFor } from "@openbot/i18n";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VAULT_COPY_SELECTORS, vaultCopyVerdict } from "../../../../../scripts/e6-hidden-surfaces";
import { ServerSettingsStory, serverSettingsArgs } from "../../../stories/server-settings-story";
import { createVaultStore } from "../vault/stores/vault-store";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};

const hostedSites = {
  api: { list: async () => ({ sites: [], limit: 3, used: 0 }), delete: async () => undefined },
  onOpenSite: () => undefined,
};

/** The settings take no `undefined` table: with none given, they are given no table at all. */
const tableOf = (hiddenFeatures: HiddenFeatures | undefined) => (hiddenFeatures ? { hiddenFeatures } : {});

async function sectionTitles(
  hiddenFeatures: HiddenFeatures | undefined,
  centralServicesUnavailable: boolean,
): Promise<string[]> {
  render(() => (
    <ServerSettingsStory
      settings={{ ...serverSettingsArgs(), hostedSites, ...tableOf(hiddenFeatures), centralServicesUnavailable }}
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
            ...tableOf(hiddenFeatures),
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

  interface Opened {
    /** The Vault line under the Server Settings title. */
    readonly header: string;
    /** The intro of the Vault panel. */
    readonly intro: string;
    /** Whether the Vault panel has a Cards tab. */
    readonly cardsTab: boolean;
  }

  const leaf = (startsWith: string) =>
    Array.from(document.querySelectorAll("p, div, span"))
      .filter((element) => element.children.length === 0)
      .map((element) => element.textContent?.trim() ?? "")
      .find((text) => text.startsWith(startsWith)) ?? "";

  /** `modalTable` is the one table given to the modal; `vaultTable` is the one carried by the Vault options. */
  async function open(modalTable: HiddenFeatures | undefined, vaultTable?: HiddenFeatures): Promise<Opened> {
    render(() => (
      <ServerSettingsStory
        settings={{
          ...serverSettingsArgs(),
          vault: { store, apiKeys: false, twoStep: false, link, hiddenFeatures: vaultTable },
          ...tableOf(modalTable),
          centralServicesUnavailable: true,
          initialSection: "vault",
        }}
      />
    ));
    await waitFor(() => expect(screen.getAllByRole("tab").length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 100));
    return {
      header: leaf("Save logins, "),
      intro: leaf("Every agent on this server can use these items."),
      cardsTab: screen.queryByRole("tab", { name: /^Cards\b/u }) !== null,
    };
  }

  const HEADER_HIDDEN = "Save logins, contact info and API keys for the agents on this server.";
  const HEADER_SHOWN = "Save logins, cards, contact info and API keys for the agents on this server.";
  const INTRO_SHOWN = "card numbers";

  it("names no card while cards are hidden, with the table passed or the build's own", async () => {
    const passed = await open({ ...none, "vault-cards": true });
    expect(passed.header).toBe(HEADER_HIDDEN);
    expect(passed.intro).not.toContain(INTRO_SHOWN);
    expect(passed.cardsTab).toBe(false);
    cleanup();
    const own = await open(undefined);
    expect(own.header).toBe(HEADER_HIDDEN);
    expect(own.cardsTab).toBe(false);
  });

  it("flips the header and the Vault panel together from ONE table given to the modal only", async () => {
    const flipped = await open(none);
    expect(flipped.header).toBe(HEADER_SHOWN);
    expect(flipped.intro).toContain(INTRO_SHOWN);
    expect(flipped.cardsTab).toBe(true);
  });

  it("keeps the panel hidden with the modal's hidden table even when the Vault options carry a flipped one", async () => {
    const mixed = await open({ ...none, "vault-cards": true }, none);
    expect(mixed.header).toBe(HEADER_HIDDEN);
    expect(mixed.cardsTab).toBe(false);
  });

  it("uses the table of the Vault options for both when the modal is given none", async () => {
    const fromOptions = await open(undefined, none);
    expect(fromOptions.header).toBe(HEADER_SHOWN);
    expect(fromOptions.cardsTab).toBe(true);
  });
});

describe("the copy read of the hidden-vault-tabs step on a Vault that holds the user's own text", () => {
  afterEach(cleanup);

  const t = translateFor("en");
  const userItems: VaultItemSummary[] = [
    {
      id: "contact-1",
      kind: "contact",
      label: "Library card renewal",
      fullName: "Ada Lovelace",
      address: "",
      address2: "",
      city: "London",
      region: "",
      postalCode: "",
      country: "GB",
      phone: "",
      email: "ada@example.test",
    },
    {
      id: "login-1",
      kind: "login",
      website: "card-shop.example.test",
      username: "card-ada",
      notes: "my card pin is in the drawer",
      hasPassword: true,
      hasTwoStep: false,
    },
  ];
  const storeOf = (items: VaultItemSummary[]) => {
    const state: VaultState = { status: "ready", items };
    return createVaultStore({
      list: async () => state,
      save: async () => state,
      remove: async () => state,
      reveal: async () => "",
      copy: async () => undefined,
      reset: async () => state,
      codes: async () => ({ codes: [] }),
      onChanged: () => () => undefined,
    });
  };
  const link = {
    state: { status: { state: "disconnected", email: null, error: null } },
    refresh: async () => undefined,
    subscribe: () => () => undefined,
    connect: async () => undefined,
    cancel: async () => undefined,
    disconnect: async () => undefined,
  } as const;

  /** What the step reads, with the same selectors, from the real modal. */
  async function read(table: HiddenFeatures, options: { items?: VaultItemSummary[]; query?: string } = {}) {
    const items = options.items ?? userItems;
    render(() => (
      <ServerSettingsStory
        settings={{
          ...serverSettingsArgs(),
          vault: { store: storeOf(items), apiKeys: false, twoStep: false, link },
          hiddenFeatures: table,
          centralServicesUnavailable: true,
          initialSection: "vault",
        }}
      />
    ));
    await waitFor(() => expect(screen.getAllByRole("tab").length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (options.query !== undefined) {
      fireEvent.input(screen.getByPlaceholderText("Search Vault"), { target: { value: options.query } });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const texts = (selector: string) =>
      Array.from(document.querySelectorAll(selector)).map((element) => element.textContent?.trim() ?? "");
    return {
      intro: texts(VAULT_COPY_SELECTORS.intro),
      empty: texts(VAULT_COPY_SELECTORS.empty),
      allCount: items.length,
      headerNew: screen.queryAllByText(t("server.settings.vaultDescriptionNoCards")).length,
      headerOld: screen.queryAllByText(t("server.settings.vaultDescription")).length,
    };
  }

  it("passes, and the read holds no user text, although the user's items say card", async () => {
    const captured = await read({ ...none, "vault-cards": true });
    expect(document.body.textContent).toContain("Library card renewal");
    expect(JSON.stringify(captured)).not.toMatch(/Library|card-ada|card pin|card-shop|ada@example/u);
    const verdict = vaultCopyVerdict(captured, t);
    expect(verdict.ok).toBe(true);
    expect(verdict.detail).not.toMatch(/Library|card-ada|card pin|card-shop|ada@example/u);
  });

  it("still fails on a real card wording regression in the intro, without printing any text", async () => {
    const captured = await read(none);
    const verdict = vaultCopyVerdict(captured, t);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("intro");
    expect(verdict.detail).not.toMatch(/Library|card-ada|card pin|card-shop|ada@example|card numbers/u);
  });

  const QUERY = "library card renewal no such item";

  it("never reads the no-match row: a populated Vault with a non-matching query that says card still passes, with no query text anywhere", async () => {
    const captured = await read({ ...none, "vault-cards": true }, { query: QUERY });
    expect(document.body.textContent).toContain(`“${QUERY}”`);
    expect(JSON.stringify(captured)).not.toMatch(/library|renewal|no such item/iu);
    const verdict = vaultCopyVerdict(captured, t);
    expect(verdict.ok).toBe(true);
    expect(verdict.detail).not.toMatch(/library|renewal|no such item/iu);
  });

  it("still fails on a card wording regression in the real empty state, without printing any text", async () => {
    const captured = await read(none, { items: [] });
    expect(captured.empty.length).toBeGreaterThan(0);
    const verdict = vaultCopyVerdict(captured, t);
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("empty-state row");
    expect(verdict.detail).not.toMatch(/Nothing saved|login, card/u);
  });
});
