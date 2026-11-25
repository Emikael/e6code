import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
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

/** The file operations of the backup of an unreadable file, in the order that they run. Tests wrap them. */
export interface VaultFileOps {
  /** Creates the file exclusively with mode 0600 and opens it. Fails with EEXIST when the name is taken. */
  createExclusive(path: string): Promise<VaultBackupFile>;
  syncFile(path: string): Promise<void>;
  syncDirectory(path: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/** A backup file that this process created and holds open. */
export interface VaultBackupFile {
  write(bytes: Buffer): Promise<void>;
  close(): Promise<void>;
}

export interface VaultStoreOptions {
  /** The suffix of the copy that a reset of an unreadable file keeps. Tests give fixed names to make a clash. */
  backupName?: () => string;
  fileOps?: VaultFileOps;
}

const defaultBackupName = () => `.unreadable-${Date.now()}-${randomBytes(4).toString("hex")}`;

export const realVaultFileOps: VaultFileOps = {
  async createExclusive(path) {
    const handle = await open(path, "wx", 0o600);
    try {
      await handle.chmod(0o600);
    } catch (error) {
      await handle.close().catch(() => undefined);
      throw error;
    }
    return { write: (bytes) => handle.writeFile(bytes), close: () => handle.close() };
  },
  async syncFile(path) {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  },
  async syncDirectory(path) {
    const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  },
  remove: (path) => rm(path, { force: true }),
};

export class VaultStore {
  readonly #path: string;
  readonly #cipher: SecretCipher;
  readonly #backupName: () => string;
  readonly #files: VaultFileOps;
  #record: VaultRecord = EMPTY_VAULT_RECORD;
  readonly #queue = Semaphore.makeUnsafe(1);

  constructor(path: string, cipher: SecretCipher, options: VaultStoreOptions = {}) {
    this.#path = path;
    this.#cipher = cipher;
    this.#backupName = options.backupName ?? defaultBackupName;
    this.#files = options.fileOps ?? realVaultFileOps;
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
   * read (hidden payment cards among them), so it is never deleted before it is safely kept elsewhere. In this order:
   * the source must be a regular file (a symlink or anything else is refused), the bytes are written to a new name
   * that is created exclusively with mode 0600, the copy is synced, its folder is synced, and only then is the
   * original removed. A failure before the last step keeps the original and refuses the reset.
   */
  clearKeepingUnreadable(): Effect.Effect<void, PasswordVaultError> {
    return this.#serialize(
      Effect.gen({ self: this }, function* () {
        yield* vaultCall(async () => {
          const bytes = await this.#readRegularFile();
          const backup = await this.#writeBackup(bytes);
          try {
            await this.#files.syncFile(backup);
            await this.#files.syncDirectory(dirname(backup));
          } catch (error) {
            await this.#files.remove(backup).catch(() => undefined);
            throw error;
          }
          await this.#files.remove(this.#path);
        });
        this.#record = EMPTY_VAULT_RECORD;
      }),
    );
  }

  async #readRegularFile(): Promise<Buffer> {
    if (!(await lstat(this.#path)).isFile()) throw new Error(sourceText("error.vault.unreadable"));
    const handle = await open(this.#path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile()) throw new Error(sourceText("error.vault.unreadable"));
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  }

  async #writeBackup(bytes: Buffer): Promise<string> {
    let failure: unknown = null;
    for (let attempt = 0; attempt < BACKUP_ATTEMPTS; attempt += 1) {
      const backup = `${this.#path}${this.#backupName()}`;
      let file: VaultBackupFile;
      try {
        file = await this.#files.createExclusive(backup);
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        failure = error;
        continue;
      }
      // The name is ours from here: a failure while writing or closing leaves no partial copy behind.
      try {
        await file.write(bytes);
        await file.close();
      } catch (error) {
        await file.close().catch(() => undefined);
        await this.#files.remove(backup).catch(() => undefined);
        throw error;
      }
      return backup;
    }
    throw failure;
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
