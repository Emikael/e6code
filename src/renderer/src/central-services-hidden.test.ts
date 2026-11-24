import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8");

describe("entries that are hidden while central services are off", () => {
  it("the server rail", () => {
    expect(read("layout.tsx")).toMatch(/!centralServicesOff\(platform\.appInfo\(\)\) &&/u);
  });

  it("the server menu, credits button, mobile card and upgrade card of the sidebar and rail", () => {
    const rail = read("features/window/WorkspacePageRail.tsx");
    expect(rail).toMatch(/<Show when=\{platform\.appInfo\(\) && !centralOff\(\)\}>\s+<ServerMenu/u);
    expect(rail).toMatch(/onCredits=\{centralOff\(\) \? undefined : creditsRailAction\(\)\}/u);
    const sidebar = read("features/sidebar/WorkspaceSidebar.tsx");
    expect(sidebar).toMatch(
      /platform\.appInfo\(\) && centralOff\(\)\s+\? serverActions\.localMenu\(\)\s+: platform\.appInfo\(\)\s+\? \{\s+servers:/u,
    );
    expect(rail).toMatch(/when=\{platform\.appInfo\(\) && centralOff\(\)\}[\s\S]*serverActions\.localMenu\(\)/u);
    expect(sidebar).toMatch(
      /!centralOff\(\) &&\s+!platform\.landingPreview &&\s+!alertCards\.shown\(\) &&\s+!mobileAppDismissed\(\)/u,
    );
    expect(sidebar).toMatch(/\(centralOff\(\) \|\| mobileAppDismissed\(\)\)/u);
    expect(sidebar).toMatch(/<Show when=\{!centralOff\(\)\}>\s+<ServerUpgradeOffer/u);
  });

  it("the personal settings link, the remote desktop button and the remote sessions row", () => {
    expect(read("features/window/SettingsPage.tsx")).toMatch(
      /<Show when=\{!centralOff\(\)\}>\s+<PersonalSettingsLink/u,
    );
    expect(read("features/conversation/ConversationHeader.tsx")).toMatch(
      /!centralOff\(\) && props\.remoteDesktopEnabled/u,
    );
    expect(read("features/settings/SettingsGeneralTab.tsx")).toMatch(
      /<Show when=\{props\.accountSettingsShown !== false\}>\s+<SwitchField\s+data-settings-row="settings\.keepRemoteSessions\.title"/u,
    );
  });

  it("the server settings sections for people, remote desktop and sites (instance transfer stays: local file only)", () => {
    const source = read("features/servers/ServerSettingsModal.tsx");
    expect(source).toMatch(/new Set\(\[\s*"members",\s*"roles",\s*"audit",\s*"desktop",\s*"sites",?\s*\]\)/u);
    expect(source).toMatch(/props\.centralServicesUnavailable === true && CENTRAL_ONLY_SECTIONS\.has\(value\)/u);
    expect(read("WorkspaceOverlays.tsx")).toContain("centralServicesUnavailable={centralOff()}");
  });

  it("the people entry of the command palette", () => {
    expect(read("global-search-sources.ts")).toMatch(/\.\.\.\(centralServicesOff\(platform\.appInfo\(\)\)\s+\? \[\]/u);
  });

  it("agent publish and sharing, and the shared-agent install overlay (source guard, supporting evidence)", () => {
    expect(read("features/conversation/ConversationPanels.tsx")).toMatch(
      /const canPublish = \(\) =>\s+!centralOff\(\) &&/u,
    );
    const overlays = read("WorkspaceOverlays.tsx");
    const body = overlays.slice(overlays.indexOf("export function WorkspaceOverlays"));
    expect(body).toMatch(/<Show when=\{!centralOff\(\)\}>\s+<SharedAgentInstall \/>/u);
  });
});
