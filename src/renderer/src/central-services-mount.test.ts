import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8");

describe("what the renderer asks the main process for on mount, while central services are off", () => {
  it("does not list hosted servers", () => {
    const source = read("features/servers/servers-context.tsx");
    expect(source).toMatch(
      /async function refreshHostedServersAvailable\(\): Promise<boolean> \{\s+if \(centralOff\(\)\) return false;/u,
    );
  });

  it("waits until the app says whether central services are off before the first hosted list", () => {
    const source = read("features/servers/servers-context.tsx");
    expect(source).toMatch(
      /\(\) => platform\.appInfo\(\) !== null,\s+\(loaded\) => \{\s+if \(loaded\) void refreshHostedServersAvailable\(\);/u,
    );
    expect(source).not.toMatch(
      /onSettled\(\(\) => \{[\s\S]{0,900}void refreshHostedServersAvailable\(\);\s+let signedInUserId/u,
    );
  });

  it("gives Settings no billing, referral, license, credit or hosted-server API at all", () => {
    const source = read("WorkspaceOverlays.tsx");
    for (const api of ["billing", "referral", "license", "credits"]) {
      expect(source).not.toContain(`appPort().${api}`);
    }
    expect(source).not.toMatch(/hostedServersApi|billingApi|referralApi|licenseApi|creditsApi/u);
  });

  it("has no credit balance to read: the window page keeps no credits", () => {
    const source = read("features/window/window-page-context.tsx");
    expect(source).not.toMatch(/credits|pricing/iu);
  });

  it("does not mount the owner-transfer prompt or any hosted, join, invite or remote desktop overlay", () => {
    const source = read("WorkspaceOverlays.tsx");
    const start = source.indexOf("export function WorkspaceOverlays");
    const body = source.slice(start, source.indexOf("\n}\n", start));
    const guarded = [...body.matchAll(/<Show when=\{!centralOff\(\)\}>([\s\S]*?)<\/Show>/gu)]
      .map((match) => match[1])
      .join("");
    for (const overlay of [
      "<JoinServer",
      "<InstallServer",
      "<LeaveServer",
      "<RestartServer",
      "<RemoteDesktop",
      "<OwnerTransfers",
    ]) {
      expect(guarded, overlay).toContain(overlay);
    }
    expect(body).not.toMatch(/<AddServer|<HostedUpsell|<PlanReminder/u);
    expect(body).toContain("<CreateLocalServer />");
    expect(guarded).not.toContain("<CreateLocalServer");
  });
});
