import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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

describe("what the desktop app and its web client import of the billing contracts", () => {
  const root = join(import.meta.dirname, "..", "..");
  const SCANNED = ["src", "packages/ui/src", "packages/team-client/src"];
  const PAID =
    /@openbot\/contracts\/(billing|billing-details|credits|credit-media|license|referral|custom-server-plans)"/u;
  /** The files that may still import one: stored data of a saved server, a disk size, and the header names of a host. */
  const ALLOWED: ReadonlyMap<string, string> = new Map([
    ["src/main/central-auth-records.ts", "custom-server-plans"],
    ["src/main/remote-server-stored-shape.ts", "custom-server-plans"],
    ["src/preload/team-decoding.ts", "custom-server-plans"],
    ["packages/team-client/src/remote-directory.ts", "custom-server-plans"],
    ["src/main/hosted-server-bootstrap.ts", "billing"],
    ["src/main/central-auth-manager.ts", "credit-media"],
    ["packages/ui/src/features/billing/OrderForm.tsx", "billing"],
    ["packages/ui/src/features/billing/money.ts", "billing"],
    ["packages/ui/src/features/credits/MakerLogo.tsx", "credits"],
  ]);

  function sources(path: string): string[] {
    const full = join(root, path);
    return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
      const child = join(path, entry.name);
      if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(child);
      return /\.(?:ts|tsx)$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [child] : [];
    });
  }

  it("is only what is listed: nothing that sells, prices or spends credits is imported by a client", () => {
    const found = SCANNED.flatMap(sources).flatMap((file) => {
      const match = PAID.exec(readFileSync(join(root, file), "utf8"));
      return match ? [`${file} ${match[1]}`] : [];
    });
    const expected = [...ALLOWED].map(([file, contract]) => `${file} ${contract}`);
    expect(found.filter((entry) => !expected.includes(entry))).toEqual([]);
  });

  it("keeps the analytics of the paid features out: no billing, license, plan or upsell event", () => {
    const source = readFileSync(join(root, "src/renderer/src/analytics.ts"), "utf8");
    expect(source).not.toMatch(
      /billing_return_viewed|license_action|hosted_server_plans_action|hosted_server_upsell|sales_contact_clicked|BILLING_PLAN_IDS|license_users/u,
    );
  });
});
