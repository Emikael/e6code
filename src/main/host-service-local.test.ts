// @vitest-environment node

import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHostHarness } from "./test-support/host-service-harness";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/e6-host-service-test", isPackaged: false },
  safeStorage: { isEncryptionAvailable: () => false },
  net: { fetch: () => Promise.reject(new Error("The network must not be used.")) },
}));

const LOCAL_MESSAGE = sourceText("error.auth.localOnly");

function messageOf(error: object | string | null): string {
  if (typeof error === "object" && error !== null && "cause" in error && error.cause !== undefined) {
    return messageOf(error.cause);
  }
  return error instanceof Error ? error.message : String(error);
}

describe("the local host while central services are off", () => {
  let dispose = () => {};

  afterEach(() => dispose());

  async function open() {
    const harness = await createHostHarness();
    dispose = harness.dispose;
    return harness;
  }

  it("lets the owner rename and restyle the workspace, with no central callback", async () => {
    const { host, store, central } = await open();
    const status = await Effect.runPromise(host.updateIdentity({ serverName: "My workspace" }));
    expect(status.serverName).toBe("My workspace");
    expect(store.getIdentity()?.serverName).toBe("My workspace");
    await Effect.runPromise(host.updateIdentity({ appearance: null }));
    expect(central.registerRemoteHost).not.toHaveBeenCalled();
    expect(central.updateRemoteHostLogo).not.toHaveBeenCalled();
    expect(central.updateRemoteHostAppearance).not.toHaveBeenCalled();
    expect(central.getSignedInUser).not.toHaveBeenCalled();
  });

  it("refuses to create an invitation before anything is written", async () => {
    const { host, store, central } = await open();
    const before = JSON.stringify(store.listInvites());
    const failure = await Effect.runPromise(Effect.flip(host.createInvite({ role: "member" })));
    expect(messageOf(failure)).toBe(LOCAL_MESSAGE);
    expect(JSON.stringify(store.listInvites())).toBe(before);
    expect(central.createRemoteInvite).not.toHaveBeenCalled();
  });

  it("does not start push or live activity, so stored registrations stay asleep", async () => {
    const { host, pushStoreList } = await open();
    await Effect.runPromise(host.startLoopbackOnly());
    expect(pushStoreList).not.toHaveBeenCalled();
    await Effect.runPromise(host.stop());
  });

  it("with the test seam on, the same host does load the stored registrations", async () => {
    const harness = await createHostHarness({ centralServicesAvailable: true });
    dispose = harness.dispose;
    await Effect.runPromise(harness.host.startLoopbackOnly());
    expect(harness.pushStoreList).toHaveBeenCalled();
    await Effect.runPromise(harness.host.stop(false));
  });

  it("refuses every central step: configure, start, publish, and account activation", async () => {
    const { host, central } = await open();
    for (const call of [host.configure({ serverName: "Another" }), host.start(), host.publishLocalServer()]) {
      const failure = await Effect.runPromise(Effect.flip(call));
      expect(messageOf(failure)).toBe(LOCAL_MESSAGE);
    }
    await Effect.runPromise(host.applySignedInAccount({ ...central.getSignedInUser(), id: "someone" }));
    expect(host.getStatus().serverId).not.toBe("someone");
    expect(central.registerRemoteHost).not.toHaveBeenCalled();
    expect(central.issueRemoteHostTicket).not.toHaveBeenCalled();
    expect(central.redeemCentralTicket).not.toHaveBeenCalled();
  });
});
