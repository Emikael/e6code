/**
 * The Marketplace shows no image from a vendor's website (T8, D4). Opening it used to fetch icons and favicons from
 * about 35 hosts, which told each of them the user's address. An icon is loaded only when its address is on this
 * computer; any other gets a placeholder drawn here from the app's initials.
 *
 * What is bundled: nothing from the plugin catalog. Its icon addresses are web addresses that are kept as data and
 * never loaded, and the catalog ships no image files. What is generated: every app's mark, as initials on one of five
 * token colours.
 */

/**
 * The schemes that the main process serves from files on this computer. The `openbot-remote-*` schemes are not here:
 * main answers them by downloading the image from a server, so an icon behind one is a request off this computer.
 */
const LOCAL_SCHEMES: ReadonlySet<string> = new Set(["openbot-attachment:", "openbot-avatar:", "openbot-server-logo:"]);

/** The address of the page that the icon is shown in; none outside a window. */
function pageAddress(): string | null {
  return typeof location === "undefined" ? null : location.href;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/iu;

/**
 * The address to load when it is on this computer, or null. A relative address is resolved against the page's own
 * address first, and is accepted only if the result is on the same protocol and host: a path such as `/\host/x` is a
 * different host to a browser, and is refused like any other web address. Data images are inline, blob addresses must
 * belong to the page, and of the app's own schemes only the local ones are accepted. The desktop app is served from
 * the `openbot-app` scheme (or the dev server); a `file:` page has no app directory to keep an address to, so it gets
 * no relative address at all.
 */
export function localIconUrl(url: string | null | undefined, page: string | null = pageAddress()): string | null {
  if (!url) return null;
  const base = page === null ? null : URL.parse(page);
  const parsed = base === null ? URL.parse(url) : URL.parse(url, base);
  if (parsed === null || parsed.username !== "" || parsed.password !== "") return null;
  if (parsed.protocol === "data:")
    return /^data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml)[;,]/iu.test(url) ? url : null;
  if (LOCAL_SCHEMES.has(parsed.protocol)) return SCHEME.test(url.trimStart()) ? parsed.href : null;
  if (base === null) return null;
  if (parsed.protocol === "blob:") return blobBelongsToPage(parsed, base) ? parsed.href : null;
  // The desktop app is served from the openbot-app scheme (or the dev server), never from files: a file: page has no
  // app directory to keep an address to, so it gets no relative address at all.
  if (base.protocol === "file:" || parsed.protocol === "file:") return null;
  if (parsed.protocol !== base.protocol || parsed.host !== base.host) return null;
  return parsed.href;
}

/**
 * A blob address belongs to the page when its inner address has the page's scheme and host. `origin` is not compared:
 * every custom scheme (`openbot-app`) has the opaque origin `"null"`, so two different hosts would look equal.
 */
function blobBelongsToPage(blob: URL, page: URL): boolean {
  if (page.protocol === "file:" || page.host === "") return false;
  const inner = URL.parse(blob.pathname);
  return inner !== null && inner.protocol === page.protocol && inner.host === page.host;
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
