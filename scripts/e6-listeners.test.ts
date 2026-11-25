import { describe, expect, it } from "vitest";
import { type LsofResult, listListeners } from "./e6-listeners";

function fake(results: LsofResult[], pidSets: number[][]) {
  const calls: number[][] = [];
  let index = 0;
  return {
    calls,
    options: {
      pids: () => pidSets[Math.min(index, pidSets.length - 1)] ?? [],
      lsof: (pids: readonly number[]) => {
        calls.push([...pids]);
        const result = results[Math.min(index, results.length - 1)] ?? { status: 1, failed: false, output: "" };
        index += 1;
        return result;
      },
    },
  };
}

const ok: LsofResult = { status: 0, failed: false, output: "p1\ncnode\nn127.0.0.1:3100\n" };
const vanished: LsofResult = { status: 1, failed: false, output: "p1\ncnode\nn127.0.0.1:3100\n" };

describe("listing the listening sockets of a process tree that is changing", () => {
  it("lists once when lsof succeeds", () => {
    const { options, calls } = fake([ok], [[1, 2]]);
    expect(listListeners(options)).toMatchObject({ status: 0, attempts: 1 });
    expect(calls).toEqual([[1, 2]]);
  });

  it("asks again with the processes that are still alive when one has exited, and accepts the clean answer", () => {
    const { options, calls } = fake(
      [vanished, ok],
      [
        [1, 2, 3],
        [1, 2],
      ],
    );
    const result = listListeners(options);
    expect(result).toMatchObject({ status: 0, attempts: 2, output: ok.output });
    expect(calls).toEqual([
      [1, 2, 3],
      [1, 2],
    ]);
  });

  it("still fails closed when lsof keeps exiting non-zero for processes that are all alive", () => {
    const { options, calls } = fake([vanished], [[1, 2]]);
    const result = listListeners({ ...options, attempts: 3 });
    expect(result.status).toBe(1);
    expect(result.attempts).toBe(3);
    expect(calls).toHaveLength(3);
  });

  it("does not retry when lsof could not be started", () => {
    const { options, calls } = fake([{ status: null, failed: true, output: "" }], [[1]]);
    expect(listListeners(options)).toMatchObject({ failed: true, attempts: 1 });
    expect(calls).toHaveLength(1);
  });

  it("fails closed without calling lsof when no process is left to list", () => {
    const { options, calls } = fake([ok], [[]]);
    expect(listListeners(options)).toMatchObject({ status: null, failed: true, attempts: 0 });
    expect(calls).toHaveLength(0);
  });
});
