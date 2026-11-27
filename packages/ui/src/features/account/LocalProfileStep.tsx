import { AppLogo } from "@openbot/brand";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AppVariant } from "@openbot/contracts/ipc";
import { Button, Input } from "@openbot/ui";
import { createSignal, Show } from "solid-js";
import { useText } from "../../text";
import { localProfileName } from "./local-profile-name";

const PRODUCT_NAME = "E6 Code 2";

export function LocalProfileStep(props: { variant: AppVariant; onSave: (name: string) => Promise<void> }) {
  const { t, errorMessage } = useText();
  const [value, setValue] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [failure, setFailure] = createSignal<string | null>(null);
  const checked = () => localProfileName(value(), t);
  const shownError = () => (value().trim() === "" ? null : checked().error);

  async function submit() {
    const current = checked();
    if (current.error !== null || busy()) return;
    setBusy(true);
    setFailure(null);
    try {
      await props.onSave(current.name);
    } catch (cause) {
      setFailure(errorMessage(cause, t("settings.profile.name.saveFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main class="account-login-screen">
      <div class="account-login-shell">
        <header class="account-login-brand-lockup">
          <AppLogo
            variant={props.variant}
            animation="blink"
            interactive
            label={t("common.animateLogo")}
            class="account-login-logo"
          />
          <span class="account-login-wordmark">{PRODUCT_NAME}</span>
        </header>
        <section
          class="account-login"
          aria-labelledby="local-profile-title"
          aria-describedby="local-profile-description"
        >
          <h1 id="local-profile-title" class="account-login-title">
            {t("onboarding.profile.title")}
          </h1>
          <p id="local-profile-description" class="account-login-description">
            {t("onboarding.profile.description")}
          </p>
          <form
            class="account-login-form"
            novalidate
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label class="sr-only" for="local-profile-name">
              {t("settings.profile.name.title")}
            </label>
            <div class={`account-login-email-field t-input-wrap${shownError() ? " is-error" : ""}`}>
              <Input
                class={`t-input${shownError() ? " is-error" : ""}`}
                id="local-profile-name"
                autocomplete="name"
                maxlength={INPUT_LIMITS.accountName}
                placeholder={t("settings.profile.name.title")}
                value={value()}
                aria-invalid={shownError() ? "true" : undefined}
                autofocus
                onValueChange={setValue}
              />
              <p
                class="account-login-field-error t-error-msg"
                role="alert"
                aria-hidden={shownError() ? undefined : "true"}
              >
                {shownError()}
              </p>
            </div>
            <Show when={failure()}>
              {(message) => (
                <p class="account-login-error" role="alert">
                  {message()}
                </p>
              )}
            </Show>
            <Button
              variant="default"
              type="submit"
              class="account-login-primary"
              disabled={busy() || checked().error !== null}
            >
              {t("onboarding.profile.continue")}
            </Button>
          </form>
        </section>
      </div>
    </main>
  );
}
