import { describe, expect, it } from "vitest";
import {
  authorityIsPlain,
  authorityOf,
  INVALID_HOST,
  isValidAddress,
  isValidHost,
  isValidHostname,
  safeHost,
} from "./request-host";

describe("isValidHost", () => {
  it("accepts a lower-case DNS name, an IPv4 address and a bracketed IPv6 address, with an optional port 0-65535", () => {
    for (const host of [
      "example-vendor.com",
      "a.b.c.vendor.com",
      "localhost",
      "localhost:5173",
      "api.vendor.com:8443",
      "127.0.0.1",
      "127.0.0.1:3100",
      "192.168.0.147:3101",
      "[::1]",
      "[::1]:3100",
      "[2001:db8::1]:443",
      "xn--e1afmkfd.xn--p1ai",
      "host:0",
      "host:65535",
    ]) {
      expect(isValidHost(host), host).toBe(true);
    }
  });

  it("rejects punctuation, upper case, spaces, underscores, bad labels, bad ports and non-ASCII text", () => {
    for (const host of [
      "evil;x.vendor.com",
      "a,b.com",
      "x)y",
      "x(y.com",
      "Upper.vendor.com",
      "a b.com",
      "sentinel_x.vendor.com",
      "-a.vendor.com",
      "a-.vendor.com",
      "a..b.com",
      ".a.com",
      "a.com.",
      "a.com:99999",
      "a.com:",
      "a.com:80:80",
      "a.com/path",
      "a.com?x=1",
      "user@a.com",
      "evil%3Bx.com",
      "еxample.com",
      "x☃.com",
      "；.com",
      "999.1.1.1",
      "1.2.3",
      "[not-ipv6]",
      "[::1",
      "",
      `${"a".repeat(64)}.com`,
      `${"a.".repeat(130)}com`,
    ]) {
      expect(isValidHost(host), host).toBe(false);
    }
  });

  it("checks a hostname without its port", () => {
    expect(isValidHostname("a.vendor.com")).toBe(true);
    expect(isValidHostname("a.vendor.com:80")).toBe(false);
    expect(isValidHostname("[::1]")).toBe(true);
    expect(isValidHostname("[1.2.3.4]")).toBe(false);
  });
});

describe("isValidAddress", () => {
  it("accepts IPv4 and IPv6, bare or bracketed, and nothing else", () => {
    for (const address of ["1.2.3.4", "::1", "[::1]", "2001:db8::1", "::ffff:1.2.3.4"])
      expect(isValidAddress(address)).toBe(true);
    for (const address of ["", "1.2.3.4/32", "1.2.3.4;x", "a.com", "1.2.3", "SENTINEL"])
      expect(isValidAddress(address)).toBe(false);
  });
});

describe("authorityIsPlain and safeHost", () => {
  it("rejects an authority with a percent-escape or a character outside printable ASCII", () => {
    expect(authorityIsPlain("https://a.vendor.com/p")).toBe(true);
    expect(authorityIsPlain("https://user:pw@a.vendor.com/p")).toBe(true);
    expect(authorityIsPlain("https://a%2Evendor.com/p")).toBe(false);
    expect(authorityIsPlain("https://еxample.com/p")).toBe(false);
    expect(authorityIsPlain("https://a.vendor.com☃/p")).toBe(false);
    expect(authorityIsPlain("not a url")).toBe(false);
  });

  it("returns the host with its port, or the fixed placeholder and never the original text", () => {
    expect(safeHost("https://a.vendor.com:8443/p", "a.vendor.com", "8443")).toBe("a.vendor.com:8443");
    expect(safeHost("https://Evil;SENTINEL.vendor.com/p", "evil;sentinel.vendor.com", "")).toBe(INVALID_HOST);
    expect(safeHost("https://a.vendor.com/p", "a.vendor.com", "99999")).toBe(INVALID_HOST);
  });
});

describe("authorityOf: an empty or ambiguous authority is never accepted", () => {
  it("returns the authority text of a plain URL", () => {
    expect(authorityOf("https://a.vendor.com/p")).toBe("a.vendor.com");
    expect(authorityOf("https://user:pw@a.vendor.com:8443/p?q#f")).toBe("user:pw@a.vendor.com:8443");
    expect(authorityOf("http://[::1]:3100")).toBe("[::1]:3100");
  });

  it("returns nothing for an empty authority, another number of slashes, backslashes, whitespace or two @", () => {
    for (const url of [
      "https:///x",
      "https:////x",
      "https://",
      "https://?q",
      "https://#f",
      "http:/x",
      "http:x",
      "http:\\\\x",
      "https:\\/x",
      "https://a.vendor.com\\p",
      "https://a b.com/p",
      "https://a\tb.com/p",
      " https://a.vendor.com/p",
      "https://a@b@c.vendor.com/p",
      "https://user@@c.vendor.com/p",
      "https://user@/p",
      "https://a%2Evendor.com/p",
      "https://\u0435.vendor.com/p",
      "",
    ]) {
      expect(authorityOf(url), url).toBeNull();
    }
  });
});

describe("safeHost compares the raw host with what the URL parser made of it", () => {
  it("accepts a host that the parser kept as it was, and refuses one that it rewrote", () => {
    expect(safeHost("https://A.Vendor.com:8443/p", "a.vendor.com", "8443")).toBe("a.vendor.com:8443");
    expect(safeHost("https://[::1]:3100/p", "[::1]", "3100")).toBe("[::1]:3100");
    expect(safeHost("http://0x7f.1/", "127.0.0.1", "")).toBe(INVALID_HOST);
    expect(safeHost("https://[0:0:0:0:0:0:0:1]/", "[::1]", "")).toBe(INVALID_HOST);
    expect(safeHost("https:///SENTINEL", "sentinel", "")).toBe(INVALID_HOST);
  });
});
