// @vitest-environment node

import http from "node:http";
import https from "node:https";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostedSiteCoordinator } from "./hosted-site-coordinator";

/** A dependency that is not under test: every property is another stand-in and calling one is recorded. */
function standIn(path: string, used: string[]): () => undefined {
  const target = () => undefined;
  return new Proxy(target, {
    get: (_t, key) => (key === "then" || typeof key === "symbol" ? undefined : standIn(`${path}.${String(key)}`, used)),
    apply: () => {
      used.push(path);
      return undefined;
    },
  });
}

describe("the hosted-site coordinator at start-up, while hosted sites are hidden", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("still reconciles the historical running site events on this computer, and makes no network call and no call to the site service", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const httpSpy = vi.spyOn(http, "request");
    const httpsSpy = vi.spyOn(https, "request");
    const used: string[] = [];
    const recorded: { status: string; operationId: string }[] = [];
    const database = {
      pendingHostedSiteTerminalEvents: () => [],
      activeHostedSiteConversationEvents: () => [
        {
          agentId: "agent-1",
          threadId: "thread-1",
          turnId: "turn-1",
          event: {
            operationId: "op-1",
            action: "publish" as const,
            siteId: "site-1",
            title: "Demo",
            hostname: "demo.openbot.site",
            url: "https://demo.openbot.site",
          },
        },
      ],
      recordPendingHostedSiteTerminalEvent: (event: { status: string; operationId: string }) => {
        recorded.push({ status: event.status, operationId: event.operationId });
      },
    };
    const sites = Object.create(standIn("hostedSites", used));
    const coordinator = new HostedSiteCoordinator({
      store: Object.create({ database, ensureThreadIdNow: () => "thread-1" }),
      conversation: Object.create(standIn("conversation", used)),
      hostedSites: sites,
      emitError: () => undefined,
      reportFailure: () => undefined,
      isStopping: () => true,
      redact: (text) => text,
    });
    coordinator.restore();
    expect(recorded).toEqual([{ status: "interrupted", operationId: "op-1" }]);
    expect(used.filter((path) => path.startsWith("hostedSites"))).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(httpSpy).not.toHaveBeenCalled();
    expect(httpsSpy).not.toHaveBeenCalled();
  });
});
