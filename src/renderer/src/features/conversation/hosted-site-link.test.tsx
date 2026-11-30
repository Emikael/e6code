import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatActionMarkerModel } from "@openbot/ui/data";
import { ChatActionMarker } from "@openbot/ui/features/conversation/ChatActionMarker";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { hostedSiteOpener } from "../../central-services";

const NONE_HIDDEN = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
} as const;

/**
 * A stored hosted-site publish event (from imported history or an archive) must not become a link to an OpenBot site
 * while central services are off (T8): the host name stays as plain text and the rest of the event is shown.
 */

const marker: Extract<ChatActionMarkerModel, { kind: "hosted-site" }> = {
  kind: "hosted-site",
  sourceAgentId: "chief",
  action: "publish",
  status: "succeeded",
  operationId: "publish-1",
  siteId: "site-1",
  title: "Launch page",
  hostname: "launch-page-23456789ab.openbot.site",
  url: "https://launch-page-23456789ab.openbot.site",
  timestamp: "2026-01-01T00:00:00.000Z",
};

describe("a stored hosted-site publish event", () => {
  it("is plain text with no open button when no opener is given, and keeps the host name", () => {
    render(() => <ChatActionMarker marker={marker} agents={[]} onSelectAgent={() => undefined} />);
    expect(screen.getByText(marker.hostname ?? "")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /open/iu })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("is an open button when an opener is given (central services on)", () => {
    const open = vi.fn();
    render(() => (
      <ChatActionMarker marker={marker} agents={[]} onSelectAgent={() => undefined} onOpenHostedSite={open} />
    ));
    fireEvent.click(screen.getByRole("button", { name: /open/iu }));
    expect(open).toHaveBeenCalledWith(marker.url);
  });

  it("gets no opener while central services are off, and the opener otherwise (with hosted sites shown)", () => {
    const open = vi.fn();
    expect(hostedSiteOpener(true, open, NONE_HIDDEN)).toBeUndefined();
    expect(hostedSiteOpener(false, open, NONE_HIDDEN)).toBe(open);
  });

  it("gets no opener while hosted sites are hidden, whatever central services are (HIDE-1's own rule)", () => {
    const open = vi.fn();
    expect(hostedSiteOpener(false, open, { ...NONE_HIDDEN, "hosted-sites": true })).toBeUndefined();
    expect(hostedSiteOpener(false, open)).toBeUndefined();
  });

  it("is wired through that gate in the conversation timeline", () => {
    const source = readFileSync(join(import.meta.dirname, "ConversationTimeline.tsx"), "utf8");
    expect(source).toMatch(/onOpenHostedSite=\{hostedSiteOpener\(\s*centralOff\(\),/u);
  });
});
