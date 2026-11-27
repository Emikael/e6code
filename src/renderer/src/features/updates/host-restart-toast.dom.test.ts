import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHostRestartToasts, type HostRestartView, noteServerAgents } from "./host-restart-toast";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn(), success: vi.fn(), loading: vi.fn() }));
vi.mock("@openbot/ui", () => ({ toast }));
vi.mock("@openbot/ui/text", () => ({ currentText: () => ({ t: (key: string) => key }) }));

const waiting = (id: string, more: Partial<HostRestartView> = {}): HostRestartView => ({
  id,
  name: "Studio",
  online: true,
  restart: "waiting",
  version: null,
  ...more,
});

let dispose = () => {};
function watch(host: HostRestartView): void {
  createRoot((end) => {
    dispose = end;
    const [hosts] = createSignal<readonly HostRestartView[]>([host]);
    createHostRestartToasts(hosts);
  });
  flush();
}

/** Which waiting notices were shown, by server. */
const noticed = () => toast.mock.calls.map(([, options]) => options.id);

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  dispose();
});

describe("the notice that a server waits to restart", () => {
  it("is shown for a server that is not on its first run", () => {
    watch(waiting("known"));
    expect(noticed()).toEqual(["host-restart:known"]);
    expect(toast.mock.calls[0]?.[0]).toBe("server.restartNotice.waitingTitle");
  });

  it("is not shown for a server that says it is on its first run", () => {
    watch(waiting("first", { firstRun: true }));
    expect(noticed()).toEqual([]);
  });

  it("is held while a server that says nothing about its first run is known to have no agent", () => {
    noteServerAgents("empty", true);
    watch(waiting("empty"));
    expect(noticed()).toEqual([]);
    noteServerAgents("empty", false);
    flush();
    expect(noticed()).toEqual(["host-restart:empty"]);
  });

  it("is shown for a server that says it is not on its first run, whatever its agents", () => {
    noteServerAgents("said", true);
    watch(waiting("said", { firstRun: false }));
    expect(noticed()).toEqual(["host-restart:said"]);
  });
});
