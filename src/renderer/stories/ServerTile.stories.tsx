import { AVATAR_COLOR_CHOICES } from "@openbot/brand/bloub-avatar";
import { isServerAppearanceColor, type ServerAppearance } from "@openbot/contracts/team-protocol/host-appearance-v1";
import { Heading, ServerTile, Text } from "@openbot/ui";
import { For } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";

const meta = {
  title: "Identity/ServerTile",
  component: ServerTile,
  args: { name: "Local" },
  parameters: { layout: "centered", a11y: { test: "error" } },
} satisfies Meta<typeof ServerTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Single: Story = {};

/** The automatic tile, three saved colours (a dark, a light and a mid one) and a name with no letter or digit. */
const SAVED = AVATAR_COLOR_CHOICES.flatMap((choice) => {
  const color = choice.swatch.toLowerCase();
  return isServerAppearanceColor(color) ? [color] : [];
}).filter((_, index) => index === 1 || index === 6 || index === 8);

const ROWS: readonly { label: string; name: string; appearance: ServerAppearance | null }[] = [
  { label: "Automatic", name: "Local", appearance: null },
  ...SAVED.map((color) => ({ label: color, name: "Studio", appearance: { shape: "squircle" as const, color } })),
  { label: "No letter or digit", name: "🚀", appearance: null },
];

/** The sizes the app uses: Copy agents, first run and settings lists, and the rail and Server settings. */
const SIZES = [
  "[--server-tile-size:24px] [--server-tile-radius:var(--openbot-radius-sm)] [--server-tile-font:var(--openbot-text-sm)]",
  "[--server-tile-size:32px] [--server-tile-radius:var(--openbot-radius-md)] [--server-tile-font:var(--openbot-text-md)]",
  "[--server-tile-size:40px]",
];

export const Gallery: Story = {
  parameters: { layout: "fullscreen" },
  render: () => (
    <main
      class="min-h-screen p-8"
      style={{ background: "var(--openbot-bg-sidebar)", color: "var(--openbot-text-primary)" }}
    >
      <div class="grid gap-4">
        <Heading as="h1" size="lg">
          Server tiles
        </Heading>
        {/* A list sets the size on a wrapper, not on the tile. */}
        <div class="flex items-center gap-3">
          <Text variant="label-sm" class="w-40">
            Sized by a wrapper
          </Text>
          <For each={SIZES}>
            {(size) => (
              <span class={size}>
                <ServerTile name="Local" />
              </span>
            )}
          </For>
        </div>
        <For each={ROWS}>
          {(row) => (
            <div class="flex items-center gap-3">
              <Text variant="label-sm" class="w-40">
                {row.label}
              </Text>
              <For each={SIZES}>
                {(size) => <ServerTile name={row.name} appearance={row.appearance} class={size} />}
              </For>
            </div>
          )}
        </For>
      </div>
    </main>
  ),
};
