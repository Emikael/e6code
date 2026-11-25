import { HelpMenu } from "@openbot/ui/features/updates/HelpMenu";
import { desktopAnalytics } from "../../analytics";

export function RailHelpMenu(props: { onOpenLink: (destination: "guides") => void }) {
  return (
    <HelpMenu
      triggerClass="window-rail-button"
      onOpenGuides={() => {
        desktopAnalytics.track("help_link_opened", { destination: "guides" });
        props.onOpenLink("guides");
      }}
    />
  );
}
