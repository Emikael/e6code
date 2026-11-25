import { describe, expect, it } from "vitest";
import { lineAllowedBy, openBotLinkKinds } from "./e6-openbot-links";

/** Every address that the app used to open for OpenBot, as written and in the encoded forms that it was built in. */
const RETIRED = [
  "https://openbot.run",
  "https://openbot.run/terms",
  "https://openbot.run/privacy",
  "https://openbot.run/changelog",
  "https://openbot.run/guides",
  "https://openbot.run/download",
  "https://openbot.run/app",
  "https://openbot.run/join?invite=x",
  "https://openbot.run/plugins/aave",
  "https://api.openbot.run/v1/auth",
  "https://hooks.openbot.run/wf/1",
  "https://launch.openbot.site",
  "https://discord.openbot.run",
  "https://x.com/OpenBot_",
  "https://x.com/norbertbodziony",
  "https://x.com/intent/post?text=Feedback%20for%20OpenBot%20%40norbertbodziony%3A%20",
  "https://x.com/intent/post?text=Feedback for OpenBot @norbertbodziony: ",
  "https://x.com/intent/post?text=Try%20OpenBot%20at%20openbot.run",
  "https://www.threads.com/@openbot.run",
  "https://www.threads.com/intent/post?text=openbot.run",
  "https://www.instagram.com/openbot.run/",
  "https://www.tiktok.com/@openbot.run",
  "https://www.facebook.com/profile.php?id=61595425259628",
  "https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fopenbot.run",
  "https://www.linkedin.com/company/openbot-si/",
  "https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fopenbot%2Erun",
  "https://www.reddit.com/r/OpenBot_/",
  "https://www.reddit.com/r/OpenBot_/submit?type=TEXT&title=x",
  "mailto:hello@openbot.run?subject=Custom%20OpenBot%20setup",
  "mailto:licenses@openbot.run",
  "https://github.com/nightly-labs/openbot",
  "https://github.com/nightly-labs/openbot/releases",
  "https://github.com/nightly-labs/openbot/releases/latest/download/latest.yml",
  "https://github.com/nightly-labs/openbot/issues/new?template=bug.yml",
  "https://github.com/nightly-labs/openbot/blob/main/docs/TROUBLESHOOTING.md#x",
  "https://raw.githubusercontent.com/nightly-labs/openbot/main/scripts/install-server.sh",
  "https://codeload.github.com/nightly-labs/openbot/tar.gz/refs/heads/main",
  "https://api.github.com/repos/nightly-labs/openbot/releases/latest",
  "https://objects.githubusercontent.com/github-production-release-asset-2e65be/1/abc",
  "/skills install nightly-labs/openbot/resources/agent-import/hermes-agent",
  "https%3A%2F%2Fgithub.com%2Fnightly-labs%2Fopenbot",
  "https%253A%252F%252Fopenbot.run",
];

describe("the finder of OpenBot links", () => {
  it.each(RETIRED)("finds %s", (address) => {
    expect(openBotLinkKinds(`const link = "${address}";`)).not.toEqual([]);
  });

  it("finds an OpenBot link in a plain href and in a template string, not only in a constant", () => {
    expect(
      openBotLinkKinds('<a href="https://x.com/intent/post?text=Feedback%20for%20OpenBot%20%40norbertbodziony%3A%20">'),
    ).toEqual(["community"]);
    expect(openBotLinkKinds("`${base}/oauth/x` // see https://openbot.run/docs")).toEqual(["site"]);
  });

  it("names what it found: a site, the upstream repository, a community page", () => {
    expect(openBotLinkKinds("https://openbot.run")).toEqual(["site"]);
    expect(openBotLinkKinds("https://github.com/nightly-labs/openbot")).toEqual(["repository"]);
    expect(openBotLinkKinds("https://discord.openbot.run")).toContain("community");
  });

  it.each([
    "https://e6code.com",
    "https://opencode.ai/docs/",
    "https://code.claude.com/docs",
    "https://x.com/",
    "https://github.com/example/project",
    "https://raw.githubusercontent.com/example/project/main/install.sh",
    "https://discord.com/channels/1/2",
    "https://www.reddit.com/r/programming/",
    "const openbotRun = 1;",
  ])("does not flag %s", (text) => {
    expect(openBotLinkKinds(text)).toEqual([]);
  });
});

describe("percent-decoding of a line", () => {
  it("decodes each valid escape on its own, so a bad one elsewhere on the line does not hide an encoded host", () => {
    expect(openBotLinkKinds("https%3A%2F%2Fopenbot%2Erun/%zz")).toEqual(["site"]);
    expect(openBotLinkKinds("100%zz https%3A%2F%2Fopenbot%2Erun")).toEqual(["site"]);
    expect(openBotLinkKinds("%E0%A4%A https%3A%2F%2Fdiscord%2Eopenbot%2Erun")).toContain("community");
    expect(openBotLinkKinds("%zz%zz %2564iscord.openbot.run")).toContain("community");
  });

  it("still finds nothing in a bad escape that carries no OpenBot link", () => {
    expect(openBotLinkKinds("progress 50%zz done https%3A%2F%2Fe6code%2Ecom")).toEqual([]);
  });
});

describe("an exempt line", () => {
  const allowed = 'OPENBOT_INVITE_ORIGIN = "https://openbot.run"';

  it("is allowed when the only OpenBot link on it is the allowed text", () => {
    expect(lineAllowedBy(`export const ${allowed};`, allowed)).toBe(true);
    expect(lineAllowedBy(`const a = ${allowed}; const b = ${allowed};`, allowed)).toBe(true);
  });

  it("is not allowed when another forbidden URL is added to it, in any form", () => {
    expect(lineAllowedBy(`export const ${allowed}; // https://discord.openbot.run`, allowed)).toBe(false);
    expect(lineAllowedBy(`export const ${allowed}; const x = "https://x.com/OpenBot_";`, allowed)).toBe(false);
    expect(lineAllowedBy(`export const ${allowed}; // https%3A%2F%2Fgithub.com%2Fnightly-labs`, allowed)).toBe(false);
    expect(lineAllowedBy(`export const ${allowed}; // https://hooks.openbot.run/wf`, allowed)).toBe(false);
    expect(lineAllowedBy(`export const ${allowed}; // %zz https%3A%2F%2Fopenbot%2Erun`, allowed)).toBe(false);
  });

  it("is not allowed when the allowed text is not on the line", () => {
    expect(lineAllowedBy("const a = 1;", allowed)).toBe(false);
  });
});
