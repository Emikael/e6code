import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INVENTORY, scan, totals } from "./e6-paid-term-inventory";

const root = join(import.meta.dirname, "..");
const counts = scan(root);

describe("the inventory of the paid-feature terms (T9, LIC-1)", () => {
  it("names a group for every file that the scan still finds", () => {
    expect(totals(counts).unlisted).toEqual([]);
  });

  it("has no stale entry: every listed path still has a hit", () => {
    const stale = INVENTORY.flatMap((group) =>
      group.files
        .filter((entry) => ![...counts.keys()].some((file) => file === entry || file.startsWith(entry)))
        .map((entry) => `${group.id} ${entry}`),
    );
    expect(stale).toEqual([]);
  });

  it("is shown in docs/e6/no-paid-features.md with the same number of files per group", () => {
    const doc = readFileSync(join(root, "docs/e6/no-paid-features.md"), "utf8");
    const rows = [...doc.matchAll(/^\| `([a-z-]+)` \| (\d+) \|/gmu)].map((match) => `${match[1]} ${match[2]}`);
    const expected = totals(counts).groups.map(({ group, files }) => `${group.id} ${files}`);
    expect(rows).toEqual(expected);
  });

  it("keeps the plan, checkout, catalog and order parsers of hosted-servers.ts out of every client", () => {
    const symbols =
      /parseHostedServerCheckout|parseHostedServerCatalog|parseCreateHostedServerInput|CreateHostedServerInput|HostedServerCheckout|HostedServerCatalog|HOSTED_SERVER_ENTRY_POINTS|HostedServerEntryPoint|catalogCurrencies|HOSTED_PLAN_SIZE|HOSTED_BOAT_PLAN_SIZE/u;
    const found = execFileSync("git", ["grep", "-l", "-E", symbols.source, "--", "src", "packages", "scripts"], {
      cwd: root,
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean);
    const users = found.filter(
      (file) =>
        file !== "packages/contracts/src/hosted-servers.ts" &&
        file !== "scripts/e6-paid-term-inventory.test.ts" &&
        file !== "scripts/hosting/leaseweb-pool.ts" &&
        !file.startsWith("packages/ui/src/features/billing/"),
    );
    expect(users).toEqual([]);
  });
});
