import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { describe, expect, it } from "vitest";
import { marketplaceSuggestionKnown } from "./MarketplaceSuggestionChatCard";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "chat-bridges": true };

describe("an old Marketplace suggestion in a conversation", () => {
  it("is not shown for the four chat apps while they are hidden, and still shown for the other apps", () => {
    for (const app of ["slack", "discord", "telegram", "whatsapp"])
      expect(marketplaceSuggestionKnown(app, hidden), app).toBe(false);
    for (const app of ["github", "onepassword", "bitwarden", "protonpass", "notion"])
      expect(marketplaceSuggestionKnown(app, hidden), app).toBe(true);
  });

  it("is shown for the chat apps again when the entry is flipped", () => {
    for (const app of ["slack", "discord", "telegram", "whatsapp"])
      expect(marketplaceSuggestionKnown(app, none), app).toBe(true);
  });
});
