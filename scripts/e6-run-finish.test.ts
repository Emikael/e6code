import { describe, expect, it } from "vitest";
import { type FinishStages, finishRun } from "./e6-run-finish";

function stages(
  failures: Partial<Record<"collect" | "confirmStop" | "closeSink" | "summarize" | "writeReport", string>>,
) {
  const calls: string[] = [];
  const errors: string[] = [];
  const run = (name: keyof typeof failures) => {
    calls.push(name);
    const failure = failures[name];
    if (failure !== undefined) throw new Error(failure);
  };
  const value: FinishStages = {
    collect: async () => run("collect"),
    confirmStop: async () => run("confirmStop"),
    closeSink: async () => run("closeSink"),
    summarize: () => run("summarize"),
    writeReport: () => run("writeReport"),
    fail: (stage, message) => errors.push(`${stage}: ${message}`),
  };
  return { value, calls, errors };
}

const ALL = ["collect", "confirmStop", "closeSink", "summarize", "writeReport"];

describe("finishRun", () => {
  it("runs every stage in order when nothing fails", async () => {
    const { value, calls, errors } = stages({});
    await finishRun(value);
    expect(calls).toEqual(ALL);
    expect(errors).toEqual([]);
  });

  it("still confirms the survivors and writes the report when the collection throws, and records the error", async () => {
    const { value, calls, errors } = stages({ collect: "lsof table unreadable" });
    await finishRun(value);
    expect(calls).toEqual(ALL);
    expect(errors).toEqual(["collect: lsof table unreadable"]);
  });

  it("still writes the report when the survivor check throws", async () => {
    const { value, calls, errors } = stages({ confirmStop: "ps failed" });
    await finishRun(value);
    expect(calls).toEqual(ALL);
    expect(errors).toEqual(["stop: ps failed"]);
  });

  it("still writes the report when the sink or the summary throws", async () => {
    const { value, calls, errors } = stages({ closeSink: "close failed", summarize: "bad counts" });
    await finishRun(value);
    expect(calls).toEqual(ALL);
    expect(errors).toEqual(["sink: close failed", "summary: bad counts"]);
  });

  it("records every error when several stages throw, and the report is still the last call", async () => {
    const { value, calls, errors } = stages({ collect: "a", confirmStop: "b", summarize: "c" });
    await finishRun(value);
    expect(calls.at(-1)).toBe("writeReport");
    expect(errors).toEqual(["collect: a", "stop: b", "summary: c"]);
  });

  it("lets a failure to write the report reach the caller", async () => {
    const { value } = stages({ writeReport: "disk full" });
    await expect(finishRun(value)).rejects.toThrow("disk full");
  });
});
