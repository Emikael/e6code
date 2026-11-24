import type { AppVariant } from "@openbot/contracts/ipc";
import { LocalProfileStep } from "@openbot/ui/features/account/LocalProfileStep";
import type { JSX } from "@solidjs/web";
import { Loading, Match, Switch } from "solid-js";
import { localOnboardingStep } from "../../central-services";
import { LanguageStep } from "../../lazy-views";

export function LocalOnboardingGate(props: {
  off: boolean;
  setupCompleted: boolean;
  name: string | null;
  languageDone: boolean;
  variant: AppVariant;
  onLanguageDone: () => void;
  onSaveName: (name: string) => Promise<void>;
  children: JSX.Element;
}) {
  const step = () =>
    localOnboardingStep({
      off: props.off,
      setupCompleted: props.setupCompleted,
      languageDone: props.languageDone,
      name: props.name,
    });
  return (
    <Switch fallback={props.children}>
      <Match when={step() === "language"}>
        <Loading>
          <LanguageStep variant={props.variant} reopened={false} onDone={props.onLanguageDone} />
        </Loading>
      </Match>
      <Match when={step() === "name"}>
        <LocalProfileStep variant={props.variant} onSave={props.onSaveName} />
      </Match>
    </Switch>
  );
}
