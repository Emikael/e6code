// @vitest-environment node

import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { startChatBridges } from "./chat-bridges-startup";
import { GitHubRelay, receiveGitHubDelivery } from "./github-relay";
import { SignalIngress, type SignalIngressOptions } from "./signal-ingress";
import { WebhookRelay } from "./webhook-relay";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "chat-bridges": true };

/** What the shared Signal ingress asked central services for. `die` makes the ticket fail, so no socket is opened. */
function ingress() {
  const asked = { ticket: 0, slack: 0, discord: 0, telegram: 0, webhook: 0, github: 0 };
  const refuse = Effect.die(new Error("No socket is opened in this test."));
  const options: SignalIngressOptions = {
    centralServicesAvailable: true,
    hostId: () => "host-1",
    signedIn: () => true,
    issueTicket: () => {
      asked.ticket += 1;
      return refuse;
    },
    issueSlackRoute: () => {
      asked.slack += 1;
      return refuse;
    },
    issueDiscordRoute: () => {
      asked.discord += 1;
      return refuse;
    },
    issueTelegramRoute: () => {
      asked.telegram += 1;
      return refuse;
    },
    issueWebhookRoute: () => {
      asked.webhook += 1;
      return refuse;
    },
    issueGitHubRoute: () => {
      asked.github += 1;
      return refuse;
    },
  };
  return { asked, instance: new SignalIngress(options) };
}

/** What the real bridge start does with the ingress: its drivers hold it for each platform. */
const bridgeStart = (instance: SignalIngress, holds: string[]) => async () => {
  for (const platform of ["slack", "discord", "telegram"] as const) {
    holds.push(platform);
    instance.acquire(platform);
  }
  return { started: true };
};

describe("the shared Signal ingress while the chat bridges are hidden", () => {
  it("starts for the GitHub and webhook relays, and asks for no Slack, Discord or Telegram route", async () => {
    const { asked, instance } = ingress();
    const holds: string[] = [];
    expect(await startChatBridges({ hiddenFeatures: hidden, start: bridgeStart(instance, holds) })).toBeNull();
    const github = new GitHubRelay({
      account: { issueGitHubRoute: () => Effect.die(new Error("unused")) },
      githubToken: () => Effect.succeed("token"),
      ingress: () => instance,
    });
    const webhooks = new WebhookRelay({
      account: {
        registerWebhookRoute: () => Effect.void,
        revokeWebhookRoute: () => Effect.void,
        issueRemoteHostTicket: () => Effect.succeed({ signalUrl: "wss://signal.example/v1/host" }),
      },
      ingress: instance,
      hostId: () => "host-1",
      ensureHost: () => Effect.void,
    });
    github.setRepositories(["acme/app"]);
    webhooks.setEnabled(true);
    instance.reconnect();
    await vi.waitFor(() => expect(asked.ticket).toBeGreaterThan(0));
    expect(holds).toEqual([]);
    expect({ slack: asked.slack, discord: asked.discord, telegram: asked.telegram }).toEqual({
      slack: 0,
      discord: 0,
      telegram: 0,
    });
    github.stop();
    webhooks.stop();
    await Effect.runPromise(instance.dispose());
  });

  it("holds the ingress for the three chat apps again when the entry is flipped", async () => {
    const { asked, instance } = ingress();
    const holds: string[] = [];
    expect(await startChatBridges({ hiddenFeatures: none, start: bridgeStart(instance, holds) })).toEqual({
      started: true,
    });
    expect(holds).toEqual(["slack", "discord", "telegram"]);
    await vi.waitFor(() => expect(asked.ticket).toBeGreaterThan(0));
    await Effect.runPromise(instance.dispose());
  });
});

describe("the GitHub and webhook relays while the chat bridges are hidden", () => {
  it("registers a webhook route on the account and answers its public address", async () => {
    const registered: string[] = [];
    const webhooks = new WebhookRelay({
      account: {
        registerWebhookRoute: (_host, route) => Effect.sync(() => void registered.push(route)),
        revokeWebhookRoute: () => Effect.void,
        issueRemoteHostTicket: () => Effect.succeed({ signalUrl: "wss://signal.example/v1/host" }),
      },
      ingress: ingress().instance,
      hostId: () => "host-1",
      ensureHost: () => Effect.void,
    });
    const address = await Effect.runPromise(webhooks.registerRoute("route-1"));
    expect(registered).toEqual(["route-1"]);
    expect(address).toBe("https://signal.example/v1/webhooks/route-1");
  });

  it("delivers a GitHub event to the workflows: a saved one answers 202, an unknown one 404, a broken body 400", async () => {
    const received: string[] = [];
    const workflows: Parameters<typeof receiveGitHubDelivery>[0] = Object.create({
      receiveGitHub: (input: { event: string; deliveryId: string }) =>
        Effect.sync(() => {
          received.push(`${input.event}:${input.deliveryId}`);
          return input.event === "push" ? { kind: "saved" as const } : { kind: "ignored" as const };
        }),
    });
    const body = (value: string) => new TextEncoder().encode(value);
    const answer = (event: string, text: string) =>
      Effect.runPromise(receiveGitHubDelivery(workflows, { event, deliveryId: "d1", body: body(text) }));
    expect(await answer("push", "{}")).toEqual({ status: 202 });
    expect(await answer("issues", "{}")).toEqual({ status: 404 });
    expect(await answer("push", "not json")).toEqual({ status: 400 });
    expect(received).toEqual(["push:d1", "issues:d1"]);
  });
});
