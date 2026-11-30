// @vitest-environment node

import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { CONNECTORS_CAPABILITY, CONNECTORS_ROUTES } from "@openbot/contracts/team-protocol/connectors-v1";
import { DISCORD_ACCESS_CAPABILITY, DISCORD_ACCESS_ROUTES } from "@openbot/contracts/team-protocol/discord-access-v1";
import {
  WHATSAPP_CONNECTOR_CAPABILITY,
  WHATSAPP_CONNECTOR_ROUTES,
} from "@openbot/contracts/team-protocol/whatsapp-connector-v1";
import {
  WHATSAPP_STATUS_REACTIONS_CAPABILITY,
  WHATSAPP_STATUS_REACTIONS_ROUTES,
} from "@openbot/contracts/team-protocol/whatsapp-status-reactions-v1";
import {
  WHATSAPP_WORKING_MESSAGE_CAPABILITY,
  WHATSAPP_WORKING_MESSAGE_ROUTES,
} from "@openbot/contracts/team-protocol/whatsapp-working-message-v1";
import { describe, expect, it } from "vitest";
import type { TeamApiConnectors } from "./dependencies";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { routeConnectors } from "./route-connectors";
import { routeDiscordAccess } from "./route-discord-access";
import { routeWhatsAppConnector } from "./route-whatsapp-connector";
import { routeWhatsAppStatusReactions } from "./route-whatsapp-status-reactions";
import { routeWhatsAppWorkingMessage } from "./route-whatsapp-working-message";

const used: string[] = [];

/** Every service the routes could reach: touching one is recorded, and calling one fails. */
function standIn(path: string): () => undefined {
  const target = () => undefined;
  return new Proxy(target, {
    get: (_t, key) => (key === "then" || typeof key === "symbol" ? undefined : standIn(`${path}.${String(key)}`)),
    apply: () => {
      used.push(path);
      throw new Error("The service was used.");
    },
  });
}

function context(path: string, capabilities: string[]): TeamApiRequestContext {
  const request = new IncomingMessage(new Socket());
  request.url = path;
  request.push(Buffer.from("{}"));
  request.push(null);
  const outcome: RouteOutcome = "handled";
  return Object.create({
    request,
    response: Object.create({}),
    method: "POST",
    url: new URL(`http://127.0.0.1${path}`),
    capabilities: new Set(capabilities),
    member: { id: "m", username: "owner", email: null, name: null, role: "owner", createdAt: "", disabled: false },
    json: () => outcome,
    empty: () => outcome,
  });
}

const github = standIn("github");
const withoutMessaging: TeamApiConnectors = Object.create({ github, messaging: undefined });

type Route = (c: TeamApiRequestContext, k: TeamApiConnectors | undefined) => Promise<unknown>;
const MESSAGING_ROUTES: Array<readonly [string, string, Route]> = [
  ...Object.values(DISCORD_ACCESS_ROUTES).map((path) => [path, DISCORD_ACCESS_CAPABILITY, routeDiscordAccess] as const),
  ...Object.values(WHATSAPP_CONNECTOR_ROUTES).map(
    (path) => [path, WHATSAPP_CONNECTOR_CAPABILITY, routeWhatsAppConnector] as const,
  ),
  ...Object.values(WHATSAPP_WORKING_MESSAGE_ROUTES).map(
    (path) => [path, WHATSAPP_WORKING_MESSAGE_CAPABILITY, routeWhatsAppWorkingMessage] as const,
  ),
  ...Object.values(WHATSAPP_STATUS_REACTIONS_ROUTES).map(
    (path) => [path, WHATSAPP_STATUS_REACTIONS_CAPABILITY, routeWhatsAppStatusReactions] as const,
  ),
  ...Object.entries(CONNECTORS_ROUTES)
    .filter(([name]) => name.startsWith("messaging"))
    .map(([, path]) => [path, CONNECTORS_CAPABILITY, routeConnectors] as const),
];

describe("the Team API connector routes while the chat bridges are hidden (no messaging connector is passed)", () => {
  it("has the bridge routes of the four route files and the messaging half of the connectors file", () => {
    expect(MESSAGING_ROUTES.length).toBeGreaterThan(10);
  });

  it("refuses every bridge route as unsupported, even when the capability is advertised, and touches no service", async () => {
    for (const [path, capability, route] of MESSAGING_ROUTES) {
      await expect(route(context(path, [capability]), withoutMessaging), path).rejects.toThrow(/Update E6 Code/iu);
    }
    expect(used).toEqual([]);
  });

  it("refuses every GitHub route when no GitHub connector is passed either (the GitHub connector is hidden)", async () => {
    const nothing: TeamApiConnectors = Object.create({ github: undefined, messaging: undefined });
    const routes = Object.entries(CONNECTORS_ROUTES).filter(([name]) => name.startsWith("github"));
    expect(routes.length).toBe(5);
    for (const [, path] of routes) {
      await expect(routeConnectors(context(path, [CONNECTORS_CAPABILITY]), nothing), path).rejects.toThrow(
        /Update E6 Code/iu,
      );
    }
    expect(used).toEqual([]);
  });

  it("serves the GitHub half again when a GitHub connector is passed (the entry is flipped)", async () => {
    await expect(
      routeConnectors(context(CONNECTORS_ROUTES.githubStatus, [CONNECTORS_CAPABILITY]), withoutMessaging),
    ).rejects.toThrow("The service was used.");
    expect(used).toEqual(["github.status"]);
  });
});
