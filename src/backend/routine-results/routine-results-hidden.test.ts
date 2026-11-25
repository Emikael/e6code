import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { RoutineResultStore } from "./routine-result-store";
import { createRoutineResults, type RoutineResultsDependencies } from "./routine-results";

/** A store whose every method is recorded and answers as an empty store does. Nothing is stored. */
function recordingStore(used: string[]): RoutineResultStore {
  const answer = (key: string): string | boolean | string[] | null => {
    switch (key) {
      case "routineOwner":
      case "deliveryOwner":
        return "agent-1";
      case "runsWithoutDelivery":
      case "due":
      case "interruptSending":
      case "deliveries":
        return [];
      case "resend":
        return true;
      default:
        return null;
    }
  };
  return Object.create(
    new Proxy(
      {},
      {
        get: (_target, key) =>
          typeof key === "symbol"
            ? undefined
            : (..._args: unknown[]) => {
                used.push(`store.${key}`);
                return answer(key);
              },
      },
    ),
  );
}

function dependencies(used: string[], hidden: boolean): RoutineResultsDependencies {
  return {
    store: recordingStore(used),
    hidden,
    runTurns: () => {
      used.push("runTurns");
      return null;
    },
    turnAnswer: () => {
      used.push("turnAnswer");
      return null;
    },
    connection: () => {
      used.push("connection");
      return { platform: "slack", name: "Acme" };
    },
    options: () => {
      used.push("options");
      return Effect.succeed([
        { connectionId: "c1", platform: "slack", connectionName: "Acme", places: [], placesFailed: false },
      ]);
    },
    post: () => {
      used.push("post");
      return Effect.succeed({ posted: true } as const);
    },
    changed: () => void used.push("changed"),
  };
}

const input = { agentId: "agent-1", routineId: "routine-1" };

describe("the routine results while the chat bridges are hidden", () => {
  it("offers no place, shows no destination or delivery, and touches neither the store nor a transport", async () => {
    const used: string[] = [];
    const results = await Effect.runPromise(createRoutineResults(dependencies(used, true)));
    expect(await Effect.runPromise(results.options())).toEqual([]);
    expect(await Effect.runPromise(results.destination(input))).toBeNull();
    expect(await Effect.runPromise(results.deliveries(input))).toEqual([]);
    await Effect.runPromise(results.recover());
    await Effect.runPromise(results.sweep());
    await Effect.runPromise(results.notice({ type: "routines-changed", agentId: "agent-1" }));
    await Effect.runPromise(results.close());
    expect(used).toEqual([]);
  });

  it("refuses to set a destination or to resend, and touches nothing", async () => {
    const used: string[] = [];
    const results = await Effect.runPromise(createRoutineResults(dependencies(used, true)));
    const chosen = { connectionId: "c1", placeId: "p1", placeName: "general" };
    await expect(Effect.runPromise(results.setDestination({ ...input, destination: chosen }))).rejects.toThrow();
    await expect(Effect.runPromise(results.setDestination({ ...input, destination: null }))).rejects.toThrow();
    await expect(Effect.runPromise(results.resend({ agentId: "agent-1", runId: "run-1" }))).rejects.toThrow();
    await Effect.runPromise(results.close());
    expect(used).toEqual([]);
  });

  it("works as before when the entry is flipped: it recovers, lists places and reads the destination", async () => {
    const used: string[] = [];
    const results = await Effect.runPromise(createRoutineResults(dependencies(used, false)));
    expect((await Effect.runPromise(results.options())).map((option) => option.connectionId)).toEqual(["c1"]);
    await Effect.runPromise(results.destination(input));
    await Effect.runPromise(results.recover());
    await Effect.runPromise(results.close());
    expect(used).toContain("options");
    expect(used).toContain("store.destination");
    expect(used).toContain("store.interruptSending");
  });
});
