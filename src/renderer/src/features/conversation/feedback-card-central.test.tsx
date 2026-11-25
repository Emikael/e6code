import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatActionMarkerModel } from "@openbot/ui/data";
import { ChatActionMarker } from "@openbot/ui/features/conversation/ChatActionMarker";
import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { onlyWhileCentralOn } from "../../central-services";

/**
 * An old "feedback sent" card in a stored conversation still shows what was sent, but Fix and Remove lead to a
 * central call that is refused while central services are off (T7), so the card does not offer them. The history stays.
 */
const marker: Extract<ChatActionMarkerModel, { kind: "feedback-sent" }> = {
  kind: "feedback-sent",
  messageId: "message-1",
  title: "The sidebar flickers",
  number: 42,
  url: "https://github.com/example/example/issues/42",
  withdrawn: false,
  timestamp: "2026-01-01T00:00:00.000Z",
};

describe("a stored feedback-sent card", () => {
  it("shows no Fix or Remove action when no change action is given, and keeps the title and the issue link", () => {
    render(() => <ChatActionMarker marker={marker} agents={[]} onSelectAgent={() => undefined} />);
    expect(screen.getByText(marker.title)).toBeInTheDocument();
    expect(screen.getByRole("link")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /fix or remove/iu })).toBeNull();
  });

  it("shows Fix or Remove when the change actions are given (central services on)", () => {
    render(() => (
      <ChatActionMarker
        marker={marker}
        agents={[]}
        onSelectAgent={() => undefined}
        onWithdrawFeedback={async () => "withdrawn"}
        onRequestFeedbackChange={() => undefined}
      />
    ));
    expect(screen.getByRole("button", { name: /fix or remove/iu })).toBeInTheDocument();
  });

  it("gets no change action while central services are off, and the action otherwise", () => {
    const change = vi.fn();
    expect(onlyWhileCentralOn(true, change)).toBeUndefined();
    expect(onlyWhileCentralOn(false, change)).toBe(change);
    expect(onlyWhileCentralOn(false, undefined)).toBeUndefined();
  });

  it("is wired that way in the conversation timeline: both change actions go through the central-services gate", () => {
    const source = readFileSync(join(import.meta.dirname, "ConversationTimeline.tsx"), "utf8");
    const flat = source.replace(/\s+/gu, " ");
    expect(flat).toMatch(
      /onWithdrawFeedback=\{ ?onlyWhileCentralOn\( ?centralOff\(\), ?withdrawFeedback\(\),? ?\) ?\}/u,
    );
    expect(flat).toMatch(
      /onRequestFeedbackChange=\{ ?onlyWhileCentralOn\( ?centralOff\(\), ?requestFeedbackChange\(\),? ?\) ?\}/u,
    );
  });
});
