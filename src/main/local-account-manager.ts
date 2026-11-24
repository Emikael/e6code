import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { type AvatarColor, type CentralAuthState, type CentralAuthUser, isAvatarColor } from "@openbot/contracts/ipc";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { validateProfileName } from "@openbot/contracts/validation";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { CentralAuthOperationError } from "./central-auth-effects";
import { CentralAuthManager } from "./central-auth-manager";

export const LOCAL_ACCOUNT_ID = "local-owner";

interface LocalProfile {
  name: string | null;
  chatColor: AvatarColor | null;
}

function localUser(profile: LocalProfile): CentralAuthUser {
  return {
    id: LOCAL_ACCOUNT_ID,
    email: "",
    name: profile.name,
    avatarUrl: null,
    analyticsEnabled: false,
    chatColor: profile.chatColor,
  };
}

const MAX_PROFILE_BYTES = 16 * 1024;
const PROFILE_KEYS = new Set(["name", "chatColor"]);

function readLocalProfile(path: string | undefined): LocalProfile {
  const empty: LocalProfile = { name: null, chatColor: null };
  if (path === undefined) return empty;
  try {
    if (statSync(path).size > MAX_PROFILE_BYTES) return empty;
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (!isDynamicRecord(value) || Object.keys(value).some((key) => !PROFILE_KEYS.has(key))) return empty;
    const name = isString(value.name) && validateProfileName(value.name).error === null ? value.name : null;
    const chatColor = isAvatarColor(value.chatColor) ? value.chatColor : null;
    return { name, chatColor };
  } catch {
    return empty;
  }
}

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
  readonly #profilePath: string | undefined;
  readonly #replaceFile: (from: string, to: string) => void;
  #profile: LocalProfile;

  constructor(options: { profilePath?: string; replaceFile?: (from: string, to: string) => void } = {}) {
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
    this.#profilePath = options.profilePath;
    this.#replaceFile = options.replaceFile ?? renameSync;
    this.#profile = readLocalProfile(options.profilePath);
  }

  #saveProfile(next: LocalProfile): Effect.Effect<CentralAuthState, CentralAuthOperationError> {
    return Effect.try({
      try: () => {
        if (this.#profilePath !== undefined) {
          mkdirSync(dirname(this.#profilePath), { recursive: true });
          const temporary = `${this.#profilePath}.${randomUUID()}.tmp`;
          try {
            writeFileSync(temporary, `${JSON.stringify(next)}\n`, { mode: 0o600, flag: "wx" });
            this.#replaceFile(temporary, this.#profilePath);
          } catch (error) {
            rmSync(temporary, { force: true });
            throw error;
          }
        }
        this.#profile = next;
        const state = this.getState();
        this.emit("changed", state);
        return state;
      },
      catch: (cause) => new CentralAuthOperationError({ cause }),
    });
  }

  get transportCalls(): number {
    return this.#transport.calls;
  }

  override getState(): CentralAuthState {
    return { status: "signed_in", user: localUser(this.#profile) };
  }

  override getSignedInUser(): CentralAuthUser {
    return localUser(this.#profile);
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
  override readonly updateName = (name: string) =>
    Effect.suspend(() => {
      const checked = validateProfileName(name);
      if (checked.error !== null) {
        return Effect.fail(
          new CentralAuthOperationError({ cause: new Error(`The name is not valid (${checked.error}).`) }),
        );
      }
      return this.#saveProfile({ ...this.#profile, name: checked.name });
    });
  override readonly updateChatColor = (chatColor: AvatarColor | null) =>
    Effect.suspend(() => this.#saveProfile({ ...this.#profile, chatColor }));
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
