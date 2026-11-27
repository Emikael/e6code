import { serverAppearanceChoice } from "@openbot/brand/server-tile";
import { AVATAR_COLOR_CHOICES } from "@openbot/brand/visor-avatar";
import { isServerAppearanceColor, type ServerAppearance } from "@openbot/contracts/team-protocol/host-appearance-v1";
import { Button } from "@openbot/ui";
import { For } from "solid-js";
import { useText } from "../../text";
import { avatarColorChoiceLabel } from "../agents/avatar-hue-label";

const COLOR_CHOICES = AVATAR_COLOR_CHOICES.flatMap((choice) => {
  const hex = choice.swatch.toLowerCase();
  return isServerAppearanceColor(hex) ? [{ choice, hex }] : [];
});

export interface ServerAppearancePickerProps {
  appearance: ServerAppearance | null;
  disabled?: boolean;
  onChange: (appearance: ServerAppearance | null) => void;
}

/** A server's tile has one shape, so the picker chooses its colour only and leaves the saved shape as it is. */
export function ServerAppearancePicker(props: ServerAppearancePickerProps) {
  const { t } = useText();
  const color = (): ServerAppearance["color"] => props.appearance?.color ?? null;
  const choose = (next: ServerAppearance["color"]) => props.onChange(serverAppearanceChoice(next, props.appearance));
  return (
    <>
      <div class="avatar-editor-heading">
        <span>{t("agentSettings.avatar.color")}</span>
      </div>
      <fieldset class="avatar-color-grid" aria-label={t("server.settings.appearanceColors")}>
        <Button
          variant="ghost"
          type="button"
          class={["avatar-color-choice", { "avatar-choice-selected": color() === null }]}
          aria-label={t("server.settings.appearanceAutoColor")}
          aria-pressed={color() === null ? "true" : "false"}
          data-cuelume-tap="select"
          disabled={props.disabled}
          onClick={() => choose(null)}
        >
          <span class="avatar-color-swatch avatar-color-swatch-auto">{t("agentSettings.avatar.autoInitial")}</span>
        </Button>
        <For each={COLOR_CHOICES}>
          {(option) => (
            <Button
              variant="ghost"
              type="button"
              class={["avatar-color-choice", { "avatar-choice-selected": color() === option.hex }]}
              aria-label={t("server.settings.appearanceColorOption", {
                color: t(avatarColorChoiceLabel(option.choice)),
              })}
              aria-pressed={color() === option.hex ? "true" : "false"}
              data-cuelume-tap="select"
              disabled={props.disabled}
              onClick={() => choose(option.hex)}
            >
              <span class="avatar-color-swatch" style={{ background: option.choice.swatch }} />
            </Button>
          )}
        </For>
      </fieldset>
    </>
  );
}
