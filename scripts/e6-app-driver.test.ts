import { spawn } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { pidState, processGroupMembers, processGroupOf } from "./e6-app-driver";

describe("the members of a process group, read with ps", () => {
  it("lists a real group's processes, and none once the group is gone", async () => {
    const child = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
    const pid = child.pid ?? 0;
    try {
      expect(processGroupOf(pid)).toBe(pid);
      await vi.waitFor(() => expect(processGroupMembers(pid)).toContain(pid));
    } finally {
      process.kill(-pid, "SIGKILL");
    }
    await vi.waitFor(() => expect(processGroupMembers(pid)).toEqual([]));
  });

  it("is unknown, never empty, when ps cannot be run, exits non-zero or prints nothing", () => {
    expect(processGroupMembers(5, () => ({ status: null, stdout: "", error: new Error("spawn ps ENOENT") }))).toBe(
      "unknown",
    );
    expect(processGroupMembers(5, () => ({ status: 1, stdout: "  5   5 S\n" }))).toBe("unknown");
    expect(processGroupMembers(5, () => ({ status: 0, stdout: "  \n" }))).toBe("unknown");
  });

  it("leaves out a zombie, which has exited and only waits to be collected", () => {
    const table = "  10   5 S\n  11   5 Z\n  12   5 R+\n  13   6 S\n";
    expect(processGroupMembers(5, () => ({ status: 0, stdout: table }))).toEqual([10, 12]);
  });

  it("skips a line it cannot read instead of counting it", () => {
    expect(processGroupMembers(5, () => ({ status: 0, stdout: "garbage\n  10   5 S\n" }))).toEqual([10]);
  });
});

describe("what kill(pid, 0) says about a process", () => {
  it("is alive for this process, gone for a pid that does not exist, and unknown for one that is not ours (EPERM)", () => {
    expect(pidState(process.pid)).toBe("alive");
    expect(pidState(999_999)).toBe("gone");
    expect(pidState(1)).toBe("unknown");
  });
});
