import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INVENTORY, manifestDiff, readManifest, scan, totals } from "./e6-paid-term-inventory";

const root = join(import.meta.dirname, "..");
const counts = scan(root);

const manifest = readManifest(root);

describe("the inventory of the paid-feature terms (T9, LIC-1)", () => {
  it("matches the scan file for file: nothing added, removed or renamed since the manifest was committed", () => {
    const diff = manifestDiff(counts.keys(), manifest);
    expect(diff).toEqual({ added: [], removed: [], invalid: [] });
  });

  it("is shown in docs/e6/no-paid-features.md with the same number of files and hit lines per group", () => {
    const doc = readFileSync(join(root, "docs/e6/no-paid-features.md"), "utf8");
    const rows = [...doc.matchAll(/^\| `([a-z-]+)` \| (\d+) \| (\d+) \|/gmu)].map(
      (match) => `${match[1]} ${match[2]} ${match[3]}`,
    );
    const expected = totals(counts, manifest).map(({ group, files, lines }) => `${group.id} ${files} ${lines}`);
    expect(rows).toEqual(expected);
  });

  it("fails a new paid file that takes the place of a listed one, (the group counts of the old wildcard rule would still match)", () => {
    const swapped = [...counts.keys()].map((file) =>
      file === "src/renderer/src/features/servers/InstallServerOverlay.tsx"
        ? "src/renderer/src/features/servers/CheckoutOverlay.tsx"
        : file,
    );
    const diff = manifestDiff(swapped, manifest);
    expect(diff.added).toEqual(["src/renderer/src/features/servers/CheckoutOverlay.tsx"]);
    expect(diff.removed).toEqual(["src/renderer/src/features/servers/InstallServerOverlay.tsx"]);
  });

  it("fails a file that was added to a group by a wildcard, one that was removed, and one that was renamed", () => {
    const files = [...counts.keys()];
    expect(manifestDiff([...files, "src/main/new-billing.ts"], manifest).added).toEqual(["src/main/new-billing.ts"]);
    expect(manifestDiff(files.slice(1), manifest).removed).toEqual([files.slice(0, 1)[0]]);
    expect(
      manifestDiff(
        files.map((file) => (file === files[0] ? `${file}x` : file)),
        manifest,
      ),
    ).toMatchObject({
      added: [`${files[0]}x`],
      removed: [files[0]],
    });
  });

  it("fails a path listed twice and a group that does not exist", () => {
    const first = manifest[0];
    if (first === undefined) throw new Error("The manifest is empty.");
    expect(manifestDiff(counts.keys(), [...manifest, first]).invalid).toHaveLength(1);
    expect(manifestDiff(counts.keys(), [[first[0], "no-such-group"], ...manifest.slice(1)]).invalid).toHaveLength(1);
  });

  it("names a reason for every group of the manifest, and every group has a file", () => {
    for (const [, group] of manifest) expect(INVENTORY.map((entry) => entry.id)).toContain(group);
    expect(totals(counts, manifest).filter((entry) => entry.files === 0)).toEqual([]);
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
