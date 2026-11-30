import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import type { VaultItemSummary, VaultState } from "@openbot/contracts/ipc";
import { VaultPanel } from "@openbot/ui/features/vault/VaultPanel";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServerVaultPanel } from "./ServerVaultPanel";
import type { LinkAccountStore } from "./stores/link-account-store";
import { createVaultStore } from "./stores/vault-store";

const items: VaultItemSummary[] = [
  {
    id: "login-1",
    kind: "login",
    website: "github.com",
    username: "ada",
    notes: "",
    hasPassword: true,
    hasTwoStep: false,
  },
  {
    id: "card-1",
    kind: "card",
    label: "Company card",
    nameOnCard: "Ada Lovelace",
    brand: "visa",
    last4: "4242",
    expMonth: 8,
    expYear: 2040,
    billingContactId: null,
    fillSites: [],
  },
  {
    id: "contact-1",
    kind: "contact",
    label: "Office",
    fullName: "Ada Lovelace",
    address: "",
    address2: "",
    city: "London",
    region: "",
    postalCode: "",
    country: "GB",
    phone: "",
    email: "ada@example.com",
  },
];
const state: VaultState = { status: "ready", items };
const link = {
  status: { state: "disconnected", email: null, error: null } as const,
  onConnect: async () => undefined,
  onCancel: async () => undefined,
  onDisconnect: async () => undefined,
};

function panel(cards: boolean | undefined, shown: VaultState = state) {
  render(() => (
    <VaultPanel
      state={shown}
      apiKeys={false}
      onSave={vi.fn(async () => undefined)}
      onDelete={vi.fn(async () => undefined)}
      onReveal={vi.fn(async () => "")}
      onCopy={vi.fn(async () => undefined)}
      onCopyText={vi.fn(async () => undefined)}
      onReset={vi.fn(async () => undefined)}
      link={link}
      cards={cards}
    />
  ));
}

const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent?.trim() ?? "");

async function newItemChoices(): Promise<string[]> {
  const trigger = screen.getByRole("button", { name: /new item/iu });
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
  fireEvent.keyDown(trigger, { key: "Enter" });
  await waitFor(() => expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0));
  return screen.getAllByRole("menuitem").map((item) => item.textContent?.trim() ?? "");
}

describe("the Vault panel while payment cards are hidden", () => {
  afterEach(cleanup);

  it("shows the All, Logins and Contacts tabs with exact counts, and no Cards tab", () => {
    panel(false);
    expect(tabs()).toEqual(["All 2", "Logins 1", "Contact info 1"]);
  });

  it("shows no card in the All tab and no Link row", () => {
    panel(false);
    expect(screen.queryByText("Company card")).toBeNull();
    expect(screen.queryByText(/4242/u)).toBeNull();
    expect(screen.getAllByText("github.com").length).toBeGreaterThan(0);
    expect(screen.queryByText(/link/iu)).toBeNull();
  });

  it("offers Login and Contact, not Card, in the new item menu", async () => {
    panel(false);
    expect(await newItemChoices()).toEqual(["Login", "Contact info"]);
  });

  it("shows the Cards tab, the card and the new Card choice again when cards are shown", async () => {
    panel(true);
    expect(tabs()).toEqual(["All 3", "Logins 1", "Cards 1", "Contact info 1"]);
    expect(screen.getAllByText("Company card").length).toBeGreaterThan(0);
    expect(await newItemChoices()).toEqual(["Login", "Card", "Contact info"]);
  });

  it("shows cards when no value is given (the panel itself is not told what to hide)", () => {
    panel(undefined);
    expect(tabs()).toContain("Cards 1");
  });
});

