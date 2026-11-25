import { Puzzle } from "@openbot/ui";
import { createSignal, Show } from "solid-js";
import { localIconUrl } from "../marketplace/local-icon";

export function SkillGlyph(props: { iconUrl: string | null }) {
  const [failedUrl, setFailedUrl] = createSignal<string | null>(null);
  const iconUrl = () => {
    const url = localIconUrl(props.iconUrl);
    return url && failedUrl() !== url ? url : null;
  };

  return (
    <span class="agent-skill-icon" aria-hidden="true">
      <Show when={iconUrl()} fallback={<Puzzle />} keyed>
        {(url) => <img src={url} alt="" onError={() => setFailedUrl(url)} />}
      </Show>
    </span>
  );
}
