import { iconPlaceholder, localIconUrl } from "@openbot/ui/features/marketplace/local-icon";
import { describe, expect, it } from "vitest";

const APP = "http://localhost:5173/app/";
const FILE_APP = "file:///Applications/E6%20Code%202.app/Contents/Resources/app/index.html";

describe("which icon addresses the Marketplace may load", () => {
  it.each([
    ["/assets/icons/a.png", "http://localhost:5173/assets/icons/a.png"],
    ["./a.png", "http://localhost:5173/app/a.png"],
    ["a.png", "http://localhost:5173/app/a.png"],
    ["http://localhost:5173/x.png", "http://localhost:5173/x.png"],
    ["data:image/svg+xml;base64,PHN2Zy8+", "data:image/svg+xml;base64,PHN2Zy8+"],
    ["blob:http://localhost:5173/3f2a", "blob:http://localhost:5173/3f2a"],
    ["openbot-attachment://local/a", "openbot-attachment://local/a"],
    ["openbot-avatar://local/a", "openbot-avatar://local/a"],
    ["openbot-server-logo://local/logo", "openbot-server-logo://local/logo"],
    ["/%5Chost/x", "http://localhost:5173/%5Chost/x"],
    ["/%2F%2Fhost/x", "http://localhost:5173/%2F%2Fhost/x"],
    ["https%3A%2F%2Fcdn.example.test%2Fa.png", "http://localhost:5173/app/https%3A%2F%2Fcdn.example.test%2Fa.png"],
  ])("loads %s, resolved against the app's own address", (url, resolved) => {
    expect(localIconUrl(url, APP)).toBe(resolved);
  });

  it.each([
    "/\\host/x",
    "\\/host/x",
    "\\\\host/x",
    "/\\/host/x",
    "//host/x",
    "/\t/host/x",
    "/\n/host/x",
    "/\r\\host/x",
    " \\\\host/x",
    "https://cdn.prod.website-files.com/a.png",
    "https://is1-ssl.mzstatic.com/image/thumb/x.png",
    "https://avatars.githubusercontent.com/u/1?v=4",
    "http://example.test/a.png",
    "http://127.0.0.1:3100/a.png",
    "http://[::1]:3000/a.png",
    "http://localhost:3000/a.png",
    "https://localhost:5173/a.png",
    "http://localhost.example.test:5173/a.png",
    "http://user@example.test@localhost:5173/a.png",
    "ftp://example.test/a.png",
    "javascript:alert(1)",
    "data:text/html,<script>1</script>",
    "blob:https://evil.test/3f2a",
    "file:///etc/passwd",
    "",
    "http://",
  ])("does not load %j", (url) => {
    expect(localIconUrl(url, APP)).toBeNull();
  });

  it.each([
    "openbot-remote-attachment://server/a",
    "openbot-remote-avatar://server/agent/a",
    "openbot-remote-server-logo://server/logo",
    "openbot-visual://x/y",
    "openbot-unknown://x/y",
  ])("does not load %s: main serves it by downloading it from a server, or it is not an icon handler", (url) => {
    expect(localIconUrl(url, APP)).toBeNull();
  });

  it("accepts no relative address on a file: page: the desktop app is not loaded from files, so there is no app directory to keep to", () => {
    expect(localIconUrl("./a.png", FILE_APP)).toBeNull();
    expect(localIconUrl("/a.png", FILE_APP)).toBeNull();
    expect(localIconUrl("../../../../etc/hosts", FILE_APP)).toBeNull();
    expect(localIconUrl("file:///etc/passwd", FILE_APP)).toBeNull();
    expect(localIconUrl("https://cdn.example.test/a.png", FILE_APP)).toBeNull();
    expect(localIconUrl("data:image/png;base64,AAAA", FILE_APP)).toBe("data:image/png;base64,AAAA");
  });

  it("serves the packaged app from its own scheme: a path of that page loads, and nothing else on it", () => {
    const packaged = "openbot-app://app/index.html";
    expect(localIconUrl("/assets/a.png", packaged)).toBe("openbot-app://app/assets/a.png");
    expect(localIconUrl("openbot-app://app/assets/a.png", packaged)).toBe("openbot-app://app/assets/a.png");
    expect(localIconUrl("openbot-app://other/a.png", packaged)).toBeNull();
  });

  it('accepts a blob of the page\'s own custom-scheme host and refuses another host, whose origin is also "null"', () => {
    const packaged = "openbot-app://app/index.html";
    expect(new URL(packaged).origin).toBe(new URL("openbot-app://other/").origin);
    expect(localIconUrl("blob:openbot-app://app/3f2a", packaged)).toBe("blob:openbot-app://app/3f2a");
    expect(localIconUrl("blob:openbot-app://other/3f2a", packaged)).toBeNull();
    expect(localIconUrl("blob:openbot-attachment://app/3f2a", packaged)).toBeNull();
    expect(localIconUrl("blob:https://app/3f2a", packaged)).toBeNull();
    expect(localIconUrl("blob:http://localhost:5173/3f2a", "http://localhost:5173/")).toBe(
      "blob:http://localhost:5173/3f2a",
    );
    expect(localIconUrl("blob:http://localhost:5174/3f2a", "http://localhost:5173/")).toBeNull();
    expect(localIconUrl("blob:file:///a/b", FILE_APP)).toBeNull();
  });

  it("resolves against a page on a custom scheme too, where a different host is a different place", () => {
    expect(localIconUrl("/a.png", "openbot-app://app/index.html")).toBe("openbot-app://app/a.png");
    expect(localIconUrl("//elsewhere/a.png", "openbot-app://app/index.html")).toBeNull();
    // Without a special scheme a backslash is an ordinary character: this stays on the page's own host.
    expect(new URL(localIconUrl("/\\elsewhere/a.png", "openbot-app://app/index.html") ?? "x:").host).toBe("app");
  });

  it("loads no relative address when the page's own address is not known", () => {
    expect(localIconUrl("/assets/a.png", null)).toBeNull();
    expect(localIconUrl("data:image/png;base64,AAAA", null)).toBe("data:image/png;base64,AAAA");
  });

  it("has nothing to load for a missing address", () => {
    expect(localIconUrl(null, APP)).toBeNull();
    expect(localIconUrl(undefined, APP)).toBeNull();
  });
});

describe("the placeholder that stands in for an icon", () => {
  it("is the initials of the name: two words give their first letters, one word its first two", () => {
    expect(iconPlaceholder("Apple apps").initials).toBe("AA");
    expect(iconPlaceholder("Linear").initials).toBe("LI");
    expect(iconPlaceholder("  brave   search  ").initials).toBe("BS");
    expect(iconPlaceholder("X").initials).toBe("X");
    expect(iconPlaceholder("Édith Piaf").initials).toBe("ÉP");
    expect(iconPlaceholder("日本語アプリ").initials).toBe("日本");
  });

  it("has an initial even for a name of symbols, and for no name", () => {
    expect(iconPlaceholder("").initials).toBe("?");
    expect(iconPlaceholder("   ").initials).toBe("?");
  });

  it("has the same colour tone for the same name, always one of the five tones, and uses more than one", () => {
    expect(iconPlaceholder("Notion").tone).toBe(iconPlaceholder("Notion").tone);
    const tones = new Set(
      ["Linear", "Notion", "Figma", "Stripe", "Sentry", "Vercel", "Trello", "Airtable", "Resend", "Supabase"].map(
        (name) => iconPlaceholder(name).tone,
      ),
    );
    for (const tone of tones) expect([0, 1, 2, 3, 4]).toContain(tone);
    expect(tones.size).toBeGreaterThan(1);
  });
});