describe("the Vault intro and empty state while payment cards are hidden", () => {
  afterEach(cleanup);

  const empty: VaultState = { status: "ready", items: [] };
  const scoped: VaultState = { status: "ready", items: [], agentScope: true };
  const cardWording = /\bcards?\b/iu;

  const INTRO_HIDDEN =
    "Every agent on this server can use these items. E6 Code types passwords and security codes into the page, so agents never see them. Agents read API keys from a file, not from the chat.";
  const INTRO_SHOWN =
    "Every agent on this server can use these items. E6 Code types passwords, card numbers and security codes into the page, so agents never see them. Agents read API keys from a file, not from the chat.";
  const SCOPED_HIDDEN =
    "Each item is for the agents that you choose. E6 Code types passwords and security codes into the page, so agents never see them. Agents read API keys from a file, not from the chat. All agents run as the same system user, so an agent can also read an API key file that is for other agents.";
  const SCOPED_SHOWN =
    "Each item is for the agents that you choose. E6 Code types passwords, card numbers and security codes into the page, so agents never see them. Agents read API keys from a file, not from the chat. All agents run as the same system user, so an agent can also read an API key file that is for other agents.";
  const EMPTY_HIDDEN = "Nothing saved yet. Add a login, contact info or API key with New item.";
  const EMPTY_SHOWN = "Nothing saved yet. Add a login, card, contact info or API key with New item.";

  it("says nothing about cards in the intro or the empty state", () => {
    panel(false, empty);
    expect(screen.getByText(INTRO_HIDDEN)).toBeTruthy();
    expect(screen.getAllByText(EMPTY_HIDDEN).length).toBeGreaterThan(0);
    expect(screen.queryByText(cardWording)).toBeNull();
  });

  it("uses the card-free intro for an agent-scoped Vault too", () => {
    panel(false, scoped);
    expect(screen.getByText(SCOPED_HIDDEN)).toBeTruthy();
    expect(screen.queryByText(cardWording)).toBeNull();
  });

  it("shows the empty state without cards when every stored item is a card", () => {
    const onlyCards: VaultState = { status: "ready", items: items.filter((item) => item.kind === "card") };
    panel(false, onlyCards);
    expect(screen.getAllByText(EMPTY_HIDDEN).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Company card|4242/u)).toBeNull();
  });

  it("keeps the old intro and empty text unchanged when cards are shown or no value is given", () => {
    panel(true, empty);
    expect(screen.getByText(INTRO_SHOWN)).toBeTruthy();
    expect(screen.getAllByText(EMPTY_SHOWN).length).toBeGreaterThan(0);
    cleanup();
    panel(undefined, scoped);
    expect(screen.getByText(SCOPED_SHOWN)).toBeTruthy();
  });
});

describe("the server Vault panel and the Link account", () => {
  afterEach(cleanup);

  const none = {
    crm: false,
    "chat-bridges": false,
    "hosted-sites": false,
    "image-generation": false,
    "vault-cards": false,
    "github-connector": false,
  } as const;

  async function mount(hiddenFeatures: HiddenFeatures) {
    const calls: string[] = [];
    const vault = createVaultStore({
      list: async () => state,
      save: async () => state,
      remove: async () => state,
      reveal: async () => "",
      copy: async () => undefined,
      reset: async () => state,
      codes: async () => ({ codes: [] }),
      onChanged: () => () => undefined,
    });
    const linkStore: LinkAccountStore = {
      state: { status: { state: "disconnected", email: null, error: null } },
      refresh: async () => void calls.push("refresh"),
      subscribe: () => {
        calls.push("subscribe");
        return () => undefined;
      },
      connect: async () => void calls.push("connect"),
      cancel: async () => void calls.push("cancel"),
      disconnect: async () => void calls.push("disconnect"),
    };
    render(() => (
      <ServerVaultPanel
        store={vault}
        apiKeys={false}
        twoStep={false}
        link={linkStore}
        hiddenFeatures={hiddenFeatures}
        menuMount={undefined}
      />
    ));
    await waitFor(() => expect(screen.getAllByRole("tab").length).toBeGreaterThan(0));
    return { calls, tabs: screen.getAllByRole("tab").map((tab) => tab.textContent?.trim() ?? "") };
  }

  it("never reads or subscribes to the Link account while the cards are hidden, and shows no Cards tab", async () => {
    const { calls, tabs: shown } = await mount({ ...none, "vault-cards": true });
    expect(calls).toEqual([]);
    expect(shown).toEqual(["All 2", "Logins 1", "Contact info 1"]);
  });

  it("reads and subscribes to the Link account again when the entry is flipped", async () => {
    const { calls, tabs: shown } = await mount(none);
    expect(calls.sort()).toEqual(["refresh", "subscribe"]);
    expect(shown).toContain("Cards 1");
  });
});
