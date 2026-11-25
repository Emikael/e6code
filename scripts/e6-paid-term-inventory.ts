import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";

/**
 * T9 (LIC-1): E6 Code 2 is never sold. The scan below is the one the task names; every file it still finds sits in one group
 * of this table, with the reason it is not a paid feature. `docs/e6/no-paid-features.md` shows the same table.
 */
export const PAID_TERMS = "stripe|billing|credits?|pricing|referral|hosted.?server|paywall|upgrade";
export const PAID_SCAN_PATHS = ["src", "packages/ui", "packages/contracts"] as const;

export interface InventoryGroup {
  readonly id: string;
  readonly reason: string;
}

export const INVENTORY: readonly InventoryGroup[] = [
  {
    id: "server-side-contracts",
    reason:
      "Contracts that apps/auth-api, the mobile app and the hosting scripts still use. Server-side, not in the desktop bundle: the desktop imports none of them except the stored-data and disk-size imports that the guard test lists, and from hosted-servers.ts only the connection helpers (the plan, checkout, catalog and create-order parsers in it have no desktop caller; a test proves it).",
  },
  {
    id: "server-side-ui",
    reason:
      "UI helpers that only apps/auth-api renders (OrderForm, money, CreditIcon, MakerLogo, their CSS and package exports). No desktop or web-client file imports them; the guard test fails if one does.",
  },
  {
    id: "hosted-server-connection",
    reason:
      "A hosted server as a place to connect to: list, join, start, wake, restart, delete, install claim, storage and memory display, and the safe-mode and WebSocket plumbing around it. No price, plan, order, upgrade or purchase. The account side stays behind CENTRAL_SERVICES_AVAILABLE (T7). Some of these files also name a provider's media or usage credits (third-party-credits below) or the CRM Stripe key store (application-services); the hosted-server wiring is their main content.",
  },
  {
    id: "third-party-credits",
    reason:
      "Credits, balance, quota or billing of a service the user signs in to (Claude, Codex, Cursor, Grok, Muse, ACP agents, Sunra, Higgsfield): the provider's state shown as the user's own, never E6's. Includes the provider media services and their credit read-outs in the page rail, workflow media steps and the Team API.",
  },
  {
    id: "credit-step-refusal",
    reason:
      "The T9 removal itself: the code that refuses to write, shows as unavailable and never runs a workflow step on a credit model, and the tests that prove it and that guard the removals.",
  },
  {
    id: "crm-stripe",
    reason:
      "The CRM page's Stripe connector and customer fields: it reads the user's own Stripe account with the user's own read-only key. Not E6 billing.",
  },
  {
    id: "marketplace-apps",
    reason:
      "Marketplace entries for third-party apps (Stripe, RevenueCat, Higgsfield, Sunra and others) whose own description uses these words, and the MCP server list that offers Stripe's server. Not E6 features.",
  },
  {
    id: "vault-billing-contact",
    reason: "A vault card's billing-address contact: the user's own card autofill, not a purchase flow.",
  },
  {
    id: "other-meaning",
    reason:
      "The word means something else: a WebSocket or SQLite upgrade, a database upgrade note, a model's list price in a cost estimate, a feedback or channel icon name, a browser flow-control credit, a docs comment.",
  },
  {
    id: "stored-history",
    reason:
      "History that must stay readable: database migrations, released schemas and their tests, and the release notes of past versions in 15 languages. A past note is not an offer in this build.",
  },
  {
    id: "fixtures",
    reason: "Stories, preview and mock data: sample text and fake rows, no behaviour.",
  },
];

/** One file of the scan with the group that justifies it; the committed manifest lists them all, one by one. */
export type ManifestRow = readonly [path: string, group: string];

export const MANIFEST_FILE = "scripts/e6-paid-term-manifest.json";

/** The committed manifest: every file the scan finds, by exact path, with its group. */
export function readManifest(root: string): ManifestRow[] {
  const value = JSON.parse(readFileSync(join(root, MANIFEST_FILE), "utf8"));
  const rows = isDynamicRecord(value) && Array.isArray(value.files) ? value.files : [];
  return rows.flatMap((row) =>
    Array.isArray(row) && row.length === 2 && typeof row[0] === "string" && typeof row[1] === "string"
      ? [[row[0], row[1]] as const]
      : [],
  );
}

