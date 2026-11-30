import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { type ConversationUiBlock, UI_BLOCK_VERSION } from "@openbot/contracts/ui-blocks";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { UiBlockPrompt } from "./UiBlockPrompt";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "vault-cards": true };

/** A card prompt from an earlier conversation: answered, with the brand, last four digits and expiry it stored. */
const oldCardPrompt: ConversationUiBlock = {
  version: UI_BLOCK_VERSION,
  blockId: "vault-card-1",
  spec: {
    type: "form",
    title: "Card for the flight to Lisbon",
    fields: [{ kind: "text", id: "number", label: "Card number" }],
  },
  state: { status: "answered", response: { actionId: "submit", values: { expiry: "08/40" } } },
  vault: { kind: "card", saved: { id: "card-1", name: "Company card", brand: "visa", last4: "4242" } },
};
const pendingCardPrompt: ConversationUiBlock = { ...oldCardPrompt, state: { status: "pending" } };
const oldLoginPrompt: ConversationUiBlock = {
  ...oldCardPrompt,
  blockId: "vault-login-1",
  spec: {
    type: "form",
    title: "Login for the shop",
    fields: [{ kind: "text", id: "website", label: "Website" }],
  },
  state: { status: "answered", response: { actionId: "submit", values: { username: "ada" } } },
  vault: { kind: "login", saved: { id: "login-1", name: "shop.example" } },
};

function show(block: ConversationUiBlock, hiddenFeatures: HiddenFeatures) {
  render(() => (
    <UiBlockPrompt
      block={block}
      agents={[]}
      onSelectAgent={() => undefined}
      onOpenLink={() => undefined}
      hiddenFeatures={hiddenFeatures}
    />
  ));
}

describe("an old card prompt in a conversation", () => {
  afterEach(cleanup);

  it("shows the hidden-feature line and no brand, last four digits or expiry while the cards are hidden", () => {
    show(oldCardPrompt, hidden);
    expect(screen.getByText("This feature is not available in this build.")).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/4242|Visa|08\/40|Company card/u);
  });

  it("shows no open card form for a card prompt that was never answered while the cards are hidden", () => {
    show(pendingCardPrompt, hidden);
    expect(screen.getByText("This feature is not available in this build.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save/iu })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows the saved card, unchanged, when the entry is flipped", () => {
    show(oldCardPrompt, none);
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/Visa/u);
    expect(text).toMatch(/4242/u);
    expect(text).toMatch(/08\/40/u);
    expect(screen.queryByText("This feature is not available in this build.")).toBeNull();
  });

  it("leaves a login prompt alone while the cards are hidden", () => {
    show(oldLoginPrompt, hidden);
    expect(screen.queryByText("This feature is not available in this build.")).toBeNull();
    expect(document.body.textContent).toMatch(/ada|shop\.example/u);
  });
});
