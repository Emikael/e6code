import { translateFor } from "@openbot/i18n";
import { describe, expect, it } from "vitest";
import { parseInviteUrl } from "../packages/contracts/src/invite-links";
import {
  classifyDenial,
  expectedLocalOnlyMessage,
  expectedRemoteServerNotFound,
  FIRST_RUN_KEYS,
  inviteUrlFor,
  probeExpression,
  REMOTE_PROBE_STEPS,
  remoteProbeCalls,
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

  it("never counts a failed page evaluation as a refusal, whatever it says", () => {
    expect(classifyDenial({ ok: false, text: "page.evaluate: Execution context was destroyed" })).toMatchObject({
      denied: false,
    });
    expect(classifyDenial({ ok: false, text: local }).denied).toBe(false);
  });

  it("wraps a call so that a refusal and an answer both come back as data", () => {
    const expression = probeExpression("window.openbot.servers.join({})");
    expect(expression).toContain('settled: "refused"');
    expect(expression).toContain('settled: "answered"');
  });
});

describe("the remote operations that phase 2 probes", () => {
  const calls = remoteProbeCalls("http://localhost:4321/", "planted-remote-server");

  it("probes the local owner's invite channel and requires the local-only message there", () => {
    const host = calls.find((entry) => entry.call.includes("window.openbot.host.createInvite"));
    expect(host?.expectedMessages).toEqual([expectedLocalOnlyMessage()]);
    expect(host?.step).toBe("denied-invite-host");
  });

  it("also probes the remote-server invite channel, which must refuse without changing the active server", () => {
    const remote = calls.find((entry) => entry.call.includes("window.openbot.servers.createInvite"));
    expect(remote?.step).toBe("denied-invite-remote");
    expect(remote?.expectedMessages).toContain(expectedRemoteServerNotFound());
  });

  it("probes the join with a valid invitation and requires the local-only message", () => {
    const join = calls.find((entry) => entry.step === "denied-join");
    expect(join?.expectedMessages).toEqual([expectedLocalOnlyMessage()]);
    expect(join?.call).toContain("e6code2://join");
  });

  it("names every step the e2e requires, including the check that no invite was stored", () => {
    expect(calls.map((entry) => entry.step)).toEqual(REMOTE_PROBE_STEPS.filter((name) => name !== "invite-store"));
    expect(REMOTE_PROBE_STEPS).toContain("invite-store");
  });

  it("expects the IPC rejection for a selected remote server, not just a list that stayed local", () => {
    const select = calls.find((entry) => entry.step === "denied-remote-select");
    expect(select?.expectedMessages).toEqual([expectedRemoteServerNotFound(), expectedLocalOnlyMessage()]);
    expect(expectedRemoteServerNotFound()).toMatch(/not found/iu);
  });
});
