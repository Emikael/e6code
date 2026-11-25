import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, readFile, rm } from "node:fs/promises";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Result, Schema, Semaphore } from "effect";
import { writeJsonFileAtomically } from "../backend/atomic-json-file";
import { causeHelpers } from "../backend/effect-boundary";
import { PasswordVaultError } from "../backend/password-vault";
import type { SecretCipher } from "./provider-credential-store";

const { io: vaultCall, sync: vaultDecode } = causeHelpers(PasswordVaultError);

const addedBy = Schema.optionalKey(Schema.String);

const agents = Schema.optionalKey(Schema.Array(Schema.String));

const loginSchema = Schema.Struct({
  id: Schema.String,
  website: Schema.String,
  username: Schema.String,
  password: Schema.String,
  notes: Schema.String,
  twoStepKey: Schema.optionalKey(Schema.String),
  addedBy,
  agents,
});

const cardSchema = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  nameOnCard: Schema.String,
  number: Schema.String,
  expMonth: Schema.Number,
  expYear: Schema.Number,
  securityCode: Schema.String,
  billingContactId: Schema.NullOr(Schema.String),
  fillSites: Schema.optionalKey(
    Schema.Array(Schema.Struct({ page: Schema.String, frames: Schema.Array(Schema.String) })),
  ),
  addedBy,
  agents,
});

const contactSchema = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  fullName: Schema.String,
  address: Schema.String,
  address2: Schema.String,
  city: Schema.String,
  region: Schema.String,
  postalCode: Schema.String,
  country: Schema.String,
  phone: Schema.String,
  email: Schema.String,
  addedBy,
  agents,
});

const apiKeySchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  key: Schema.String,
  notes: Schema.String,
  addedBy,
  agents,
});

const recordSchema = Schema.Struct({
  logins: Schema.Array(loginSchema),
  cards: Schema.Array(cardSchema),
  contacts: Schema.Array(contactSchema),
  apiKeys: Schema.Array(apiKeySchema).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
});

export type StoredLogin = typeof loginSchema.Type;
export type StoredCard = typeof cardSchema.Type;
export type StoredContact = typeof contactSchema.Type;
export type StoredApiKey = typeof apiKeySchema.Type;
export type VaultRecord = typeof recordSchema.Type;

const EMPTY_VAULT_RECORD: VaultRecord = { logins: [], cards: [], contacts: [], apiKeys: [] };

const envelopeSchema = Schema.Struct({ version: Schema.Literal(1), record: Schema.String });

const MAX_VAULT_ENVELOPE_BYTES = 4 * 1024 * 1024;

function unreadable() {
  return new PasswordVaultError({ cause: new Error(sourceText("error.vault.unreadable")) });
}

const BACKUP_ATTEMPTS = 5;

export interface VaultStoreOptions {
  /** The suffix of the copy that a reset of an unreadable file keeps. Tests give fixed names to make a clash. */
  backupName?: () => string;
}

const defaultBackupName = () => `.unreadable-${Date.now()}-${randomBytes(4).toString("hex")}`;

export class VaultStore {
  readonly #path: string;
  readonly #cipher: SecretCipher;
  readonly #backupName: () => string;
  #record: VaultRecord = EMPTY_VAULT_RECORD;
  readonly #queue = Semaphore.makeUnsafe(1);

  constructor(path: string, cipher: SecretCipher, options: VaultStoreOptions = {}) {
    this.#path = path;
    this.#cipher = cipher;
    this.#backupName = options.backupName ?? defaultBackupName;
  }

  load(): Effect.Effect<boolean> {
    return Effect.gen({ self: this }, function* () {
      this.#record = EMPTY_VAULT_RECORD;
      const result = yield* Effect.result(this.#read());
      if (Result.isFailure(result)) return false;
      this.#record = result.success ?? EMPTY_VAULT_RECORD;
      return true;
    });
  }

  read(): VaultRecord {
    return this.#record;
  }

  update(change: (current: VaultRecord) => VaultRecord): Effect.Effect<VaultRecord, PasswordVaultError> {
    return this.#serialize(
      Effect.gen({ self: this }, function* () {
        const next = yield* vaultDecode(() => change(this.#record));
        if (next === this.#record) return next;
        const encrypted = yield* vaultDecode(() => this.#cipher.encrypt(JSON.stringify(next)).toString("base64"));
        if (encrypted.length + 32 > MAX_VAULT_ENVELOPE_BYTES)
          return yield* new PasswordVaultError({ cause: new Error(sourceText("error.vault.tooLarge")) });
        yield* writeJsonFileAtomically(this.#path, { version: 1, record: encrypted }, { createDirectory: true }).pipe(
          Effect.mapError(({ cause }) => new PasswordVaultError({ cause })),
        );
        this.#record = next;
        return next;
      }),
    );
  }

  clear(): Effect.Effect<void, PasswordVaultError> {
    return this.#serialize(
      Effect.gen({ self: this }, function* () {
        yield* vaultCall(() => rm(this.#path, { force: true }));
        this.#record = EMPTY_VAULT_RECORD;
      }),
    );
  }

  /**
   * The reset of a file that cannot be read. The file may hold items that a newer build or the right key can still
   * read (hidden payment cards among them), so it is never deleted: it is copied next to itself under a new name
   * that is created exclusively (nothing is overwritten), and only then is the original removed. When no copy can
   * be made the reset fails and the file stays where it is.
   */
  clearKeepingUnreadable(): Effect.Effect<void, PasswordVaultError> {
    return this.#serialize(
      Effect.gen({ self: this }, function* () {
        yield* vaultCall(async () => {
          let failure: unknown = null;
          for (let attempt = 0; attempt < BACKUP_ATTEMPTS; attempt += 1) {
            try {
              await copyFile(this.#path, `${this.#path}${this.#backupName()}`, constants.COPYFILE_EXCL);
              await rm(this.#path, { force: true });
              return;
            } catch (error) {
              if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
              failure = error;
            }
          }
          throw failure;
        });
        this.#record = EMPTY_VAULT_RECORD;
      }),
    );
  }

  #serialize<A>(change: Effect.Effect<A, PasswordVaultError>): Effect.Effect<A, PasswordVaultError> {
    return this.#queue.withPermit(change).pipe(Effect.uninterruptible);
  }

  readonly #read = Effect.fn("VaultStore.read")(function* (
    this: VaultStore,
  ): Effect.fn.Return<VaultRecord | null, PasswordVaultError> {
    const source = yield* vaultCall(() => readFile(this.#path, "utf8")).pipe(
      Effect.catch(({ cause }) =>
        cause instanceof Error && "code" in cause && cause.code === "ENOENT"
          ? Effect.succeed(null)
          : Effect.fail(new PasswordVaultError({ cause })),
      ),
    );
    if (source === null) return null;
    if (source.length > MAX_VAULT_ENVELOPE_BYTES) return yield* unreadable();
    return yield* vaultDecode(() => {
      const envelope = Schema.decodeUnknownSync(envelopeSchema)(JSON.parse(source));
      return Schema.decodeUnknownSync(recordSchema)(
        JSON.parse(this.#cipher.decrypt(Buffer.from(envelope.record, "base64"))),
      );
    }).pipe(Effect.mapError(unreadable));
  });
}
