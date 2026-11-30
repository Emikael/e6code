import { AGENT_PROVIDERS } from "@openbot/contracts/agent-providers";
import type { AgentSummary } from "@openbot/contracts/ipc";
import { DEFAULT_AGENT_DEFAULTS, RESPONSE_STYLES } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { CENTRAL_ONLY_TOOL_NAMES } from "../central-tools";
import { developerInstructions } from "./developer-instructions";
import { toolGuidance } from "./tool-guidance";

function agent(provider: AgentSummary["provider"]): AgentSummary {
  return {
    id: "chief",
    provider,
    name: "Chief",
    title: "Coordinator",
    description: "",
    notifications: true,
    model: "gpt-5.6-luna",
    reasoningEffort: "medium",
    threadId: "openbot-thread-chief",
    workspacePath: "/tmp/openbot-chief",
    preview: "",
    updatedAt: null,
    avatarSeed: "chief",
    avatarHue: null,
    avatarUrl: null,
  };
}

function text(provider: AgentSummary["provider"], options: Parameters<typeof developerInstructions>[5] = {}): string {
  return developerInstructions(agent(provider), "/tmp/shared", [], "/tmp/automation", DEFAULT_AGENT_DEFAULTS, options);
}

describe("the agent instructions while central services are off", () => {
  it("name none of the nine central tools, for every provider and response style", () => {
    for (const provider of AGENT_PROVIDERS) {
      for (const responseStyle of RESPONSE_STYLES) {
        const built = text(provider, { responseStyle });
        for (const name of CENTRAL_ONLY_TOOL_NAMES)
          expect(built, `${provider}/${responseStyle}: ${name}`).not.toContain(name);
      }
    }
  });

  it("do not send the agent to hosted site tools or to a webhook, and say what to use for a timed or event request", () => {
    const built = text("claude");
    expect(built).not.toMatch(/OpenBot site tools/iu);
    expect(built).not.toMatch(/webhook routine|openbot\.create_webhook/iu);
    expect(built).toContain("openbot.create_routine");
    expect(built).toMatch(/no webhook/iu);
    expect(built).toMatch(/manual or connector trigger/iu);
  });

  it("leave the settings guidance without an offer to send feedback", () => {
    const guidance = toolGuidance("openbot", "show_setting").join(" ");
    expect(guidance).not.toContain("send_feedback");
    expect(guidance).toContain("search the settings");
  });

  it("still tell the agent to find a setting first, which needs no central service", () => {
    expect(text("claude")).toContain("openbot.show_setting");
  });
});

const NONE_HIDDEN = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
} as const;

describe("the agent instructions while central services are available", () => {
  it("keep the feedback and webhook tools", () => {
    const built = text("claude", { centralServicesAvailable: true });
    expect(built).toContain("openbot.send_feedback");
    expect(built).toContain("openbot.create_webhook_routine");
  });

  it("keep the site tools line only while hosted sites are not hidden (HIDE-1 is its own rule, not T7's)", () => {
    expect(text("claude", { centralServicesAvailable: true, hiddenFeatures: NONE_HIDDEN })).toMatch(
      /OpenBot site tools/iu,
    );
    expect(text("claude", { centralServicesAvailable: true })).not.toMatch(/OpenBot site tools|ChatGPT Sites/iu);
    expect(
      text("claude", { centralServicesAvailable: true, hiddenFeatures: { ...NONE_HIDDEN, "hosted-sites": true } }),
    ).not.toMatch(/OpenBot site tools|ChatGPT Sites/iu);
  });
});

describe("the GitHub sentence of the agent instructions (HIDE-1, github-connector)", () => {
  it("names no app as the author while the connector is hidden, in this build's own table", () => {
    for (const provider of ["claude", "codex"] as const) {
      const built = text(provider);
      expect(built, provider).toContain(
        "For GitHub issues, pull requests, and comments, use GitHub MCP tools when you have them; otherwise use gh as the signed-in user.",
      );
      expect(built, provider).not.toContain("app is the author");
    }
  });

  it("names it again when the entry is flipped", () => {
    expect(text("claude", { hiddenFeatures: NONE_HIDDEN })).toContain(
      "use GitHub MCP tools when you have them, so that the OpenBot app is the author; otherwise use gh as the signed-in user.",
    );
  });
});
