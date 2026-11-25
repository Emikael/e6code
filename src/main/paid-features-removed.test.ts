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

const PAID_CONTRACTS = "billing|billing-details|credits|credit-media|license|referral|custom-server-plans";
/** The four UI helpers that only apps/auth-api still renders: no client may import them. */
const KEPT_HELPERS: string[] = [
  "packages/ui/src/features/billing/OrderForm",
  "packages/ui/src/features/billing/money",
  "packages/ui/src/features/credits/CreditIcon",
  "packages/ui/src/features/credits/MakerLogo",
];
const KEPT_HELPER_SET: ReadonlySet<string> = new Set(KEPT_HELPERS);
/** What a client may still import of a paid contract: stored data of a saved server, and a disk size. */
const ALLOWED: ReadonlyMap<string, string> = new Map([
  ["src/main/central-auth-records.ts", "custom-server-plans"],
  ["src/main/remote-server-stored-shape.ts", "custom-server-plans"],
  ["src/preload/team-decoding.ts", "custom-server-plans"],
  ["packages/team-client/src/remote-directory.ts", "custom-server-plans"],
  ["src/main/hosted-server-bootstrap.ts", "billing"],
]);

/** Every module specifier a source imports, requires, re-exports or loads dynamically, in either quote style. */
export function moduleSpecifiers(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/\b(?:from|import|require)\s*\(?\s*(["'`])([^"'`\n]+)\1/gu))
    found.push(match[2] ?? "");
  return found;
}

function normalise(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") out.pop();
    else if (part !== "." && part !== "") out.push(part);
  }
  return out.join("/");
}

/** The repo path (without extension) that a specifier of `file` points into, when it points into this repo. */
function target(file: string, specifier: string): string | null {
  if (specifier.startsWith(".")) return normalise(`${file.split("/").slice(0, -1).join("/")}/${specifier}`);
  const ui = /^@openbot\/ui\/(.+)$/u.exec(specifier);
  if (ui?.[1]) return `packages/ui/src/${ui[1].replace(/^src\//u, "")}`;
  return null;
}

/** Which paid contract or kept helper a file reaches, one entry per offending import. */
export function paidReaches(file: string, source: string): string[] {
  const contract = new RegExp(`(?:^@openbot/contracts|(?:^|/)contracts)(?:/src)?/(${PAID_CONTRACTS})(?:\\.ts)?$`, "u");
  return moduleSpecifiers(source).flatMap((specifier) => {
    const contractName = contract.exec(specifier)?.[1];
    if (contractName) return [`contract:${contractName}`];
    const path = target(file, specifier)?.replace(/\.(?:tsx?|jsx?)$/u, "") ?? null;
    return path && KEPT_HELPER_SET.has(path) ? [`helper:${path}`] : [];
  });
}

/** A file that is not allowed to reach what it reaches. */
export function violations(file: string, source: string): string[] {
  if (KEPT_HELPER_SET.has(file.replace(/\.tsx?$/u, ""))) return [];
  const allowed = ALLOWED.get(file);
  const reached = paidReaches(file, source);
  // An allowed contract is allowed once: a second import of it, or any other, is a violation.
  const budget = allowed ? [`contract:${allowed}`] : [];
  return reached.filter((entry) => {
    const at = budget.indexOf(entry);
    if (at === -1) return true;
    budget.splice(at, 1);
    return false;
  });
}

describe("what the desktop app and its web client import of the billing contracts", () => {
  const root = join(import.meta.dirname, "..", "..");
  const SCANNED = ["src", "packages/ui/src", "packages/team-client/src"];

  function sources(path: string): string[] {
    const full = join(root, path);
    return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
      const child = join(path, entry.name);
      if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(child);
      return /\.(?:ts|tsx)$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [child] : [];
    });
  }

  it("is only what is listed: nothing that sells, prices or spends credits is imported by a client", () => {
    const found = SCANNED.flatMap(sources).flatMap((file) =>
      violations(file, readFileSync(join(root, file), "utf8")).map((entry) => `${file} ${entry}`),
    );
    expect(found).toEqual([]);
  });

  it("finds a single-quoted import of a paid contract", () => {
    expect(violations("src/main/x.ts", "import { a } from '@openbot/contracts/credits';")).toEqual([
      "contract:credits",
    ]);
  });

  it("finds every import form: type, re-export, dynamic import, require and a multi-line list", () => {
    const source = [
      'import type { A } from "@openbot/contracts/billing";',
      'export * from "@openbot/contracts/license";',
      "const m = await import('@openbot/contracts/referral');",
      'const r = require("@openbot/contracts/credit-media");',
      "import {\n  b,\n  c,\n} from '@openbot/contracts/billing-details';",
    ].join("\n");
    expect(violations("src/main/x.ts", source)).toEqual([
      "contract:billing",
      "contract:license",
      "contract:referral",
      "contract:credit-media",
      "contract:billing-details",
    ]);
  });

  it("finds a second paid import in a file whose first one is allowed", () => {
    const source = [
      'import { x } from "@openbot/contracts/custom-server-plans";',
      'import { y } from "@openbot/contracts/billing";',
    ].join("\n");
    expect(violations("src/main/central-auth-records.ts", source)).toEqual(["contract:billing"]);
    expect(violations("src/main/central-auth-records.ts", source.split("\n")[0] ?? "")).toEqual([]);
    expect(
      violations(
        "src/main/central-auth-records.ts",
        `${source.split("\n")[0]}\nimport 'x';\nimport { z } from '@openbot/contracts/custom-server-plans';`,
      ),
    ).toEqual(["contract:custom-server-plans"]);
  });

  it("finds the four kept helpers by package subpath and by relative path", () => {
    expect(
      violations("src/renderer/src/a.tsx", 'import { OrderForm } from "@openbot/ui/features/billing/OrderForm";'),
    ).toEqual(["helper:packages/ui/src/features/billing/OrderForm"]);
    expect(
      violations("src/renderer/src/a.tsx", "import { m } from '../../../packages/ui/src/features/billing/money';"),
    ).toEqual(["helper:packages/ui/src/features/billing/money"]);
    expect(
      violations("packages/ui/src/features/servers/a.tsx", 'import { CreditIcon } from "../credits/CreditIcon";'),
    ).toEqual(["helper:packages/ui/src/features/credits/CreditIcon"]);
    expect(
      violations("packages/ui/src/features/credits/a.tsx", "import { MakerLogo } from './MakerLogo.tsx';"),
    ).toEqual(["helper:packages/ui/src/features/credits/MakerLogo"]);
  });

  it("keeps the analytics of the paid features out: no billing, license, plan or upsell event", () => {
    const source = readFileSync(join(root, "src/renderer/src/analytics.ts"), "utf8");
    expect(source).not.toMatch(
      /billing_return_viewed|license_action|hosted_server_plans_action|hosted_server_upsell|sales_contact_clicked|BILLING_PLAN_IDS|license_users/u,
    );
  });
});
