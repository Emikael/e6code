import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type WorkflowGraph, type WorkflowNode } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";

const OUT = resolve(import.meta.dirname, "../.openbot-build/workflow-webhook-e2e");
const root = await mkdtemp(join(tmpdir(), "openbot-workflow-webhook-"));
const userData = join(root, "user-data");
const home = join(root, "home");
process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
mkdirSync(home, { recursive: true });

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { WorkflowGitHubStore } = await import("../src/backend/workflows/workflow-github-store");
const { WorkflowRunStore } = await import("../src/backend/workflows/workflow-run-store");
const { WorkflowStore } = await import("../src/backend/workflows/workflow-store");
const { workflowScheduleDueAt } = await import("../src/backend/workflows/workflow-triggers");
const { createWorkflows } = await import("../src/backend/workflows/workflows");
const { HostEventsService } = await import("../src/main/host-events-service");
const { signWebhookBody } = await import("../src/main/webhook-security");

const RELAY_ORIGIN = "https://signal.example.test";
const DATA_MARKER = "order-7f3a";

interface Report {
  checks: string[];
  statuses?: Record<string, number>;
  revoked?: string[];
  passed: boolean;
  failure?: string;
}

const report: Report = { checks: [], passed: false };
const check = (name: string, ok: boolean, detail?: unknown) => {
  assert.ok(ok, `${name}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
  report.checks.push(name);
};

const unused = () => Effect.die(new Error("Not used by this check."));
const browser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};

const trigger = (type: "webhook" | "manual"): WorkflowNode => ({
  id: "trigger",
  kind: "trigger",
  at: { x: 0, y: 0 },
  fields: { trigger: type },
});
const graphOf = (type: "webhook" | "manual", step: "notify" | "approval"): WorkflowGraph => ({
  nodes: [
    trigger(type),
    step === "notify"
      ? { id: "step", kind: "output", at: { x: 300, y: 0 }, fields: { target: "notify" } }
      : { id: "step", kind: "approval", at: { x: 300, y: 0 }, fields: { question: "Go on?" } },
  ],
  edges: [{ id: "edge", from: "trigger", to: "step", type: "text" }],
  strokes: [],
});

const database = new OpenBotDatabase(userData);
const store = new AgentStore(userData, home, database);
const mailbox = new MailboxStore(userData, store.sharedRoot, store.database);
const agents = new AgentService({ store, mailbox, browser, preferredProvider: "codex", offProviders: AGENT_PROVIDERS });
const workflowStore = new WorkflowStore({ database, nextDueAt: workflowScheduleDueAt(() => "UTC") });
const changedWorkflows: string[] = [];
const revoked: string[] = [];
let closeWorkflows: (() => Promise<void>) | null = null;

try {
  await runCauseEffect(agents.initialize());
  const workflows = await Effect.runPromise(
    createWorkflows({
      store: workflowStore,
      runs: new WorkflowRunStore({ database }),
      github: new WorkflowGitHubStore({ database }),
      githubApp: () => null,
      delivery: () => null,
      turnAnswer: () => null,
      sendHandoff: () => Effect.fail({ cause: new Error("No agent step runs in this test.") }),
      stopDelivery: () => Effect.void,
      generateText: () => Effect.fail({ message: "No model step runs in this test." }),
      notify: () => {},
      connectionOn: () => false,
      post: () => Effect.die(new Error("No output posts in this test.")),
      changed: () => {},
      rearm: () => {},
      timezone: () => "UTC",
    }),
  );
  closeWorkflows = () => Effect.runPromise(workflows.close());
  const events = new HostEventsService({
    routines: agents.routineRecords,
    workflows: {
      receive: (delivery) => workflows.receiveWebhook(delivery),
      changed: (workflowId) => changedWorkflows.push(workflowId),
    },
    cipher: {
      encrypt: (value) => Buffer.from(`sealed:${Buffer.from(value).toString("base64")}`),
      decrypt: (value) => Buffer.from(value.toString().slice("sealed:".length), "base64").toString(),
    },
    relay: {
      connected: () => true,
      setEnabled: () => {},
      setAccountActive: () => {},
      refresh: () => {},
      ensureHost: () => Effect.void,
      registerRoute: (routeId) => Effect.succeed(`${RELAY_ORIGIN}/v1/webhooks/${routeId}`),
      revokeRoute: (routeId) => Effect.sync(() => void revoked.push(routeId)),
    },
    accountPrincipal: () => "account-1",
  });

  const deliver = (
    routeId: string,
    secret: string,
    deliveryId: string,
    data: Readonly<Record<string, string>> = { order: DATA_MARKER },
  ) => {
    const body = new TextEncoder().encode(JSON.stringify({ type: "order.paid", data }));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signWebhookBody(secret, timestamp, deliveryId, body);
    return Effect.runPromise(events.receive({ routeId, deliveryId, timestamp, signature, body }));
  };
  const runsOf = async (workflowId: string) => (await runCauseEffect(workflows.runs({ workflowId, limit: 50 }))).runs;
  const statuses: Record<string, number> = {};

  const orders = await runCauseEffect(workflows.create({ title: "Paid orders" }));
  const ordersId = orders.summary.id;
  const refused = await Effect.runPromise(
    Effect.result(events.rotateWorkflowSecret({ workflowId: ordersId, nodeId: "trigger" })),
  );
  check("a node that is not a webhook trigger gets no secret", refused._tag === "Failure");
  // T7: a webhook trigger needs OpenBot's online services, which this build does not use. The save and the secret are
  // refused with these texts (the script's own literals), and no trigger, address, secret or route is stored.
  const TRIGGER_REFUSAL =
    "A webhook trigger is not available in this build: it needs OpenBot’s online services, which this build does not use. Use a schedule or a manual trigger.";
  const failureText = (operation: Promise<unknown>) =>
    operation.then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
  const rows = (table: string) =>
    Number(database.connection.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count);

  const savedText = await failureText(
    runCauseEffect(
      workflows.saveGraph({ workflowId: ordersId, baseRevision: orders.revision, graph: graphOf("webhook", "notify") }),
    ),
  );
  check("saving a webhook trigger is refused as needing the online services", savedText === TRIGGER_REFUSAL, savedText);
  const afterRefusal = await runCauseEffect(workflows.get(ordersId));
  check(
    "the refused save changed nothing",
    afterRefusal.revision === orders.revision && afterRefusal.triggers.length === 0,
    afterRefusal.triggers,
  );
  const secretText = await failureText(
    runCauseEffect(events.rotateWorkflowSecret({ workflowId: ordersId, nodeId: "trigger" })),
  );
  check("a secret for a webhook trigger is refused", secretText !== null, secretText);
  check(
    "no webhook address, secret or route is stored",
    rows("workflow_trigger_webhooks") === 0 &&
      agents.routineRecords.routes.list().length === 0 &&
      changedWorkflows.length === 0 &&
      revoked.length === 0,
  );

  statuses.unknownRoute = (await deliver(randomUUID(), "whsec_unused", "delivery-1")).status;
  check(
    "a request to any address is refused and starts no run",
    statuses.unknownRoute === 404 && (await runsOf(ordersId)).length === 0 && rows("workflow_webhook_receipts") === 0,
    statuses,
  );

  // The schedule and manual triggers of the same host keep working.
  const manual = await runCauseEffect(
    workflows.saveGraph({ workflowId: ordersId, baseRevision: orders.revision, graph: graphOf("manual", "notify") }),
  );
  check("a manual trigger still saves", manual.ok === true);

  report.statuses = statuses;
  report.revoked = [...revoked];
  report.passed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  try {
    if (closeWorkflows) await closeWorkflows();
    await runCauseEffect(agents.stop()).catch(() => {});
    database.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  mkdirSync(OUT, { recursive: true });
  const artifact = join(OUT, "report.json");
  writeFileSync(artifact, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${artifact}\n`);
  if (report.failure) process.stderr.write(`${report.failure}\n`);
}
