import type { CentralAuthState, CentralAuthUser } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { CentralAuthOperationError } from "./central-auth-effects";
import { CentralAuthManager } from "./central-auth-manager";

export const LOCAL_ACCOUNT_ID = "local-owner";

const LOCAL_USER: CentralAuthUser = {
  id: LOCAL_ACCOUNT_ID,
  email: "",
  name: null,
  avatarUrl: null,
  analyticsEnabled: false,
  chatColor: null,
};

const UNROUTABLE_API_URL = "https://central-services.invalid";

class LocalOnlyError extends Error {
  constructor() {
    super(sourceText("error.auth.localOnly"));
    this.name = "LocalOnlyError";
  }
}

function refuse(): never {
  throw new LocalOnlyError();
}

function fail(): Effect.Effect<never, CentralAuthOperationError> {
  return Effect.fail(new CentralAuthOperationError({ cause: new LocalOnlyError() }));
}

export class LocalAccountManager extends CentralAuthManager {
  readonly #transport: { calls: number };

  constructor() {
    const transport = { calls: 0 };
    super({
      apiUrl: UNROUTABLE_API_URL,
      storagePath: "",
      encrypt: refuse,
      decrypt: refuse,
      canPersist: () => false,
      fetch: () => {
        transport.calls += 1;
        return Promise.reject(new LocalOnlyError());
      },
      localOnlyMessage: sourceText("error.auth.localOnly"),
    });
    this.#transport = transport;
  }

  get transportCalls(): number {
    return this.#transport.calls;
  }

  override getState(): CentralAuthState {
    return { status: "signed_in", user: { ...LOCAL_USER } };
  }

  override getSignedInUser(): CentralAuthUser {
    return { ...LOCAL_USER };
  }

  override resolveApiUrl(_path: string): never {
    return refuse();
  }

  override hostSiteCredential(_hostId: string): null {
    return null;
  }

  override useHostCredential(_hostId: string, _machineToken: string | null): void {}

  override stopProfileRefresh(): void {}

  override readonly initialize = () => Effect.succeed(this.getState());

  override retry() {
    return this.initialize();
  }

  override readonly refreshProfile = () => Effect.succeed(this.getState());

  override readonly requestEmailCode = (_email: string) => fail();
  override readonly verifyEmailCode = (_challengeId: string, _code: string, _referralCode?: string) => fail();
  override openCompanySignIn() {
    return Effect.die(new LocalOnlyError());
  }
  override cancelCompanySignIn() {
    return Effect.succeed(this.getState());
  }
  override readonly logout = () => fail();
  override readonly updateName = (_name: string) => fail();
  override readonly createMobileConnect = (_host: unknown) => fail();
  override readonly cancelMobileConnect = (_host: unknown) => fail();
  override readonly createMobileConnectLink = (_host: unknown) => fail();
  override readonly revokeMobileConnectLink = (_host: unknown) => fail();
  override readonly listMobileConnectedDevices = (_host: unknown) => fail();
  override readonly verifyRemoteSessionTicket = (_ticket: string) => fail();
  override readonly previewRemoteInvite = (_token: string) => fail();
  override readonly redeemTeamAuthTicket = (_ticket: string, _serverId: string) => fail();
  override readonly redeemHostedServerClaim = (_claim: string) => fail();
  override readonly redeemServerClaim = (_claim: string) =>
    Effect.succeed({ code: "central_services_unavailable", message: sourceText("error.auth.localOnly") });
  override readonly updateAnalytics = (_enabled: boolean, _ageMs: number) => fail();
}
