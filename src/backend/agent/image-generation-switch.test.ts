import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HiddenFeatures } from "@openbot/contracts/hidden-features";
import { DEFAULT_AGENT_DEFAULTS } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { AgentClient } from "../agent-client";
import { developerInstructions } from "./developer-instructions";
import { toollessConfig } from "./profile-generation";
import { CODEX_FEATURES_CONFIG, codexFeaturesConfig } from "./thread-lifecycle";

const none: HiddenFeatures = {
  crm: false,
  "chat-bridges": false,
  "hosted-sites": false,
  "image-generation": false,
  "vault-cards": false,
  "github-connector": false,
};
const hidden: HiddenFeatures = { ...none, "image-generation": true };

describe("the Codex features of a normal agent thread", () => {
  it("switches image_generation off while image generation is hidden, and keeps the two other switches", () => {
    expect(codexFeaturesConfig(hidden)).toEqual({
      "features.goals": false,
      "features.request_permissions_tool": false,
      "features.image_generation": false,
    });
  });

  it("is exactly today's config when the entry is flipped", () => {
    expect(codexFeaturesConfig(none)).toEqual({ "features.goals": false, "features.request_permissions_tool": false });
    expect(codexFeaturesConfig(none)).toEqual(CODEX_FEATURES_CONFIG);
  });

  it("reaches both thread start and thread resume, through the one config that both build", () => {
    const source = readFileSync(join(import.meta.dirname, "thread-lifecycle.ts"), "utf8");
    expect(source).toMatch(/\.\.\.codexFeaturesConfig\(\),/u);
    const callers = [...source.matchAll(/this\.codexConfigEffect\(/gu)].length;
    expect(callers).toBe(2);
    expect(source).toMatch(/const \{ params \} = yield\* this\.#startParams\(/u);
    expect(source).toMatch(/const params = yield\* this\.threadParams\(agent, client, externalThreadId\);/u);
  });
});

function client(provider: AgentClient["provider"]): AgentClient {
  return Object.create({ provider, request: async () => ({}) });
}

describe("the Codex side thread that the workflow Image and Video steps use", () => {
  it("still has image_generation on, whatever the table says", async () => {
    const config = await Effect.runPromise(toollessConfig(client("claude"), "media"));
    expect(config).toMatchObject({ features: { image_generation: true }, web_search: "disabled" });
    const text = await Effect.runPromise(toollessConfig(client("claude"), "text"));
    expect(text).toMatchObject({ features: { image_generation: false } });
  });
});

describe("the prompt while image generation is hidden", () => {
  const agent = (provider: "codex" | "grok") => ({
    id: "chief",
    provider,
    name: "Chief",
    title: "Coordinator",
    description: "",
    notifications: true,
    model: "gpt-5.6-luna",
    reasoningEffort: "medium" as const,
    threadId: "openbot-thread-chief",
    workspacePath: "/tmp/openbot-chief",
    preview: "",
    updatedAt: null,
    avatarSeed: "chief",
    avatarHue: null,
    avatarUrl: null,
  });
  const text = (provider: "codex" | "grok", hiddenFeatures: HiddenFeatures) =>
    developerInstructions(agent(provider), "/tmp/shared", [], "/tmp/automation", DEFAULT_AGENT_DEFAULTS, {
      hiddenFeatures,
    });

  it("drops both image tool sentences for Codex, where the switch is verified and on", () => {
    const built = text("codex", hidden);
    expect(built).not.toMatch(/image_gen|image generation tool/u);
    expect(built).toContain("ALL_TOOLS omits openbot and openbot_browser");
    expect(built).toContain("view_image in exec drops a file over 6 MB");
  });

  it("keeps both sentences for Codex when the entry is flipped", () => {
    const built = text("codex", none);
    expect(built).toContain("openbot_browser and image_gen tools");
    expect(built).toContain("except an image from your image generation tool");
  });

  it("keeps the attach sentence for Grok, whose image tool is not switched off (no verified switch)", () => {
    expect(text("grok", hidden)).toContain("except an image from your image generation tool");
  });
});
