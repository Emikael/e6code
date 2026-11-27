import { serverMonogram, serverTileLook } from "@openbot/brand/server-tile";
import type { ServerAppearance } from "@openbot/contracts/team-protocol/host-appearance-v1";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { Server } from "./icons";
import { useText } from "./text";
import { cx } from "./utils";

export interface ServerTileProps {
  /** The server's name, for its monogram. Without one the tile shows the server icon. */
  name?: string | undefined;
  appearance?: ServerAppearance | null | undefined;
  class?: string | undefined;
}

/** A server's picture when it has no logo. It is decoration: the server's name is always next to it. */
export function ServerTile(props: ServerTileProps): JSX.Element {
  const { locale } = useText();
  const colored = () => {
    const look = serverTileLook(props.appearance);
    return look.kind === "colored" ? look : null;
  };
  const monogram = () => serverMonogram(props.name, locale());
  return (
    <span
      class={cx("ui-server-tile", props.class)}
      data-colored={colored() ? "" : undefined}
      data-ink={colored()?.ink}
      style={{ "--server-tile-color": colored()?.fill }}
      aria-hidden="true"
    >
      <Show when={monogram()} fallback={<Server />}>
        {(letter) => letter()}
      </Show>
    </span>
  );
}
