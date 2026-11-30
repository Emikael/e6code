import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HIDDEN_FEATURES } from "@openbot/contracts/hidden-features";
import { describe, expect, it } from "vitest";
import { runCauseEffect } from "../backend/effect-boundary";
import { githubAppConfig } from "./github-connector-config";
import { GitHubConnectorService } from "./github-connector-service";
import { GitHubConnectorStore } from "./github-connector-store";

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
    expect(services).toMatch(/connectors: \{[^}]*messaging: messaging \?\? undefined,?\s*\},/u);
    const index = read("index.ts");
    expect(index).toMatch(/messagingIpcHandlers\(\{\s*messaging,\s*hiddenFeatures: HIDDEN_FEATURES,/u);
    expect(index).toMatch(/deepLinkRoute\(link, CENTRAL_SERVICES_AVAILABLE, HIDDEN_FEATURES\)/u);
    expect(index).not.toMatch(/built\.messaging\.resume/u);
  });
});

const OTHER_APP = { OPENBOT_GITHUB_CLIENT_ID: "Iv1abcdef", OPENBOT_GITHUB_APP_SLUG: "another-app" };

describe("the GitHub connector in this build (HIDE-1, github-connector)", () => {
  it("has no GitHub App, also when the environment names another one, until the entry is flipped", () => {
    expect(githubAppConfig({})).toBeNull();
    expect(githubAppConfig(OTHER_APP)).toBeNull();
    const flipped = { ...HIDDEN_FEATURES, "github-connector": false };
    expect(githubAppConfig({}, flipped)).toEqual({ clientId: "Iv23lik5pzHz70cb0RUL", slug: "openbotgit" });
    expect(githubAppConfig(OTHER_APP, flipped)).toEqual({ clientId: "Iv1abcdef", slug: "another-app" });
  });

  it("with a stored sign-in: removes the token files, keeps the sign-in and gives agents nothing", async () => {
    const directory = mkdtempSync(join(tmpdir(), "openbot-hidden-github-"));
    try {
      const cipher = { encrypt: (text: string) => Buffer.from(text), decrypt: (data: Buffer) => data.toString() };
      const file = join(directory, "github-connector.json");
      await runCauseEffect(
        new GitHubConnectorStore(file, cipher).write({
          accessToken: "example-access-token",
          accessTokenExpiresAt: null,
          refreshToken: null,
          refreshTokenExpiresAt: null,
          login: "example-user",
          userId: 1,
          avatarUrl: null,
        }),
      );
      const stored = readFileSync(file, "utf8");
      const toolDirectory = join(directory, "tools");
      mkdirSync(join(toolDirectory, "gh"), { recursive: true });
      writeFileSync(join(toolDirectory, "gh", "hosts.yml"), "oauth_token: example-access-token\n");
      const calls: string[] = [];
      const service = new GitHubConnectorService({
        app: githubAppConfig({}),
        store: new GitHubConnectorStore(file, cipher),
        toolDirectory,
        apiUrl: null,
        openExternal: async (url) => void calls.push(url),
        fetch: async (url) => {
          calls.push(String(url));
          throw new Error("No request is expected.");
        },
      });
      await runCauseEffect(service.load());
      expect(existsSync(toolDirectory)).toBe(false);
      expect(readFileSync(file, "utf8")).toBe(stored);
      expect(service.status()).toMatchObject({ available: false, state: "disconnected" });
      expect(service.pages()).toEqual({ installUrl: null, revokeUrl: null });
      expect(service.agentEnvironment({})).toEqual({});
      expect(service.mcpServer()).toBeNull();
      await runCauseEffect(service.openInstall());
      expect(await runCauseEffect(service.accessToken())).toBeNull();
      expect(await runCauseEffect(service.mcpAuthorization())).toBeNull();
      expect(await runCauseEffect(service.repositoryTokens("example/repo"))).toBeNull();
      await runCauseEffect(service.dispose());
      expect(calls).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("is handed the table, and serves no connector route and no workflow GitHub while hidden", () => {
    const services = read("application-services.ts");
    expect(services).toMatch(/app: githubAppConfig\(process\.env, hiddenFeatures\),/u);
    expect(services).toMatch(/githubApp: \(\) => githubAppConfig\(process\.env, hiddenFeatures\)\?\.slug \?\? null,/u);
    expect(services).toMatch(
      /connectors: \{\s*github: isHidden\("github-connector", hiddenFeatures\) \? undefined : githubConnector,/u,
    );
    expect(services).toMatch(/github: isHidden\("github-connector", hiddenFeatures\) \? undefined : workflowGitHub,/u);
    expect(read("index.ts")).toMatch(/githubConnectorIpcHandlers\(\{[^}]*hiddenFeatures: HIDDEN_FEATURES,[^}]*\}\)/u);
  });
});
