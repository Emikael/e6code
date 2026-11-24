import type { AvatarColor, CentralAuthUser } from "@openbot/contracts/ipc";
import { Button, Field, Input, SettingsSection, UserAvatar } from "@openbot/ui";
import { createSignal, Show } from "solid-js";
import { useText } from "../../text";
import { localProfileName } from "../account/local-profile-name";
import { OwnChatColorTrigger } from "./ChatColorSetting";

export function SettingsLocalProfileTab(props: {
  account: CentralAuthUser;
  chatColor: AvatarColor | null;
  onSaveName: (name: string) => Promise<void>;
  onSetChatColor: (color: AvatarColor | null) => void;
}) {
  const { t, errorMessage } = useText();
  const [draft, setDraft] = createSignal(props.account.name ?? "");
  const [busy, setBusy] = createSignal(false);
  const [failure, setFailure] = createSignal<string | null>(null);
  const checked = () => localProfileName(draft(), t);
  const changed = () => checked().name !== (props.account.name ?? "");
  const shownError = () => failure() ?? (draft().trim() === "" ? null : checked().error);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const current = checked();
    if (current.error !== null || !changed() || busy()) return;
    setBusy(true);
    setFailure(null);
    try {
      await props.onSaveName(current.name);
    } catch (cause) {
      setFailure(errorMessage(cause, t("settings.profile.name.saveFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section class="profile-hero" aria-label={t("settings.profile.header.label")}>
        <UserAvatar user={props.account} class="profile-hero-avatar" decorative />
        <div class="profile-hero-text">
          <h3>{props.account.name ?? t("settings.profile.name.title")}</h3>
        </div>
      </section>
      <SettingsSection
        data-settings-row="settings.profile.name.title"
        title={t("settings.profile.name.title")}
        description={t("settings.localProfile.nameDescription")}
      >
        <form class="settings-modal-card" onSubmit={(event) => void save(event)} novalidate>
          <Field label={t("settings.profile.name.title")} error={shownError() ?? undefined}>
            <Input value={draft()} autocomplete="name" onValueChange={setDraft} />
          </Field>
          <Show when={changed() || busy()}>
            <Button type="submit" size="sm" disabled={busy() || checked().error !== null || !changed()}>
              {busy() ? t("common.saving") : t("common.save")}
            </Button>
          </Show>
        </form>
      </SettingsSection>
      <SettingsSection
        data-settings-row="settings.chatColor.title"
        title={t("settings.chatColor.title")}
        description={t("settings.localProfile.colorDescription")}
      >
        <OwnChatColorTrigger value={props.chatColor} onChange={props.onSetChatColor} />
      </SettingsSection>
    </>
  );
}
