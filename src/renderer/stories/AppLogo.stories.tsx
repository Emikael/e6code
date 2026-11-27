import { AppLogo, type AppLogoAnimation, type AppLogoProps, type AppLogoVariant } from "@openbot/brand";
import type { Meta, StoryObj } from "storybook-solidjs-vite";

const LABEL = "Animate the E6 Code logo";

/** The playground's controls change one flag; the logo takes a label only when it is interactive. */
function logoProps(
  args: { variant: AppLogoVariant; animation?: AppLogoAnimation; interactive?: boolean },
  className: string,
): AppLogoProps {
  const shared = { variant: args.variant, animation: args.animation ?? "none", class: className };
  return args.interactive ? { ...shared, interactive: true, label: LABEL } : shared;
}

const ANIMATIONS: Array<{ animation: AppLogoAnimation; label: string }> = [
  { animation: "blink", label: "Blink" },
  { animation: "look-around", label: "Look around" },
  { animation: "surprised", label: "Surprised" },
];

const meta = {
  title: "Brand/AppLogo",
  component: AppLogo,
  args: {
    variant: "production",
    animation: "blink",
    interactive: true,
    label: LABEL,
  },
  argTypes: {
    variant: {
      control: "select",
      options: ["production", "dev", "preview"],
    },
    animation: {
      control: "select",
      options: ["none", "blink", "look-around", "surprised"],
    },
    interactive: {
      control: "boolean",
    },
  },
  parameters: { layout: "centered" },
  render: (args) => (
    <div class="account-login-brand">
      <AppLogo {...logoProps(args, "account-login-logo")} />
    </div>
  ),
} satisfies Meta<typeof AppLogo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractivePlayground: Story = {
  render: (args) => (
    <figure class="app-logo-gallery-item">
      <div class="app-logo-gallery-preview">
        <AppLogo {...logoProps(args, "app-logo-gallery-logo")} />
      </div>
      <figcaption>Move the cursor · click to wink</figcaption>
    </figure>
  ),
};

export const AllAnimations: Story = {
  parameters: { controls: { exclude: ["animation"] } },
  render: (args) => (
    <div class="app-logo-gallery">
      {ANIMATIONS.map(({ animation, label }) => (
        <figure class="app-logo-gallery-item">
          <div class="app-logo-gallery-preview">
            <AppLogo {...logoProps({ ...args, animation }, "app-logo-gallery-logo")} />
          </div>
          <figcaption>{label}</figcaption>
        </figure>
      ))}
    </div>
  ),
};

export const Blink: Story = {};

export const LookAround: Story = {
  args: { animation: "look-around" },
};

export const Surprised: Story = {
  args: { animation: "surprised" },
};
