import { Blocks, Puzzle } from "@openbot/ui";
import { createMemo, createSignal, Show } from "solid-js";
import { IconPlaceholder } from "./IconPlaceholder";
import { localIconUrl } from "./local-icon";

export function PluginIcon(props: {
  iconUrl: string | null;
  /** The app's name, for the placeholder drawn when the icon is not on this computer. */
  name?: string;
  fallback?: "plugin" | "skill";
  class?: string;
}) {
  const [failedUrl, setFailedUrl] = createSignal<string | null>(null);
  const iconUrl = createMemo(() => {
    const url = localIconUrl(props.iconUrl);
    return url && failedUrl() !== url ? url : null;
  });
  return (
    <span class={props.class ? `skills-marketplace-icon ${props.class}` : "skills-marketplace-icon"}>
      <Show
        when={iconUrl()}
        fallback={
          <Show when={props.name} fallback={props.fallback === "skill" ? <Blocks /> : <Puzzle />}>
            {(name) => <IconPlaceholder name={name()} />}
          </Show>
        }
        keyed
      >
        {(url) => <img src={url} alt="" onError={() => setFailedUrl(url)} />}
      </Show>
    </span>
  );
}
