import { describe, expect, it } from "vitest";
import {
  appendixMarkdown,
  classifyLine,
  decisionFor,
  type ExtraSite,
  hostKeysOf,
  hostSurface,
  literalHostKeys,
  type NamedReference,
  readSources,
  resolveReferences,
  scanHosts,
} from "./e6-upstream-hosts";

const file = (path: string, text: string) => ({ path, text });

describe("hostKeysOf", () => {
  it("finds hosts in URLs and the bare names of OpenBot's domains, and skips placeholders and addresses", () => {
    expect(
      hostKeysOf('const a = "https://API.Example-Vendor.com/v1"; // staging.openbot.run and hello@openbot.run'),
    ).toEqual(["api.example-vendor.com", "staging.openbot.run", "openbot.run"]);
    for (const line of [
      "https://example.com/a",
      "http://127.0.0.1:3100/x",
      "http://localhost:5173",
      "https://shop.example.test/a",
      "http://192.168.0.147:3101/v1",
      "git config github.com.helper",
      "ws://host/path",
    ]) {
      expect(hostKeysOf(line)).toEqual([]);
    }
  });

  it("skips a name that is not a valid host, such as an empty label", () => {
    expect(hostKeysOf("https://a..vendor-x.com/p https://ok.vendor-x.com/p")).toEqual(["ok.vendor-x.com"]);
  });

  it("lists a nightly-labs path apart from the same host without it", () => {
    expect(hostKeysOf("https://github.com/nightly-labs/openbot/issues")).toEqual(["github.com/nightly-labs"]);
    expect(hostKeysOf("https://github.com/openai/codex")).toEqual(["github.com"]);
    expect(hostKeysOf("image: ghcr.io/nightly-labs/openbot:latest")).toEqual(["ghcr.io/nightly-labs"]);
    expect(hostKeysOf("owner: nightly-labs")).toEqual(["github.com/nightly-labs"]);
  });
});

describe("percent-escapes in the text", () => {
  it("reads %2F as a slash, so no host starts with a hex prefix", () => {
    expect(hostKeysOf("openbot://mobile-connect?api=https%3A%2F%2Fapi.openbot.run&ticket=abc")).toEqual([
      "api.openbot.run",
    ]);
    expect(hostKeysOf("link %2Fapi.openbot.run and %2fstory-host.openbot.run")).toEqual([
      "api.openbot.run",
      "story-host.openbot.run",
    ]);
    expect(hostKeysOf("https%3A%2F%2Fstudio-mac-k7m4q2pz-host.openbot.run%2Fpath")).toEqual([
      "studio-mac-k7m4q2pz-host.openbot.run",
    ]);
  });

  it("leaves a broken escape alone", () => {
    expect(hostKeysOf("https://a.vendor-x.com/%E0%A4%A path")).toEqual(["a.vendor-x.com"]);
  });

  it("gives no row whose host starts with a hex prefix that only a %XX escape explains, in this repository", () => {
    const hosts = scanHosts(readSources(new URL("..", import.meta.url).pathname)).map((host) => host.host);
    expect(hosts.filter((host) => /^(?:2f|3a|3f|23|26|3d)[a-z]/u.test(host) && host.endsWith("openbot.run"))).toEqual(
      [],
    );
  });
});

describe("hostname string literals", () => {
  it("finds a host that the code builds from a plain string", () => {
    expect(literalHostKeys('const CDN_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);')).toEqual([
      "cdn.discordapp.com",
      "media.discordapp.net",
    ]);
    expect(literalHostKeys("const host = 'mmg.whatsapp.net:443';")).toEqual(["mmg.whatsapp.net"]);
    expect(hostKeysOf('const a = "cdn.discordapp.com/attachments";', { literals: true })).toEqual([
      "cdn.discordapp.com",
    ]);
  });

  it("is off unless asked, and skips placeholders, reverse-domain ids, message keys and file names", () => {
    expect(hostKeysOf('const a = "cdn.discordapp.com";')).toEqual([]);
    for (const line of [
      'const id = "com.e6tools.e6code2.dev";',
      'const key = "mobile.server.routines.today";',
      'const key = "agent.error.run";',
      'const file = "install.sh";',
      'const file = "icon.png";',
      'const host = "example.com";',
      'const text = "Visit cdn.discordapp.com today";',
      "const version = '1.2.3';",
    ]) {
      expect(literalHostKeys(line)).toEqual([]);
    }
  });
});

