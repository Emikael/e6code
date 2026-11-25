import type { HostedServerList } from "@openbot/contracts/hosted-servers";
import type { AppInfo, CentralAuthState } from "@openbot/contracts/ipc";
import { render, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { oldPreferences } from "../../../../../scripts/e6-paid-surfaces";
import { PlatformProvider, usePlatform } from "../../platform";
import { ServersProvider } from "./servers-context";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const info = (extra: { centralServicesUnavailable?: boolean } = {}): AppInfo => ({
  name: "E6 Code 2",
  version: "0.0.0",
  platform: "darwin",
  variant: "dev",
  ...extra,
});

const EMPTY_LIST: HostedServerList = { available: false, servers: [], maxServers: null };
const SIGNED_IN: CentralAuthState = {
  status: "signed_in",
  user: { id: "u1", email: "", name: null, avatarUrl: null, analyticsEnabled: false, chatColor: null },
};

function stubApp(getAppInfo: () => Promise<AppInfo>) {
  let authListener: ((state: CentralAuthState) => void) | undefined;
  const list = vi.fn(async () => EMPTY_LIST);
  vi.stubGlobal("openbot", {
    getAppInfo,
    servers: { list: async () => [], onEvent: () => () => undefined },
    host: { onEvent: () => () => undefined, getStatus: async () => ({}) },
    auth: {
      onEvent: (listener: (state: CentralAuthState) => void) => {
        authListener = listener;
        return () => undefined;
      },
    },
    hostedServers: { list },
    events: { onEvent: () => () => undefined },
  });
  return { list, signIn: () => authListener?.(SIGNED_IN) };
}

function Probe(props: { into: { known: () => boolean } }) {
  const platform = usePlatform();
  props.into.known = () => platform.appInfo() !== null;
  return <p>mounted</p>;
}

function mount() {
  const probe = { known: () => false };
  render(() => (
    <PlatformProvider>
      <ServersProvider>
        <Probe into={probe} />
      </ServersProvider>
    </PlatformProvider>
  ));
  return {
    appInfoKnown: () => waitFor(() => expect(probe.known()).toBe(true)).then(() => Promise.resolve()),
  };
}

describe("the hosted-server list while the app has not said whether central services are off", () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.unstubAllGlobals());

  it("is not requested by an auth event that arrives before the app info", async () => {
    const appInfo = deferred<AppInfo>();
    const app = stubApp(() => appInfo.promise);
    const screen = mount();
    app.signIn();
    expect(app.list).toHaveBeenCalledTimes(0);
    appInfo.resolve(info({ centralServicesUnavailable: true }));
    await screen.appInfoKnown();
    expect(app.list).toHaveBeenCalledTimes(0);
  });

  it("is not requested when the app info cannot be read, because unknown means off", async () => {
    const app = stubApp(() => Promise.reject(new Error("no host")));
    const screen = mount();
    await screen.appInfoKnown();
    app.signIn();
    await Promise.resolve();
    expect(app.list).toHaveBeenCalledTimes(0);
  });

  it("is still requested once the app says central services are on, so the guard is not a blanket block", async () => {
    const app = stubApp(async () => info());
    mount();
    await waitFor(() => expect(app.list).toHaveBeenCalled());
  });
});

describe("the window preferences that older builds left for the removed paid screens", () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("are neither read, changed nor removed by the servers provider, with or without central services", async () => {
    const OLD_PREFERENCES = oldPreferences(Date.now());
    for (const [key, value] of OLD_PREFERENCES) window.localStorage.setItem(key, value);
    const read = vi.spyOn(Storage.prototype, "getItem");
    const written = vi.spyOn(Storage.prototype, "setItem");
    const removed = vi.spyOn(Storage.prototype, "removeItem");
    for (const central of [false, true]) {
      const app = stubApp(async () => info({ centralServicesUnavailable: central }));
      const screen = mount();
      app.signIn();
      await screen.appInfoKnown();
      await waitFor(() => expect(read).toHaveBeenCalled());
    }
    const old = new Set(OLD_PREFERENCES.map(([key]) => key));
    const prefixes = [...old].map((key) => key.split(":e6-old")[0] ?? key);
    const touches = (calls: readonly unknown[][]) =>
      calls.filter(([key]) => typeof key === "string" && prefixes.some((prefix) => key.startsWith(prefix)));
    expect(touches(read.mock.calls)).toEqual([]);
    expect(touches(written.mock.calls)).toEqual([]);
    expect(touches(removed.mock.calls)).toEqual([]);
    for (const [key, value] of OLD_PREFERENCES) expect(window.localStorage.getItem(key)).toBe(value);
  });
});
