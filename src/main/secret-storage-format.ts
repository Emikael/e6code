import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// The format that the app's secret storage writes when it keeps a secret in its own key file instead of the system
// keyring: "obk1", a 12-byte IV, a 16-byte GCM tag and the AES-256-GCM ciphertext. The cipher in
// secret-storage-cipher.ts and the e2e planter share this code, so a planted secret is one the app can open.

export const SECRET_STORAGE_KEY_FILE = "secret-storage.key";

const KEY_FILE_FORMAT = Buffer.from("obk1", "ascii");
export const SECRET_KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function isKeyFileSealed(value: Buffer): boolean {
  return value.subarray(0, KEY_FILE_FORMAT.length).equals(KEY_FILE_FORMAT);
}

export function newKeyFileText(): string {
  return `${randomBytes(SECRET_KEY_BYTES).toString("base64")}\n`;
}

export function parseKeyFile(text: string): Buffer {
  const value = Buffer.from(text.trim(), "base64");
  if (value.length !== SECRET_KEY_BYTES) throw new Error("The secret storage key file is not valid.");
  return value;
}

export function sealWithKey(value: string, key: Buffer): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([KEY_FILE_FORMAT, iv, cipher.getAuthTag(), encrypted]);
}

export function openWithKey(sealed: Buffer, key: Buffer): string {
  const body = sealed.subarray(KEY_FILE_FORMAT.length);
  const decipher = createDecipheriv("aes-256-gcm", key, body.subarray(0, IV_BYTES));
  decipher.setAuthTag(body.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(body.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
}
