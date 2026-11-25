import { z } from "zod";

/**
 * A page expression for the Marketplace step of the end-to-end run (T8, D4): every image on the page and every
 * resource that the renderer loaded, as addresses, and the addresses that are not on this computer. Local means
 * loopback, the page's own origin, an inline data or blob address, or one of the app's own schemes. It also counts the
 * app marks that were drawn here, so that a page with no apps cannot pass.
 */
export const MARKETPLACE_ICON_PROBE = `(() => {
  const local = (address) => {
    if (address === "" || /^(?:data|blob|openbot-[a-z-]+):/u.test(address)) return true;
    try {
      const url = new URL(address, location.href);
      return url.origin === location.origin || ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    } catch {
      return false;
    }
  };
  const addresses = [
    ...[...document.images].map((image) => image.currentSrc || image.src || ""),
    ...performance.getEntriesByType("resource").map((entry) => entry.name),
  ];
  return JSON.stringify({
    checked: addresses.length,
    remote: [...new Set(addresses.filter((address) => !local(address)))].slice(0, 20),
    placeholders: document.querySelectorAll(".marketplace-icon-placeholder").length,
  });
})()`;

export interface IconVerdict {
  ok: boolean;
  detail: string;
}

const probeAnswer = z.object({
  checked: z.number(),
  remote: z.array(z.string()),
  placeholders: z.number(),
});

function hostOf(address: string): string {
  return URL.parse(address)?.host || address.slice(0, 60);
}

/** The verdict on the probe's answer (its text, or null when the page gave none): no address off this computer, and at least one generated app mark. */
export function marketplaceIconVerdict(text: string | null): IconVerdict {
  const answer = (() => {
    try {
      return probeAnswer.safeParse(JSON.parse(text ?? ""));
    } catch {
      return null;
    }
  })();
  if (answer === null || !answer.success) {
    return { ok: false, detail: "The Marketplace page did not answer the probe of what it loads." };
  }
  const { remote, placeholders, checked } = answer.data;
  if (remote.length > 0) {
    return {
      ok: false,
      detail: `The Marketplace page loaded ${remote.length} address${remote.length === 1 ? "" : "es"} off this computer: ${[...new Set(remote.map(hostOf))].join(", ")}.`,
    };
  }
  if (placeholders === 0) {
    return { ok: false, detail: "The Marketplace page drew no app mark, so there was nothing to check." };
  }
  return {
    ok: true,
    detail: `The Marketplace page loaded nothing off this computer (${checked} addresses checked) and drew ${placeholders} app marks locally.`,
  };
}

/** Opens the page of the first app whose mark was generated here, by pressing its row. */
export const OPEN_FIRST_PLUGIN_PAGE = `(() => {
  const mark = document.querySelector(".marketplace-icon-placeholder");
  const row = mark && mark.closest("li.marketplace-app-row");
  const hit = row && row.querySelector("button.marketplace-app-row-hit");
  if (!hit) return "none";
  hit.click();
  return "opened";
})()`;

/** Goes back to the Apps list by pressing the first button of the Marketplace navigation. */
export const BACK_TO_APPS_LIST = `(() => {
  const button = document.querySelector(".marketplace-nav nav button");
  if (!button) return "none";
  button.click();
  return "back";
})()`;

export interface SurfaceVerdict extends IconVerdict {
  label: string;
}

/** One verdict for the Marketplace step: every surface that was checked must pass, and at least one must have been. */
export function combineIconVerdicts(surfaces: readonly SurfaceVerdict[]): IconVerdict {
  if (surfaces.length === 0) return { ok: false, detail: "No Marketplace surface was checked." };
  return {
    ok: surfaces.every((surface) => surface.ok),
    detail: surfaces.map((surface) => `${surface.label}: ${surface.detail}`).join(" "),
  };
}

/**
 * The hosts that vendors serve plugin icons from: the hosts of the catalog's icon addresses, without the hosts of the
 * MCP servers themselves (a request to one of those is a connection, not an icon).
 */
export function catalogIconHosts(catalogSource: string): Set<string> {
  const hostsOf = (pattern: RegExp) => new Set([...catalogSource.matchAll(pattern)].map((match) => match[1] ?? ""));
  const servers = hostsOf(/\burl: "https?:\/\/([^/"]+)/gu);
  const icons = hostsOf(/\biconUrl: "https:\/\/([^/"]+)/gu);
  return new Set([...icons].filter((host) => host !== "" && !servers.has(host)));
}

export interface LoggedRequest {
  at: string;
  host: string;
  initiator: "main" | "renderer";
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/**
 * The verdict on the request log of the whole run, scoped to the Marketplace steps by their time window: the renderer
 * made no request off this computer, and the main process (which answers the app's own icon schemes) contacted none of
 * the hosts that vendors serve icons from. Requests of the main process to other hosts, such as a provider's runtime
 * update, are not icon requests and are not counted against it.
 */
export function marketplaceRequestVerdict(input: {
  entries: readonly LoggedRequest[];
  window: { from: string; to: string } | null;
  iconHosts: ReadonlySet<string>;
}): IconVerdict {
  if (input.window === null) {
    return {
      ok: false,
      detail: "The Marketplace steps left no time window, so the request log cannot be scoped to them.",
    };
  }
  const from = Date.parse(input.window.from);
  const to = Date.parse(input.window.to);
  const inside = input.entries.filter((entry) => {
    const at = Date.parse(entry.at);
    return at >= from && at <= to;
  });
  if (inside.length === 0) {
    return { ok: false, detail: "The request log has no request in the Marketplace window, so nothing was checked." };
  }
  const offender = (entry: LoggedRequest): boolean =>
    entry.initiator === "renderer" ? !LOOPBACK_HOSTS.has(entry.host) : input.iconHosts.has(entry.host);
  const bad = inside.filter(offender);
  if (bad.length > 0) {
    return {
      ok: false,
      detail: `During the Marketplace steps ${bad.length} request${bad.length === 1 ? "" : "s"} went off this computer: ${[...new Set(bad.map((entry) => `${entry.initiator} to ${entry.host}`))].join(", ")}.`,
    };
  }
  return {
    ok: true,
    detail: `${inside.length} request${inside.length === 1 ? "" : "s"} in the Marketplace window; the renderer made none off this computer and the main process contacted no icon host.`,
  };
}
