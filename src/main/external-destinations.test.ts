import { readFileSync } from "node:fs";
import { join } from "node:path";
import { E6_HELP_URL, E6_HOME_URL } from "@openbot/contracts/e6-links";
import { EXTERNAL_DESTINATIONS } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { DOWNLOAD_URL } from "./download-url";
import { EXTERNAL_DESTINATION_URLS } from "./external-destinations";
import { parseExternalDestination } from "./ipc/app-inputs";

const THIRD_PARTY_HOSTS = new Set(["opencode.ai", "code.claude.com", "hermes-agent.nousresearch.com", "x.ai"]);

describe("E6's own links", () => {
  it("go to the home page that package.json names, and nowhere else", () => {
    const manifest = readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8");
    expect(JSON.parse(manifest)).toMatchObject({ homepage: E6_HOME_URL });
    expect(E6_HELP_URL).toBe(E6_HOME_URL);
    expect(new URL(E6_HOME_URL).host).toBe("e6code.com");
  });

  it("is the download page of the newer-version recovery too", () => {
    expect(DOWNLOAD_URL).toBe(E6_HOME_URL);
  });
});

describe("the destinations that the window can ask the main process to open", () => {
  it("are the install guides, help, the Grok export, the download page and the macOS permission pane: no community, social or feedback destination", () => {
    expect([...EXTERNAL_DESTINATIONS].sort()).toEqual(
      [
        "agent-setup",
        "claude-install",
        "download",
        "grok-bot-export",
        "guides",
        "hermes-install",
        "mac-screen-recording",
        "opencode-auth",
        "opencode-install",
      ].sort(),
    );
  });

  it("have one address each, and help, setup help and the download page go to E6's home page", () => {
    expect(Object.keys(EXTERNAL_DESTINATION_URLS).sort()).toEqual([...EXTERNAL_DESTINATIONS].sort());
    expect(EXTERNAL_DESTINATION_URLS.guides).toBe(E6_HELP_URL);
    expect(EXTERNAL_DESTINATION_URLS["agent-setup"]).toBe(E6_HELP_URL);
    expect(EXTERNAL_DESTINATION_URLS.download).toBe(E6_HOME_URL);
  });

  it("never open an OpenBot website, repository or community, or a social network", () => {
    for (const [name, address] of Object.entries(EXTERNAL_DESTINATION_URLS)) {
      expect(address, name).not.toMatch(/openbot|nightly-labs|discord|x\.com|twitter|threads|instagram|tiktok/iu);
      const protocol = new URL(address).protocol;
      if (protocol === "https:") {
        const host = new URL(address).host;
        expect(host === "e6code.com" || THIRD_PARTY_HOSTS.has(host), `${name} -> ${host}`).toBe(true);
      }
    }
  });

  it("are the only ones the main process accepts: a removed destination is refused", () => {
    for (const name of EXTERNAL_DESTINATIONS) expect(parseExternalDestination(name)).toBe(name);
    for (const removed of [
      "discord",
      "feedback",
      "message",
      "changelog",
      "report-problem",
      "github",
      "x",
      "threads",
      "instagram",
      "tiktok",
      "facebook",
      "linkedin",
      "reddit",
      "x-post",
      "reddit-post",
      "hosted-server-contact",
    ]) {
      expect(() => parseExternalDestination(removed), removed).toThrow("Unknown external destination.");
    }
  });
});
