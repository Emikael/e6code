import { translateFor } from "@openbot/i18n";
import { describe, expect, it } from "vitest";
import { parseInviteUrl } from "../packages/contracts/src/invite-links";
import {
  classifyDenial,
  expectedLocalOnlyMessage,
  FIRST_RUN_KEYS,
  inviteUrlFor,
  probeExpression,
} from "./e6-gate-driver";

describe("the first-run screens the gate clicks through", () => {
  it("every label it looks for is a real translation, not a missing key", () => {
    const t = translateFor("en");
    for (const key of FIRST_RUN_KEYS) {
      const text = t(key);
      expect(text, key).not.toBe("");
      expect(text, key).not.toBe(key);
    }
  });

  it("the plan button and the plan step are not the same words, so a click cannot be mistaken for the step", () => {
    const t = translateFor("en");
    expect(t("onboarding.choice.subscription")).not.toBe(t("onboarding.plan.title"));
    expect(t("onboarding.action.next")).not.toBe(t("onboarding.action.open"));
  });
});

describe("the invitation that the join probe sends", () => {
  it("is a valid invitation to the address the script owns, so only the policy can refuse it", () => {
    const url = inviteUrlFor("http://localhost:4321/");
    expect(url.startsWith("e6code2://join")).toBe(true);
    const payload = parseInviteUrl(url, { allowLocalDevelopmentApiUrl: true });
    expect(payload.apiUrl).toBe("http://localhost:4321/");
  });

  it("without the development allowance the same invitation is invalid, which is why the probe must not stop there", () => {
    expect(() => parseInviteUrl(inviteUrlFor("http://localhost:4321/"))).toThrow();
  });
});

describe("classifyDenial", () => {
  const local = expectedLocalOnlyMessage();

  it("counts a refusal with the local-only text as a denial with the right message", () => {
    const denial = classifyDenial({
      ok: true,
      value: { settled: "refused", message: `Error invoking: Error: ${local}` },
    });
    expect(denial).toMatchObject({ denied: true, localMessage: true });
  });

  it("counts a refusal with another text as a denial that is not the policy's", () => {
    const denial = classifyDenial({ ok: true, value: { settled: "refused", message: "The invitation is invalid." } });
    expect(denial).toMatchObject({ denied: true, localMessage: false });
  });

  it("never counts an answer as a denial", () => {
    expect(classifyDenial({ ok: true, value: { settled: "answered", value: "{}" } }).denied).toBe(false);
    expect(classifyDenial({ ok: true, value: "anything" }).denied).toBe(false);
  });

  it("counts a failed evaluation that names the local-only text as a denial", () => {
    expect(classifyDenial({ ok: false, text: local })).toMatchObject({ denied: true, localMessage: true });
  });

  it("wraps a call so that a refusal and an answer both come back as data", () => {
    const expression = probeExpression("window.openbot.servers.join({})");
    expect(expression).toContain('settled: "refused"');
    expect(expression).toContain('settled: "answered"');
  });
});
