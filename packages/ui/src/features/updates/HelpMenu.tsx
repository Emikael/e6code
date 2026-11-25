import { BookOpen, CircleQuestionMark, DropdownMenu, MotionTooltip } from "@openbot/ui";
import { createSignal } from "solid-js";
import { useText } from "../../text";

export interface HelpMenuProps {
  triggerClass?: string;
  onOpenGuides: () => void;
}

/** Help is one entry: E6's home page. What's new, the changelog, community and feedback links are not shown. */
export function HelpMenu(props: HelpMenuProps) {
  const { t } = useText();
  const [open, setOpen] = createSignal(false);
  return (
    <DropdownMenu.Root placement="right-end" gutter={10} onOpenChange={setOpen}>
      <MotionTooltip content={t("app.help.label")} suppressed={open()}>
        <DropdownMenu.Trigger class={props.triggerClass} aria-label={t("app.help.label")}>
          <CircleQuestionMark aria-hidden="true" />
        </DropdownMenu.Trigger>
      </MotionTooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content class="agent-context-menu help-menu" aria-label={t("app.help.label")}>
          <DropdownMenu.Item onSelect={() => props.onOpenGuides()}>
            <BookOpen class="agent-context-icon size-4" aria-hidden="true" />
            <span>{t("app.help.guides")}</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