describe("classifyLine", () => {
  const classify = (path: string, line: string, text = line) => {
    const surface = hostSurface(path);
    if (surface === null) throw new Error(`${path} is excluded`);
    return classifyLine(path, surface, line, text, hostKeysOf(line));
  };

  it("tells a request from a link, documentation, a test and mobile", () => {
    expect(
      classify(
        "src/main/fetcher.ts",
        'const U = "https://vendor.test2.com/x";',
        'await fetch(U); const U = "https://vendor.test2.com/x";',
      ),
    ).toBe("request made by the app");
    expect(classify("src/main/links.ts", 'const U = "https://vendor.example-docs.com/help";')).toBe(
      "link the user clicks",
    );
    expect(classify("README.md", "see https://vendor.example-docs.com")).toBe("documentation");
    expect(classify("src/renderer/stories/A.stories.tsx", "https://vendor.example-docs.com")).toBe("test");
    expect(classify("scripts/provider-e2e.ts", "https://vendor.example-docs.com")).toBe("test");
    expect(classify("apps/mobile/src/a.ts", "https://vendor.example-docs.com")).toBe("mobile");
    expect(classify("scripts/deploy.ts", "https://vendor.example-docs.com")).toBe("tooling or service");
  });

  it("treats a service-group host and the lock files as requests even in a file with no fetch", () => {
    expect(classify("packages/contracts/src/invite-links.ts", 'export const ORIGIN = "https://api.openbot.run";')).toBe(
      "request made by the app",
    );
    expect(classify("native-runtime.lock.json", '"url": "https://vendor.example-docs.com/a.tgz"')).toBe(
      "request made by the app",
    );
    expect(classify("electron-builder.yml", "  owner: nightly-labs")).toBe("request made by the app");
  });

  it("reads a plugin catalog line by its key", () => {
    expect(
      classify("resources/plugin-catalog/a/1.0.0.json", '"iconUrl": "https://vendor.example-docs.com/i.png"'),
    ).toBe("request made by the app");
    expect(
      classify("resources/plugin-catalog/a/1.0.0.json", '"privacyPolicyUrl": "https://vendor.example-docs.com/p"'),
    ).toBe("link the user clicks");
  });
});

describe("decisionFor", () => {
  it("follows the groups, OpenBot's own domains and the mobile rule", () => {
    expect(decisionFor("analytics.openbot.run", ["request made by the app"])).toBe("cut");
    expect(decisionFor("api.openbot.run", ["request made by the app"])).toBe("repoint to E6");
    expect(decisionFor("something.openbot.run", ["documentation"])).toBe("repoint to E6");
    expect(decisionFor("something.openbot.run", ["mobile"])).toBe("repoint in the mobile phase");
    expect(decisionFor("vendor.example-docs.com", ["link the user clicks"])).toBe("keep as third-party vendor");
    expect(decisionFor("github.com/nightly-labs", ["request made by the app"])).toBe("repoint to E6");
    expect(decisionFor("e6code.com", ["documentation"])).toBe("already E6's own");
  });
});

