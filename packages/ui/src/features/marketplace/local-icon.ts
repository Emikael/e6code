/**
 * The Marketplace shows no image from a vendor's website (T8, D4). Opening it used to fetch icons and favicons from
 * about 35 hosts, which told each of them the user's address. An icon is loaded only when its address is on this
 * computer; any other gets a placeholder drawn here from the app's initials.
 *
 * What is bundled: nothing from the plugin catalog. Its icon addresses are web addresses that are kept as data and
 * never loaded, and the catalog ships no image files. What is generated: every app's mark, as initials on one of five
 * token colours.
 */

const APP_SCHEMES: ReadonlySet<string> = new Set([
  "openbot-attachment:",
  "openbot-remote-attachment:",
  "openbot-avatar:",
  "openbot-remote-avatar:",
  "openbot-server-logo:",
  "openbot-remote-server-logo:",
]);

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** The address when it is on this computer (data, blob, app schemes, a path of this app, loopback); otherwise null. */
export function localIconUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("//")) return null;
  if (url.startsWith("/") || url.startsWith("./")) return url;
  const parsed = URL.parse(url);
  if (parsed === null) return null;
  if (parsed.protocol === "data:")
    return /^data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml)[;,]/iu.test(url) ? url : null;
  if (parsed.protocol === "blob:") return url;
  if (APP_SCHEMES.has(parsed.protocol)) return url;
  if (
    parsed.protocol === "http:" &&
    parsed.username === "" &&
    parsed.password === "" &&
    LOOPBACK_HOSTS.has(parsed.hostname)
  )
    return url;
  return null;
}

export const ICON_TONES = 5;

export interface IconPlaceholder {
  readonly initials: string;
  readonly tone: number;
}

function letters(text: string): string[] {
  return Array.from(text);
}

/** Initials and a colour tone for a name: stable for the same name, so an app keeps its mark. */
export function iconPlaceholder(name: string): IconPlaceholder {
  const words = name
    .trim()
    .split(/\s+/u)
    .filter((word) => word !== "");
  const first = words[0];
  if (first === undefined) return { initials: "?", tone: 0 };
  const second = words[1];
  const initials = (
    second === undefined ? letters(first).slice(0, 2).join("") : `${letters(first)[0] ?? ""}${letters(second)[0] ?? ""}`
  ).toLocaleUpperCase();
  let hash = 0;
  for (const letter of letters(name.trim().toLocaleLowerCase()))
    hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) >>> 0;
  return { initials, tone: hash % ICON_TONES };
}
