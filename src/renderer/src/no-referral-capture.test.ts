import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * LIC-1: E6 Code 2 is never sold, so it offers no referral. Sign-in sends the challenge and the code and nothing else
 * that could let a server record a referral for a new account (the server side in apps/auth-api is not part of the app).
 */
const root = join(import.meta.dirname, "..", "..", "..");
const SCANNED = [
  "src/renderer/src",
  "src/main",
  "src/preload",
  "packages/ui/src/features/account",
  "packages/contracts/src/ipc-app-auth.ts",
];
const FORBIDDEN =
  /referralCode|readReferralCode|forgetReferralCode|referralCodeFromInput|isReferralCode|inviteField|initialInviteCode|InviteCorner/u;

function files(path: string): string[] {
  const full = join(root, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    const child = join(path, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(child);
    return /\.(?:ts|tsx)$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [join(root, child)] : [];
  });
}

describe("sign-in in the app and in the web client", () => {
  it("has no referral field, saved referral code or referral payload member", () => {
    const hits = SCANNED.flatMap(files).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, index) => (FORBIDDEN.test(line) ? [`${file.slice(root.length + 1)}:${index + 1}`] : [])),
    );
    expect(hits).toEqual([]);
  });
});