describe("scanHosts and the appendix", () => {
  const files = [
    file("src/main/a.ts", 'await fetch("https://api.vendor-a.com/x");\nconst h = "https://vendor-b.com/help";'),
    file("src/main/b.ts", 'await fetch("https://api.vendor-a.com/y");'),
    file("src/renderer/stories/S.stories.tsx", "staging.openbot.run"),
    file("src/main/installer.ts", "const url = fileUrl(target);\nawait downloadArchive({});"),
    file(
      "src/backend/driver.ts",
      'const CDN = new Set(["cdn.vendor-d.com", "media.vendor-d.net"]);\nawait fetch(url);',
    ),
    file("docs-note.md", 'prose with "cdn.vendor-e.com" in quotes'),
  ];
  const extra: ExtraSite[] = [{ host: "vendor-c.com", file: "src/main/installer.ts", pattern: /downloadArchive/u }];

  it("gives every host a class, a decision, a count and at least one file:line", () => {
    const hosts = scanHosts(files, extra);
    const vendorA = hosts.find((host) => host.host === "api.vendor-a.com");
    expect(vendorA).toMatchObject({
      classes: ["request made by the app"],
      sites: 2,
      decision: "keep as third-party vendor",
    });
    expect(vendorA?.examples).toEqual(["src/main/a.ts:1", "src/main/b.ts:1"]);
    expect(hosts.find((host) => host.host === "vendor-b.com")?.classes).toEqual(["request made by the app"]);
    expect(hosts.find((host) => host.host === "staging.openbot.run")).toMatchObject({
      classes: ["test"],
      decision: "cut",
      examples: ["src/renderer/stories/S.stories.tsx:1"],
    });
    expect(hosts.find((host) => host.host === "vendor-c.com")?.examples).toEqual(["src/main/installer.ts:2"]);
    expect(hosts.find((host) => host.host === "cdn.vendor-d.com")).toMatchObject({
      classes: ["request made by the app"],
      examples: ["src/backend/driver.ts:1"],
    });
    expect(hosts.find((host) => host.host === "media.vendor-d.net")?.examples).toEqual(["src/backend/driver.ts:1"]);
    expect(hosts.find((host) => host.host === "cdn.vendor-e.com")).toBeUndefined();
    for (const host of hosts) expect(host.examples.length).toBeGreaterThan(0);
  });

  it("puts the hosts that need a change before the ones that stay", () => {
    const order = scanHosts(files, extra).map((host) => host.host);
    expect(order.indexOf("staging.openbot.run")).toBeLessThan(order.indexOf("api.vendor-a.com"));
  });

  it("refuses to write an entry with no call site, and a reference that matches no line", () => {
    expect(() =>
      appendixMarkdown(
        [{ host: "x.com", classes: ["test"], decision: "keep as third-party vendor", sites: 0, examples: [] }],
        [],
      ),
    ).toThrow("Hosts without a call site");
    const reference: NamedReference = { label: "r", decision: "cut", file: "a.txt", pattern: /nope/u };
    expect(() => resolveReferences([file("a.txt", "x")], [reference])).toThrow("No line of a.txt");
    expect(resolveReferences([file("a.txt", "x\nnope")], [reference])[0]?.sites).toEqual(["a.txt:2"]);
  });
});

describe("this repository's appendix", () => {
  const sources = readSources(new URL("..", import.meta.url).pathname);
  const hosts = scanHosts(sources);
  const row = (host: string) => hosts.find((candidate) => candidate.host === host);

  it("has a call site for every host", () => {
    expect(hosts.length).toBeGreaterThan(500);
    expect(hosts.every((host) => host.examples.length > 0 && host.sites > 0)).toBe(true);
    expect(() => appendixMarkdown(hosts, resolveReferences(sources))).not.toThrow();
  });

  it("lists both Discord CDN hosts as requests made by the app, with their call sites", () => {
    for (const host of ["cdn.discordapp.com", "media.discordapp.net"]) {
      expect(row(host)?.classes).toContain("request made by the app");
      expect(row(host)?.examples.join(" ")).toContain("src/backend/messaging/discord/discord-driver.ts");
    }
  });

  it("records Proton as a download, the Google quota host, the story reference, the catalog copy and Firebase", () => {
    expect(row("proton.me")?.classes).toContain("request made by the app");
    expect(row("proton.me")?.examples.join(" ")).toContain("src/main/password-managers/proton-pass-cli-installer.ts");
    expect(row("daily-cloudcode-pa.googleapis.com")?.examples.join(" ")).toContain("src/backend/antigravity-usage.ts");
    expect(row("staging.openbot.run")?.examples.join(" ")).toContain(
      "src/renderer/stories/ConversationHeader.stories.tsx",
    );
    const references = resolveReferences(sources);
    expect(references.find((reference) => reference.label.startsWith("Bundled plugin catalog"))?.sites[0]).toMatch(
      /^electron-builder\.yml:\d+$/u,
    );
    expect(references.find((reference) => reference.label.startsWith("Firebase"))?.sites[0]).toMatch(
      /^apps\/mobile\/google-services\.json:\d+$/u,
    );
  });
});
