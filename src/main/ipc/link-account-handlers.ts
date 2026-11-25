import { HIDDEN_FEATURES, type HiddenFeatures, isHidden } from "@openbot/contracts/hidden-features";
import { sourceText } from "@openbot/i18n/source";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { LinkAccountService } from "../link-account-service";
import { handler, type IpcGroupHandlers } from "./define-ipc-group";

export interface LinkAccountIpcDependencies {
  /** Null while the Vault cards are hidden: the Link account is not started, so there is nothing to reach. */
  linkAccount: Pick<LinkAccountService, "status" | "connect" | "cancel" | "disconnect"> | null;
  /** The HIDE-1 table of this build. A hidden Link account answers every channel with a refusal. */
  hiddenFeatures?: HiddenFeatures;
}

export function linkAccountIpcHandlers({
  linkAccount,
  hiddenFeatures = HIDDEN_FEATURES,
}: LinkAccountIpcDependencies): Pick<IpcGroupHandlers, "linkAccount"> {
  if (linkAccount === null || isHidden("vault-cards", hiddenFeatures)) {
    const refused = handler(() => {
      throw new Error(sourceText("error.app.featureHidden"));
    });
    return { linkAccount: { status: refused, connect: refused, cancel: refused, disconnect: refused } };
  }
  return {
    linkAccount: {
      status: handler(() => linkAccount.status()),
      connect: handler(() => runCauseEffect(linkAccount.connect())),
      cancel: handler(() => linkAccount.cancel()),
      disconnect: handler(() => runCauseEffect(linkAccount.disconnect())),
    },
  };
}
