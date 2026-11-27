import type { ServerAppearance } from "@openbot/contracts/team-protocol/host-appearance-v1";
import { createEffect, createSignal, Show } from "solid-js";
import { ServerTile } from "../../server-tile";

export function ServerLogo(props: {
  name?: string | undefined;
  url: string | null;
  appearance?: ServerAppearance | null | undefined;
}) {
  const [failed, setFailed] = createSignal(false);
  createEffect(
    () => props.url,
    () => {
      setFailed(false);
    },
  );
  return (
    <Show
      when={!failed() ? props.url : null}
      fallback={<ServerTile class="server-settings-tile" name={props.name} appearance={props.appearance} />}
    >
      {(url) => (
        <span class="server-settings-logo" aria-hidden="true">
          <img src={url()} alt="" draggable={false} onError={() => setFailed(true)} />
        </span>
      )}
    </Show>
  );
}
