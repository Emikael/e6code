import { IPC_ENDPOINTS } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";

/** LIC-1: E6 Code 2 and its features are never sold, so nothing that sells or spends credits is on the IPC surface. */
function channels(): string[] {
  return Object.values(IPC_ENDPOINTS).flatMap((group) =>
    Object.values(group).flatMap((endpoint: { channel?: string }) =>
      typeof endpoint.channel === "string" ? [endpoint.channel] : [],
    ),
  );
}

describe("the IPC surface of the desktop app", () => {
  it("has no billing, credits, license or referral group", () => {
    const groups: string[] = Object.keys(IPC_ENDPOINTS);
    for (const gone of ["billing", "credits", "license", "referral"]) expect(groups).not.toContain(gone);
    expect(channels().filter((channel) => /^(billing|credits|license|referral):/u.test(channel))).toEqual([]);
  });

  it("has no channel that buys, prices or checks out a hosted server", () => {
    const hosted = channels().filter((channel) => channel.startsWith("hosted-servers:"));
    expect(hosted.sort()).toEqual(
      [
        "hosted-servers:create-server-claim",
        "hosted-servers:delete",
        "hosted-servers:lifecycle",
        "hosted-servers:list",
        "hosted-servers:restart",
        "hosted-servers:wake",
      ].sort(),
    );
  });

  it("keeps the credits of the services that a workflow step uses (Sunra, Higgsfield), which are not E6's own", () => {
    expect(channels()).toContain("workflows:media-credits");
  });
});
