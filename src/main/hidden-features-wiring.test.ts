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
});
