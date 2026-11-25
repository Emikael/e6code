import { iconPlaceholder } from "./local-icon";

/** The mark of an app that has no icon on this computer: its initials on one of five token colours. */
export function IconPlaceholder(props: { name: string }) {
  const mark = () => iconPlaceholder(props.name);
  return (
    <span class="marketplace-icon-placeholder" data-tone={mark().tone} aria-hidden="true">
      {mark().initials}
    </span>
  );
}
