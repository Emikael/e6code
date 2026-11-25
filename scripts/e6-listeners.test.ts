import { describe, expect, it } from "vitest";
import { type LsofResult, listListeners } from "./e6-listeners";

function fake(results: LsofResult[], pidSets: number[][], alive: (pid: number) => boolean = () => true) {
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
      isAlive: alive,
    },
  };
}

const ok: LsofResult = { status: 0, failed: false, output: "p1\ncnode\nn127.0.0.1:3100\n" };
const exit1: LsofResult = { status: 1, failed: false, output: "p1\ncnode\nn127.0.0.1:3100\n" };

describe("listing the listening sockets of a process tree that is changing", () => {
  it("lists once when lsof succeeds", () => {
    const { options, calls } = fake([ok], [[1, 2]]);
    expect(listListeners(options)).toMatchObject({ status: 0, attempts: 1 });
    expect(calls).toEqual([[1, 2]]);
  });

  it("reads the tree again for each attempt: a process that appeared is asked for, one that is gone is not", () => {
    const { options, calls } = fake(
      [exit1, ok],
      [
        [1, 2, 3],
        [1, 2, 4],
      ],
      (pid) => pid !== 3,
    );
    const result = listListeners(options);
    expect(result).toMatchObject({ status: 0, attempts: 2, output: ok.output });
    expect(calls).toEqual([
      [1, 2, 3],
      [1, 2, 4],
    ]);
  });

  it("records every attempt: its exit, how many processes were asked for, and which were gone", () => {
    const { options } = fake(
      [exit1, ok],
      [
        [1, 2, 3],
        [1, 2],
      ],
      (pid) => pid !== 3,
    );
    const { log } = listListeners(options);
    expect(log).toHaveLength(2);
    expect(log[0]).toMatch(/attempt 1: exit 1, 3 processes asked for, 1 gone now \(3\)/u);
    expect(log[1]).toMatch(/attempt 2: exit 0, 2 processes asked for/u);
  });

  it("accepts an exit 1 on the last attempt only when processes it asked for are confirmed gone, and says so", () => {
    const { options } = fake([exit1], [[1, 2, 3]], (pid) => pid !== 3);
    const result = listListeners({ ...options, attempts: 3 });
    expect(result.attempts).toBe(3);
    expect(result.status).toBe(0);
    expect(result.log.at(-1)).toMatch(/accepted.*explained/u);
  });

  it("fails closed when lsof keeps exiting 1 and every process it asked for is alive", () => {
    const { options, calls } = fake([exit1], [[1, 2]]);
    const result = listListeners({ ...options, attempts: 3 });
    expect(result.status).toBe(1);
    expect(result.attempts).toBe(3);
    expect(calls).toHaveLength(3);
    expect(result.log.join(" ")).not.toMatch(/accepted/u);
  });

  it("does not accept another failure because some process is gone", () => {
    const { options } = fake([{ status: 2, failed: false, output: "" }], [[1, 2]], (pid) => pid !== 2);
    expect(listListeners({ ...options, attempts: 2 }).status).toBe(2);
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
