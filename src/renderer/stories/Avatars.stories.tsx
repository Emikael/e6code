import { Button } from "@openbot/ui";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { TeamPersonAvatar } from "@openbot/ui/features/team/TeamPersonAvatar";
import {
  AVATAR_COLOR_CHOICES,
  type AvatarMood,
  VISOR_ACCESSORIES,
  VISOR_EXPRESSIONS,
  VISOR_SHAPES,
  visorSeedForFace,
} from "@openbot/ui/visor-avatar";
import { createStore, For, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { STORY_AGENTS, STORY_PRESENCE } from "./fixtures";

const agentMeta = {
  title: "Identity/AgentAvatar",
  component: AgentAvatar,
  parameters: { layout: "centered" },
} satisfies Meta<typeof AgentAvatar>;

export default agentMeta;
type AgentStory = StoryObj<typeof agentMeta>;

export const Generated: AgentStory = {
  args: { agent: STORY_AGENTS[0], motion: "hover" },
};

export const Thinking: AgentStory = {
  args: { agent: STORY_AGENTS[1], motion: "always", class: "size-12" },
};

export const IndependentMotion: AgentStory = {
  render: () => {
    const [state, setState] = createStore({
      seeds: ["agent-alpha", "agent-beta", "agent-gamma", "agent-delta"],
      updates: 0,
      visible: true,
    });
    return (
      <div class="grid gap-6 p-8">
        <div class="flex gap-3">
          <Button
            onClick={() =>
              setState((draft) => {
                draft.seeds.reverse();
              })
            }
          >
            Reverse agents
          </Button>
          <Button
            onClick={() =>
              setState((draft) => {
                draft.updates += 1;
              })
            }
          >
            Update conversation
          </Button>
          <Button
            onClick={() =>
              setState((draft) => {
                draft.visible = !draft.visible;
              })
            }
          >
            {state.visible ? "Hide avatars" : "Show avatars"}
          </Button>
        </div>
        <p>Conversation updates: {state.updates}</p>
        <Show when={state.visible}>
          <For each={["idle", "always", "hover"] as const}>
            {(motion) => (
              <section class="grid gap-3" aria-label={`${motion} avatars`}>
                <strong>{motion}</strong>
                <div class="flex gap-5">
                  <For each={state.seeds}>
                    {(seed) => (
                      <Button variant="ghost" aria-label={`${motion} ${seed}`}>
                        <AgentAvatar seed={seed} motion={motion} class="size-12" hue={215} />
                        {seed}
                      </Button>
                    )}
                  </For>
                </div>
              </section>
            )}
          </For>
        </Show>
      </div>
    );
  },
};

export const CustomImageFallback: AgentStory = {
  args: { agent: { ...STORY_AGENTS[2], avatarUrl: "mock-avatar://missing" } },
};

const AVATAR_SIZES = [16, 18, 24, 32, 36, 42, 62] as const;
const AVATAR_MOODS = [
  "idle",
  "working",
  "waiting",
  "failed",
  "responded",
  "connecting",
  "asleep",
] as const satisfies readonly AvatarMood[];

export const SizesAndMoods: AgentStory = {
  render: () => (
    <div
      class="grid gap-6 p-8"
      style={{ background: "var(--openbot-bg-canvas)", color: "var(--openbot-text-primary)" }}
    >
      {AVATAR_MOODS.map((mood) => (
        <section class="grid gap-3" aria-label={`${mood} avatar sizes`}>
          <strong class="text-sm capitalize">{mood}</strong>
          <div class="flex items-end gap-5">
            {AVATAR_SIZES.map((size) => (
              <div class="grid justify-items-center gap-2">
                <AgentAvatar
                  seed="story-avatar"
                  hue={215}
                  mood={mood}
                  motion="hover"
                  style={{ width: `${size}px`, height: `${size}px` }}
                />
                <small style={{ color: "var(--openbot-text-muted)" }}>{size}</small>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  ),
};

export const Faces: AgentStory = {
  render: () => (
    <div
      class="grid gap-6 p-8"
      style={{ background: "var(--openbot-bg-canvas)", color: "var(--openbot-text-primary)" }}
    >
      {VISOR_SHAPES.map((shape) => (
        <section class="grid gap-3" aria-label={`${shape} faces`}>
          <strong class="text-sm capitalize">{shape}</strong>
          <div class="flex items-end gap-5">
            {VISOR_ACCESSORIES.map((accessory) => (
              <AgentAvatar
                seed={visorSeedForFace("story-avatar", { shape, accessory, expression: "attentif" })}
                hue={215}
                motion="hover"
                class="size-12"
              />
            ))}
            {VISOR_EXPRESSIONS.map((expression) => (
              <AgentAvatar seed="story-avatar" hue={150} shape={shape} expression={expression} class="size-12" />
            ))}
          </div>
        </section>
      ))}
    </div>
  ),
};

export const Colors: AgentStory = {
  render: () => (
    <div class="flex flex-wrap items-end gap-4 p-8" style={{ background: "var(--openbot-bg-canvas)" }}>
      {AVATAR_COLOR_CHOICES.map((choice) => (
        <>
          <AgentAvatar seed="story-avatar" hue={choice.hue} color={choice.color} motion="hover" class="size-12" />
          <AgentAvatar
            seed="story-avatar"
            hue={choice.hue}
            color={choice.color}
            motion="hover"
            style={{ width: "16px", height: "16px" }}
          />
        </>
      ))}
    </div>
  ),
};

export const Moods: AgentStory = {
  render: () => (
    <div class="flex items-center gap-8 p-8">
      {AVATAR_MOODS.map((mood) => (
        <div class="grid justify-items-center gap-3">
          <AgentAvatar seed="story-avatar" hue={215} mood={mood} motion="always" class="size-12" />
          <small style={{ color: "var(--openbot-text-muted)" }}>{mood}</small>
        </div>
      ))}
    </div>
  ),
};

export const PersonAvatars: AgentStory = {
  render: () => (
    <div class="flex items-center gap-4">
      {STORY_PRESENCE.members.slice(0, 3).map((member) => (
        <TeamPersonAvatar member={member} large />
      ))}
    </div>
  ),
};
