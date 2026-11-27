import { AppLogo } from "@openbot/brand/AppLogo";
import { cx } from "./utils";

export interface PlushLoaderProps {
  size?: number;
  layout?: "row" | "stack";
  label?: string;
  class?: string;
}

/** The app's loader: the Loop looking around. With reduced motion it is still. */
export function PlushLoader(props: PlushLoaderProps) {
  return (
    <span
      class={cx("ui-plush-loader", props.class)}
      data-layout={props.layout ?? "row"}
      style={{ "--ui-plush-size": `${props.size ?? 32}px` }}
      role="status"
      aria-label={props.label}
      aria-hidden={props.label ? undefined : "true"}
    >
      <AppLogo variant="production" animation="look-around" />
    </span>
  );
}
