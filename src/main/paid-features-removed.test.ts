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

const PAID_CONTRACTS =
  "billing|billing-details|credits|credit-media|license|referral|custom-server-plans|promotion-code";
/** The four UI helpers that only apps/auth-api still renders: no client may import them. */
const KEPT_HELPERS: string[] = [
  "packages/ui/src/features/billing/OrderForm",
  "packages/ui/src/features/billing/money",
  "packages/ui/src/features/credits/CreditIcon",
  "packages/ui/src/features/credits/MakerLogo",
];
const KEPT_HELPER_SET: ReadonlySet<string> = new Set(KEPT_HELPERS);

interface ImportedName {
  readonly name: string;
  readonly typeOnly: boolean;
}

/** What a client may still import of a paid contract: stored data of a saved server, and a disk size. */
interface Exception {
  readonly module: string;
  readonly names: readonly ImportedName[];
}

const value = (name: string): ImportedName => ({ name, typeOnly: false });
const type = (name: string): ImportedName => ({ name, typeOnly: true });
const SERVER_PLAN: Exception = {
  module: "custom-server-plans",
  names: [type("CustomServerPlan"), value("optionalCustomServerPayment")],
};
/** Each exception is one import statement: the file, the module, the exact names and whether each is type-only. */
const EXCEPTIONS: ReadonlyMap<string, readonly Exception[]> = new Map([
  ["src/main/hosted-server-bootstrap.ts", [{ module: "billing", names: [value("serverStorageGb")] }]],
  ["src/main/central-auth-records.ts", [SERVER_PLAN]],
  ["src/main/remote-server-stored-shape.ts", [SERVER_PLAN]],
  ["src/preload/team-decoding.ts", [{ module: "custom-server-plans", names: [value("parseCustomServerPlan")] }]],
  ["packages/team-client/src/remote-directory.ts", [SERVER_PLAN]],
]);

/** One import, require, re-export or dynamic import of a source. */
export interface ModuleRef {
  readonly specifier: string;
  readonly form: "import" | "export" | "dynamic" | "require";
  readonly typeOnly: boolean;
  readonly defaultName: string | null;
  readonly namespace: boolean;
  readonly star: boolean;
  readonly names: readonly ImportedName[];
}