export function writeManifest(root: string, rows: readonly ManifestRow[]): void {
  const lines = [...rows].sort(([left], [right]) => (left < right ? -1 : 1)).map((row) => `    ${JSON.stringify(row)}`);
  writeFileSync(join(root, MANIFEST_FILE), `{\n  "files": [\n${lines.join(",\n")}\n  ]\n}\n`);
}

export interface ManifestDiff {
  /** Files the scan finds that the manifest does not list: a new or renamed file. */
  readonly added: string[];
  /** Files the manifest lists that the scan no longer finds: a removed or renamed file. */
  readonly removed: string[];
  /** Paths that the manifest lists twice, and groups that this table does not have. */
  readonly invalid: string[];
}

/** Compares the scan with the manifest by exact path. Anything added, removed or renamed is a difference. */
export function manifestDiff(scanned: Iterable<string>, manifest: readonly ManifestRow[]): ManifestDiff {
  const listed = new Map<string, string>();
  const invalid: string[] = [];
  const groups = new Set(INVENTORY.map((group) => group.id));
  for (const [path, group] of manifest) {
    if (listed.has(path)) invalid.push(`${path} is listed twice`);
    listed.set(path, group);
    if (!groups.has(group)) invalid.push(`${path} names the group "${group}", which does not exist`);
  }
  const found = new Set(scanned);
  return {
    added: [...found].filter((path) => !listed.has(path)).sort(),
    removed: [...listed.keys()].filter((path) => !found.has(path)).sort(),
    invalid,
  };
}

/** The files with a hit, each with its number of hit lines, from the scan the task names. */
export function scan(root: string): Map<string, number> {
  const out = execFileSync("git", ["grep", "-c", "-i", "-E", PAID_TERMS, "--", ...PAID_SCAN_PATHS], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const counts = new Map<string, number>();
  for (const line of out.split("\n")) {
    const cut = line.lastIndexOf(":");
    if (cut > 0) counts.set(line.slice(0, cut), Number(line.slice(cut + 1)));
  }
  return counts;
}

export interface GroupTotals {
  readonly group: InventoryGroup;
  readonly files: number;
  readonly lines: number;
}

/** The number of files and hit lines of each group, by the manifest; a file with no row counts for nothing. */
export function totals(counts: ReadonlyMap<string, number>, manifest: readonly ManifestRow[]): GroupTotals[] {
  const groupOfFile = new Map(manifest);
  const sums = new Map<string, { files: number; lines: number }>();
  for (const [file, lines] of counts) {
    const id = groupOfFile.get(file);
    if (id === undefined) continue;
    const sum = sums.get(id) ?? { files: 0, lines: 0 };
    sums.set(id, { files: sum.files + 1, lines: sum.lines + lines });
  }
  return INVENTORY.map((group) => ({ group, ...(sums.get(group.id) ?? { files: 0, lines: 0 }) }));
}

if (import.meta.main) {
  const root = process.cwd();
  const counts = scan(root);
  const write = process.argv.includes("--write-manifest");
  if (write) {
    // Moving a file to another group or adding a file is a decision: edit the manifest by hand, or pass the group.
    const old = new Map(readManifest(root));
    const group = process.argv.find((arg) => arg.startsWith("--group="))?.slice("--group=".length);
    const rows = [...counts.keys()].map((file) => [file, old.get(file) ?? group ?? ""] as const);
    const unnamed = rows.filter(([, name]) => name === "").map(([file]) => file);
    if (unnamed.length > 0) {
      process.stderr.write(`New files need a group (--group=<id>):\n${unnamed.join("\n")}\n`);
      process.exit(1);
    }
    writeManifest(root, rows);
  }
  const rows = totals(counts, readManifest(root)).map(
    ({ group, files, lines }) => `| \`${group.id}\` | ${files} | ${lines} |`,
  );
  process.stdout.write(`${rows.join("\n")}\n`);
}
