import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createOpenBotInviteUrl } from "@openbot/contracts/invite-links";
import { describe, expect, it } from "vitest";
import { type DeepLink, deepLinkRoute, parseDeepLink } from "./deep-link-router";

const INVITE = createOpenBotInviteUrl({
  apiUrl: "https://api.openbot.run",
  serverId: "0b8f2c1e-3d4a-4b5c-8d6e-7f8091a2b3c4",
  fingerprint: "a".repeat(43),
  token: "b".repeat(43),
});

function parsed(value: string): DeepLink {
  const link = parseDeepLink(value);
  if (link === null) throw new Error(`${value} did not parse`);
  return link;
}

describe("deepLinkRoute while central services are available", () => {
  it("hands invites, plugin, template and listing links to the renderer, and the callbacks to the main process", () => {
    expect(deepLinkRoute({ kind: "invite", url: INVITE }, true)).toBe("renderer");
    expect(deepLinkRoute({ kind: "plugin", slug: "notion" }, true)).toBe("renderer");
    expect(deepLinkRoute({ kind: "agent-template", id: "a1" }, true)).toBe("renderer");
    expect(deepLinkRoute({ kind: "marketplace", link: { kind: "skill", id: "s1" } }, true)).toBe("renderer");
    expect(deepLinkRoute({ kind: "mcp-auth", state: "s", code: "c" }, true)).toBe("mcp-auth");
    expect(deepLinkRoute({ kind: "slack-workspace", nonce: "n", grant: "g" }, true)).toBe("messaging");
  });
});

describe("deepLinkRoute while central services are not available", () => {
  it("answers invite, join, template and agent or skill listing links with 'not available'", () => {
    expect(deepLinkRoute({ kind: "invite", url: INVITE }, false)).toBe("unavailable");
    expect(deepLinkRoute({ kind: "agent-template", id: "a1" }, false)).toBe("unavailable");
    expect(deepLinkRoute({ kind: "marketplace", link: { kind: "agent", id: "a1" } }, false)).toBe("unavailable");
    expect(deepLinkRoute({ kind: "marketplace", link: { kind: "skill", id: "s1" } }, false)).toBe("unavailable");
  });

  it("keeps the MCP OAuth callback and the plugin link, which need no central service", () => {
    expect(deepLinkRoute({ kind: "mcp-auth", state: "s", code: "c" }, false)).toBe("mcp-auth");
    expect(deepLinkRoute({ kind: "plugin", slug: "notion" }, false)).toBe("renderer");
  });

  it("applies to a real e6code2://join URL after parsing", () => {
    const link = parsed(INVITE);
    expect(link.kind).toBe("invite");
    expect(deepLinkRoute(link, false)).toBe("unavailable");
  });
});

describe("how the main process uses the route (source guard, supporting evidence)", () => {
  const source = readFileSync(join(import.meta.dirname, "index.ts"), "utf8");

  it("answers an unavailable link before anything is stored or sent, and keeps nothing from the launch arguments", () => {
    const accept = source.slice(source.indexOf("function acceptDeepLink"), source.indexOf("function sendDeepLink"));
    expect(accept.indexOf('route === "unavailable"')).toBeGreaterThan(-1);
    expect(accept.indexOf('route === "unavailable"')).toBeLessThan(accept.indexOf("pendingDeepLink = link"));
    const take = source.slice(
      source.indexOf("function takeRendererDeepLink"),
      source.indexOf("function receiveMessagingInstall"),
    );
    expect(take).toMatch(/=== "unavailable"\) \{\s+announceLinkUnavailable\(\);\s+return null;/u);
  });
});
