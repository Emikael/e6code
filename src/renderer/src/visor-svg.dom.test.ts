import { renderVisorSvg, renderVisorSvgResponsive, resolveVisor, visorParts } from "@openbot/brand/visor-avatar";
import { describe, expect, it } from "vitest";

/**
 * T11 (11e review): the static avatar is SVG text. An agent's name can be its label, and a name is what a person
 * typed, so these read the text back with an XML parser, as a page would.
 */

function parsed(text: string): Element {
  const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  expect(root.ownerDocument.getElementsByTagName("parsererror"), text).toHaveLength(0);
  return root;
}

const elements = (root: Element) => [...root.getElementsByTagName("*")].map((element) => element.localName);

const NAMES = [
  "Research & Development",
  'The "Builder"',
  "Builder's agent",
  "a < b > c",
  "&amp; already",
  "</title><script>x</script>",
  '"><image href="x" onerror="alert(1)"/>',
  "'/><script>x</script><g a='",
  "two\nlines\tand a tab\r",
  "東京 🤖 مكتب",
];

const writers = {
  sized: (label: string) => renderVisorSvg({ seed: "agent-a", hue: 215, size: 64 }, label),
  responsive: (label: string) => renderVisorSvgResponsive({ seed: "agent-a", hue: 215 }, label),
};

describe("a label from a name", () => {
  it.each(Object.entries(writers))("is read back as typed and adds no element (%s)", (_, write) => {
    const plain = parsed(write("Builder"));
    for (const name of NAMES) {
      const root = parsed(write(name));
      expect(root.getAttribute("aria-label"), name).toBe(name);
      expect(elements(root), name).toEqual(elements(plain));
      expect([...root.attributes].map((attribute) => attribute.name).sort(), name).toEqual(
        [...plain.attributes].map((attribute) => attribute.name).sort(),
      );
    }
  });

  it.each(Object.entries(writers))("loses only the characters that XML cannot hold (%s)", (_, write) => {
    const root = parsed(write("a\u0000b\u0001c\u000bd\ud800e￿ f"));
    expect(root.getAttribute("aria-label")).toBe("abcde f");
  });
});

/** The ids that a picture declares, and the ids that its own references point to. */
function ids(root: Element): { declared: string[]; referenced: string[] } {
  const all = [root, ...root.getElementsByTagName("*")];
  const declared = all.flatMap((element) => element.getAttribute("id") ?? []);
  const referenced = all.flatMap((element) =>
    [...element.attributes].flatMap((attribute) => /^url\(#(.*)\)$/u.exec(attribute.value)?.[1] ?? []),
  );
  return { declared, referenced: [...new Set(referenced)].sort() };
}

describe("clip ids", () => {
  // A working avatar clips to its head and to its screen.
  const options = { seed: "agent-a", hue: 215, mood: "working" } as const;
  const together = {
    sized: () => [renderVisorSvg({ ...options, size: 64 }), renderVisorSvg({ ...options, size: 64 })],
    responsive: () => [renderVisorSvgResponsive(options), renderVisorSvgResponsive(options)],
  };

  it.each(Object.entries(together))("differ for two pictures on one page, each using its own (%s)", (_, write) => {
    const pictures = write().map((text) => ids(parsed(text)));
    for (const picture of pictures) {
      expect(picture.declared).toHaveLength(2);
      expect(picture.referenced).toEqual([...picture.declared].sort());
    }
    expect(new Set(pictures.flatMap((picture) => picture.declared)).size).toBe(4);
  });

  it("take a caller's prefix only when it can stand in an attribute and in url()", () => {
    expect(ids(parsed(renderVisorSvg({ ...options, size: 64, idPrefix: "crew-1-0" }))).declared).toEqual([
      "crew-1-0-head",
      "crew-1-0-screen",
    ]);
    for (const idPrefix of ['a"><script>x</script>', "a b", "a)", "", "1a"]) {
      expect(() => renderVisorSvg({ ...options, size: 64, idPrefix }), idPrefix).toThrow();
      expect(() => renderVisorSvgResponsive({ ...options, idPrefix }), idPrefix).toThrow();
      expect(() => visorParts(resolveVisor({ ...options, size: 64 }), idPrefix), idPrefix).toThrow();
    }
  });
});
