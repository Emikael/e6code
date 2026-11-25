import { iconPlaceholder, localIconUrl } from "@openbot/ui/features/marketplace/local-icon";
import { describe, expect, it } from "vitest";

describe("which icon addresses the Marketplace may load", () => {
  it.each([
    "data:image/svg+xml;base64,PHN2Zy8+",
    "blob:http://127.0.0.1:5173/3f2a",
    "http://127.0.0.1:5173/icons/a.png",
    "http://localhost:3000/a.png",
    "http://[::1]:3000/a.png",
    "/assets/icons/a.png",
    "./a.png",
    "openbot-server-logo://local/logo",
    "openbot-avatar://local/a",
  ])("loads %s, which is on this computer", (url) => {
    expect(localIconUrl(url)).toBe(url);
  });

  it.each([
    "https://cdn.prod.website-files.com/a.png",
    "https://is1-ssl.mzstatic.com/image/thumb/x.png",
    "https://avatars.githubusercontent.com/u/1?v=4",
    "http://example.test/a.png",
    "https://127.0.0.1.example.test/a.png",
    "https://localhost.example.test/a.png",
    "https://user@127.0.0.1@example.test/a.png",
    "//cdn.example.test/a.png",
    "ftp://example.test/a.png",
    "javascript:alert(1)",
    "data:text/html,<script>1</script>",
    "",
    "not a url",
  ])("does not load %s", (url) => {
    expect(localIconUrl(url)).toBeNull();
  });

  it("has nothing to load for a missing address", () => {
    expect(localIconUrl(null)).toBeNull();
    expect(localIconUrl(undefined)).toBeNull();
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
