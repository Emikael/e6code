import { describe, expect, it } from "vitest";
import { parseEmailCodeVerification } from "./app-inputs";

describe("the sign-in code that the app sends for verification", () => {
  it("carries the challenge and the code, and nothing that could record a referral", () => {
    const parsed = parseEmailCodeVerification({
      challengeId: "challenge-1",
      code: "123456",
      referralCode: "abcdefgh",
      referral: "abcdefgh",
    });
    expect(parsed).toEqual({ challengeId: "challenge-1", code: "123456" });
    expect(Object.keys(parsed).sort()).toEqual(["challengeId", "code"]);
  });
});
