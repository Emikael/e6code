import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8");

describe("how the HIDE-1 table reaches the services of the desktop app (source guard, supporting the behaviour tests)", () => {
  it("is one object, taken from the contracts once in index.ts and handed to the factories", () => {
    const index = read("index.ts");
    expect(index).toMatch(/import \{ HIDDEN_FEATURES \} from "@openbot\/contracts\/hidden-features"/u);
    expect(index).toMatch(/createApplicationServices\(\{\s*hiddenFeatures: HIDDEN_FEATURES,/u);
    expect(index).toMatch(/hostedSiteIpcHandlers\(\{\s*hiddenFeatures: HIDDEN_FEATURES,/u);
  });

  it("serves no hosted-sites route and advertises no capability while the feature is hidden", () => {
    const services = read("application-services.ts");
    expect(services).toMatch(/hostedSites: isHidden\("hosted-sites", hiddenFeatures\) \? undefined : hostedSites,/u);
  });

  it("keeps the site skill out of the workspaces while the feature is hidden", () => {
    const services = read("application-services.ts");
    expect(services).toMatch(
      /new ManagedSkillService\(\s*app\.isPackaged[\s\S]*?"openbot-site-hosting"[\s\S]*?isHidden\("hosted-sites", hiddenFeatures\),\s*\)/u,
    );
  });

  it("starts the CRM only through startCrm, with the table, and serves it only when it started", () => {
    const services = read("application-services.ts");
    expect(services).toMatch(/const crm = await startCrm\(\{\s*hiddenFeatures,/u);
    expect(services).not.toMatch(
      /createCrmPreferenceStore\(join\(app\.getPath\("userData"\), CRM_PREFERENCE_FILE\)\);\s*\n\s*const/u,
    );
    expect(services).not.toMatch(/^\s*crmPreference\.load\(\),$/mu);
    expect(services).toMatch(/\.\.\.\(crm === null \? \{\} : \{ crm \}\),/u);
    expect(services).toMatch(/if \(crm !== null\) \{\s*teardown\.push\(TEARDOWN_ORDER\.crm/u);
  });

  it("hands the table to the crm IPC handlers", () => {
    expect(read("index.ts")).toMatch(/crmIpcHandlers\(\{ crm, remoteServers, hiddenFeatures: HIDDEN_FEATURES \}\)/u);
  });

  it("takes a hidden capability out of every list that the web client reads from its host", () => {
    const runtime = readFileSync(
      join(import.meta.dirname, "../renderer/src/features/web-client/web-runtime.ts"),
      "utf8",
    );
    const connections = readFileSync(
      join(import.meta.dirname, "../renderer/src/features/web-client/web-host-connections.ts"),
      "utf8",
    );
    expect(runtime).toMatch(/capabilities = withoutHiddenCapabilities\(support\.capabilities\)/u);
    expect(connections).toMatch(/entry\.capabilities = withoutHiddenCapabilities\(support\.capabilities\)/u);
  });

  it("starts the Link account only through startLinkAccount, hands the table to the Vault and the IPC group", () => {
    const services = read("application-services.ts");
    expect(services).toMatch(/const linkAccount = await startLinkAccount\(\{\s*hiddenFeatures,/u);
    expect(services).not.toMatch(/linkAccount\.load\(\)/u);
    expect(services).toMatch(/new VaultService\(\{[^}]*hiddenFeatures,/u);
    expect(services).toMatch(/if \(linkAccount !== null\) \{\s*teardown\.push\(TEARDOWN_ORDER\.linkAccount/u);
    expect(read("index.ts")).toMatch(/linkAccountIpcHandlers\(\{ linkAccount, hiddenFeatures: HIDDEN_FEATURES \}\)/u);
    expect(read("index.ts")).toMatch(/vaultIpcHandlers\(\{\s*vault,\s*hiddenFeatures: HIDDEN_FEATURES,/u);
  });

  it("starts the chat bridges apart from the Signal ingress, only through startChatBridges, and passes the table on", () => {
    const services = read("application-services.ts");
    expect(services).toMatch(/const signalIngress = createSignalIngress\(\{/u);
    expect(services).toMatch(/const messaging = await startChatBridges\(\{\s*hiddenFeatures,/u);
    expect(services).not.toMatch(/createMessagingServices\(\{[^}]*\}\);\s*\n\s*githubConnector/u);
    expect(services).toMatch(/chatBridgesHidden: isHidden\("chat-bridges", hiddenFeatures\),/u);
    expect(services).toMatch(/createRoutineResults\(\{\s*hidden: isHidden\("chat-bridges", hiddenFeatures\),/u);
    expect(services).toMatch(/connectors: \{ github: githubConnector, messaging: messaging \?\? undefined \},/u);
    const index = read("index.ts");
    expect(index).toMatch(/messagingIpcHandlers\(\{\s*messaging,\s*hiddenFeatures: HIDDEN_FEATURES,/u);
    expect(index).toMatch(/deepLinkRoute\(link, CENTRAL_SERVICES_AVAILABLE, HIDDEN_FEATURES\)/u);
    expect(index).not.toMatch(/built\.messaging\.resume/u);
  });
});
