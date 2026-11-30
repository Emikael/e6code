import {
  CONNECTOR_MESSAGING_PLATFORMS,
  type GitHubConnectorStatus,
  type MessagingConnectPage,
} from "@openbot/contracts/ipc";
import { CONNECTORS_CAPABILITY, CONNECTORS_ROUTES } from "@openbot/contracts/team-protocol/connectors-v1";
import { sourceText } from "@openbot/i18n/source";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { TeamApiConnectors } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAdmin, stringField } from "./request-helpers";

const MESSAGING_ROUTE_PREFIX = "/v1/admin/connectors/messaging/";

const ROUTES: ReadonlySet<string> = new Set(Object.values(CONNECTORS_ROUTES));

const page = (opened: MessagingConnectPage | null) => ({ url: opened?.url ?? null, nonce: opened?.nonce ?? null });

export async function routeConnectors(
  context: TeamApiRequestContext,
  connectors: TeamApiConnectors | undefined,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  if (method !== "POST" || !ROUTES.has(url.pathname)) return "unmatched";
  if (!connectors || !capabilities.has(CONNECTORS_CAPABILITY))
    throw new HttpError(400, sourceText("error.team.connectorsUnsupported"));
  requireAdmin(member);
  const { github, messaging } = connectors;
  // HIDE-1: a hidden half has no connector passed, and its routes refuse: the chat apps, or GitHub.
  const half = url.pathname.startsWith(MESSAGING_ROUTE_PREFIX) ? messaging : github;
  if (!half) throw new HttpError(400, sourceText("error.team.connectorsUnsupported"));
  const body = await readJson(request);
  const bridge = () => {
    if (!messaging) throw new HttpError(400, sourceText("error.team.connectorsUnsupported"));
    return messaging;
  };
  const connector = () => {
    if (!github) throw new HttpError(400, sourceText("error.team.connectorsUnsupported"));
    return github;
  };
  const status = (current: GitHubConnectorStatus) => ({ ...current, ...connector().pages() });
  const platform = CONNECTOR_MESSAGING_PLATFORMS.find((id) => id === body.platform) ?? "telegram";
  const workspaceId = () => stringField(body, "workspaceId", false, 128);
  switch (url.pathname) {
    case CONNECTORS_ROUTES.githubStatus:
      return json(200, status(connector().status()));
    case CONNECTORS_ROUTES.githubConnect:
      return json(200, status(await runCauseEffect(connector().connect(false))));
    case CONNECTORS_ROUTES.githubCancel:
      return json(200, status(connector().cancel()));
    case CONNECTORS_ROUTES.githubDisconnect:
      return json(200, status(await runCauseEffect(connector().disconnect(false))));
    case CONNECTORS_ROUTES.githubRepositories:
      return json(200, await runCauseEffect(connector().repositories()));
    case CONNECTORS_ROUTES.messagingOverview:
      return json(
        200,
        platform === "slack"
          ? bridge().slackOverview()
          : platform === "discord"
            ? bridge().discordOverview()
            : bridge().telegramOverview(),
      );
    case CONNECTORS_ROUTES.messagingConnect: {
      const opened =
        platform === "slack"
          ? bridge().connectSlackWorkspace(false)
          : platform === "discord"
            ? bridge().connectDiscordGuild(false)
            : bridge().connectTelegramChat(body.place === "direct" ? "direct" : "group", false);
      return json(200, page(await runCauseEffect(opened)));
    }
    case CONNECTORS_ROUTES.messagingComplete: {
      const nonce = stringField(body, "nonce", false, 128);
      const grant = stringField(body, "grant", false, 16_384);
      const accepted = await runCauseEffect(
        platform === "slack"
          ? bridge().completeSlackWorkspace(nonce, grant)
          : bridge().completeDiscordGuild(nonce, grant),
      );
      return json(200, { accepted });
    }
    case CONNECTORS_ROUTES.messagingDisconnect:
      await runCauseEffect(
        platform === "slack"
          ? bridge().disconnectSlackWorkspace(workspaceId())
          : platform === "discord"
            ? bridge().disconnectDiscordGuild(workspaceId())
            : bridge().disconnectTelegramChat(workspaceId()),
      );
      return json(200, {});
    case CONNECTORS_ROUTES.messagingReconnect:
      return json(200, page(await runCauseEffect(bridge().reconnect(platform, workspaceId(), false))));
    case CONNECTORS_ROUTES.messagingEnabled:
      await runCauseEffect(bridge().setEnabled(platform, workspaceId(), body.enabled === true));
      return json(200, {});
    default: {
      const added =
        platform === "telegram" || body.workspaceId === null
          ? bridge().addTelegramOrchestrator({})
          : bridge().addOrchestrator(platform, { workspaceId: workspaceId() });
      return json(200, await runCauseEffect(added));
    }
  }
}