const CLAUSE = String.raw`(?:\*(?:\s+as\s+[\w$]+)?|[\w$]+(?:\s*,\s*(?:\*\s+as\s+[\w$]+|\{[^}]*\}))?|\{[^}]*\})`;
const STATIC = new RegExp(
  String.raw`\b(import|export)\s+(type\s+)?(${CLAUSE})\s*from\s*(["'\x60])([^"'\x60\n]+)\4`,
  "gu",
);
const SIDE_EFFECT = /\bimport\s*(["'`])([^"'`\n]+)\1/gu;
const DYNAMIC = /\bimport\s*\(\s*(["'`])([^"'`\n]+)\1/gu;
const REQUIRE = /\brequire\s*\(\s*(["'`])([^"'`\n]+)\1/gu;

function namesOf(braces: string, typeOnly: boolean): ImportedName[] {
  return braces
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => {
      const inline = /^type\s+(?=[\w$])/u.test(part);
      const imported = part.replace(/^type\s+/u, "").split(/\s+as\s+/u)[0] ?? part;
      return { name: imported.trim(), typeOnly: typeOnly || inline };
    });
}

/** Every module reference of a source, in order, in either quote style (a template string too). */
export function moduleRefs(source: string): ModuleRef[] {
  const refs: { at: number; ref: ModuleRef }[] = [];
  for (const match of source.matchAll(STATIC)) {
    const form = match[1] === "export" ? "export" : "import";
    const typeOnly = match[2] !== undefined;
    const clause = (match[3] ?? "").trim();
    const braces = /\{([^}]*)\}/u.exec(clause)?.[1];
    const lead = /^([\w$]+)/u.exec(clause)?.[1] ?? null;
    refs.push({
      at: match.index ?? 0,
      ref: {
        specifier: match[5] ?? "",
        form,
        typeOnly,
        defaultName: lead,
        namespace: /\*\s+as\s/u.test(clause),
        star: clause.startsWith("*"),
        names: braces === undefined ? [] : namesOf(braces, typeOnly),
      },
    });
  }
  const plain = (pattern: RegExp, form: ModuleRef["form"]) => {
    for (const match of source.matchAll(pattern)) {
      refs.push({
        at: match.index ?? 0,
        ref: {
          specifier: match[2] ?? "",
          form,
          typeOnly: false,
          defaultName: null,
          namespace: false,
          star: false,
          names: [],
        },
      });
    }
  };
  plain(SIDE_EFFECT, "import");
  plain(DYNAMIC, "dynamic");
  plain(REQUIRE, "require");
  return refs.sort((left, right) => left.at - right.at).map((entry) => entry.ref);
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

const CONTRACT = new RegExp(`(?:^@openbot/contracts|(?:^|/)contracts)(?:/src)?/(${PAID_CONTRACTS})(?:\\.ts)?$`, "u");

/** What is wrong with a reference to a paid contract that an exception covers; empty when it is exactly the exception. */
function defects(ref: ModuleRef, allowed: Exception): string[] {
  const found: string[] = [];
  if (ref.form !== "import") found.push(ref.form === "export" ? "re-export" : ref.form);
  if (ref.star) found.push("star");
  if (ref.namespace) found.push("namespace");
  if (ref.defaultName !== null) found.push("default");
  for (const name of ref.names) {
    const expected = allowed.names.find((candidate) => candidate.name === name.name);
    if (expected === undefined) found.push(`extra-name:${name.name}`);
    else if (expected.typeOnly && !name.typeOnly) found.push(`type-to-value:${name.name}`);
  }
  return found;
}

/** Which paid contract or kept helper a file reaches, one entry per offending reference. */
export function violations(file: string, source: string): string[] {
  const own = file.replace(/\.tsx?$/u, "");
  if (KEPT_HELPER_SET.has(own)) return [];
  const budget = [...(EXCEPTIONS.get(file) ?? [])];
  return moduleRefs(source).flatMap((ref) => {
    const contract = CONTRACT.exec(ref.specifier)?.[1];
    if (contract) {
      const at = budget.findIndex((entry) => entry.module === contract);
      if (at === -1) return [`contract:${contract}`];
      const [entry] = budget.splice(at, 1);
      const problems = entry ? defects(ref, entry) : [];
      return problems.length === 0 ? [] : [`contract:${contract} ${problems.join(" ")}`];
    }
    const path = target(file, ref.specifier)?.replace(/\.(?:tsx?|jsx?)$/u, "") ?? null;
    return path && KEPT_HELPER_SET.has(path) ? [`helper:${path}`] : [];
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

  const PLANS =
    'import { type CustomServerPlan, optionalCustomServerPayment } from "@openbot/contracts/custom-server-plans";';
  const BOOTSTRAP = "src/main/hosted-server-bootstrap.ts";
  const RECORDS = "src/main/central-auth-records.ts";

  it("lets each exception through only as the exact import it lists", () => {
    expect(violations(RECORDS, PLANS)).toEqual([]);
    expect(violations(BOOTSTRAP, 'import { serverStorageGb } from "@openbot/contracts/billing";')).toEqual([]);
    expect(
      violations(
        RECORDS,
        "import { optionalCustomServerPayment, type CustomServerPlan } from '@openbot/contracts/custom-server-plans';",
      ),
    ).toEqual([]);
  });

  it("finds a second paid import in a file whose first one is allowed", () => {
    const second = 'import { y } from "@openbot/contracts/billing";';
    expect(violations(RECORDS, `${PLANS}\n${second}`)).toEqual(["contract:billing"]);
    expect(violations(RECORDS, `${PLANS}\nimport 'x';\n${PLANS}`)).toEqual(["contract:custom-server-plans"]);
  });

  it("finds a widened import of an exception", () => {
    expect(
      violations(BOOTSTRAP, 'import { serverStorageGb, BILLING_PLAN_IDS } from "@openbot/contracts/billing";'),
    ).toEqual(["contract:billing extra-name:BILLING_PLAN_IDS"]);
    expect(violations(BOOTSTRAP, 'import { storageGbFor } from "@openbot/contracts/billing";')).toEqual([
      "contract:billing extra-name:storageGbFor",
    ]);
  });

  it("finds export *, a namespace import, a default import and a re-export in an exception file", () => {
    expect(violations(BOOTSTRAP, 'export * from "@openbot/contracts/billing";')).toEqual([
      "contract:billing re-export star",
    ]);
    expect(violations(BOOTSTRAP, 'import * as billing from "@openbot/contracts/billing";')).toEqual([
      "contract:billing star namespace",
    ]);
    expect(violations(BOOTSTRAP, 'import billing from "@openbot/contracts/billing";')).toEqual([
      "contract:billing default",
    ]);
    expect(violations(BOOTSTRAP, 'export { serverStorageGb } from "@openbot/contracts/billing";')).toEqual([
      "contract:billing re-export",
    ]);
    expect(violations(BOOTSTRAP, 'export type { serverStorageGb } from "@openbot/contracts/billing";')).toEqual([
      "contract:billing re-export",
    ]);
  });

  it("finds a type-only import of an exception turned into a value import", () => {
    expect(
      violations(
        RECORDS,
        'import { CustomServerPlan, optionalCustomServerPayment } from "@openbot/contracts/custom-server-plans";',
      ),
    ).toEqual(["contract:custom-server-plans type-to-value:CustomServerPlan"]);
    expect(
      violations(
        RECORDS,
        'import type { CustomServerPlan, optionalCustomServerPayment } from "@openbot/contracts/custom-server-plans";',
      ),
    ).toEqual([]);
  });

  it("finds a dynamic import or require of an exception's contract", () => {
    expect(violations(BOOTSTRAP, "const m = await import('@openbot/contracts/billing');")).toEqual([
      "contract:billing dynamic",
    ]);
    expect(violations(BOOTSTRAP, 'const m = require("@openbot/contracts/billing");')).toEqual([
      "contract:billing require",
    ]);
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
