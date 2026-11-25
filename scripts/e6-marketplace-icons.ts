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

/**
 * Where to press to open the page of the first app whose mark was generated here: the middle of its row's button, and
 * its name. The press is a real mouse press from the run, which goes through hit testing; a DOM `click()` would not.
 */
export const FIRST_PLUGIN_ROW_TARGET = `(() => {
  const mark = document.querySelector(".marketplace-icon-placeholder");
  const row = mark && mark.closest("li.marketplace-app-row");
  const hit = row && row.querySelector("button.marketplace-app-row-hit");
  if (!hit) return JSON.stringify({ status: "none" });
  hit.scrollIntoView({ block: "center" });
  const box = hit.getBoundingClientRect();
  const name = row.querySelector(".marketplace-app-row-name");
  return JSON.stringify({
    status: "found",
    name: name ? name.textContent.trim() : "",
    x: Math.round(box.left + box.width / 2),
    y: Math.round(box.top + box.height / 2),
  });
})()`;

const rowAnswer = z.object({
  status: z.string(),
  name: z.string().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
});

export interface PressTarget {
  name: string;
  x: number;
  y: number;
}

/** The app's name and the point to press, or null when no app row could be found. */
export function readRowTarget(text: string | null): PressTarget | null {
  try {
    const answer = rowAnswer.safeParse(JSON.parse(text ?? ""));
    if (!answer.success || answer.data.status !== "found") return null;
    const { name, x, y } = answer.data;
    return name !== undefined && name !== "" && x !== undefined && y !== undefined ? { name, x, y } : null;
  } catch {
    return null;
  }
}

/**
 * True once the page of the named app is on screen: the app page names it, and the list of apps is gone. A pressed
 * button is not proof, and an unchanged list does not pass.
 */
export function pluginPageShown(name: string): string {
  return `(() => {
  const wanted = ${JSON.stringify(name)};
  const page = document.querySelector(".marketplace-plugin-page");
  return Boolean(page) && wanted !== "" && page.textContent.includes(wanted) && !document.querySelector(".marketplace-app-row");
})()`;
}

/** True once the list of apps is back: rows are shown and no app page is. */
export const APPS_LIST_SHOWN = `(() =>
  Boolean(document.querySelector(".marketplace-app-row")) && !document.querySelector(".marketplace-plugin-page"))()`;

type PageAnswer = { ok: true; value: unknown } | { ok: false; text: string };

/** Asks the page until the expression is true, or fails at the deadline naming what was waited for. */
export async function waitForPage(options: {
  evaluate: (expression: string) => Promise<PageAnswer>;
  sleep: (milliseconds: number) => Promise<void>;
  now: () => number;
  timeoutMs: number;
  expression: string;
  what: string;
}): Promise<void> {
  const deadline = options.now() + options.timeoutMs;
  let last = "no answer";
  for (;;) {
    const answer = await options.evaluate(options.expression);
    if (answer.ok && answer.value === true) return;
    last = answer.ok ? String(answer.value) : answer.text;
    if (options.now() + 200 > deadline) break;
    await options.sleep(200);
  }
  throw new Error(
    `The Marketplace did not show ${options.what} within ${options.timeoutMs / 1000} s; the page last said: ${last}`,
  );
}

/** Where to press to go back to the Apps list: the middle of the first button of the Marketplace navigation. */
export const BACK_TO_APPS_TARGET = `(() => {
  const button = document.querySelector(".marketplace-nav nav button");
  if (!button) return JSON.stringify(null);
  button.scrollIntoView({ block: "nearest" });
  const box = button.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) });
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
 * The hosts that vendors serve plugin icons from: the hosts of the catalog's icon addresses. A host that is also an MCP
 * server's stays in: the run never presses Connect, so the main process has no reason to contact any of them while
 * the Marketplace is open.
 */
export function catalogIconHosts(catalogSource: string): Set<string> {
  const hosts = [...catalogSource.matchAll(/\biconUrl: "https:\/\/([^/"]+)/gu)].map((match) =>
    hostName(match[1] ?? ""),
  );
  return new Set(hosts.filter((host) => host !== ""));
}

export interface LoggedRequest {
  /** When the request completed (Chromium) or was written (Node). */
  at: string;
  /** When a Chromium request started, when known: a slow request is windowed by this, not by its completion. */
  startedAt?: string;
  host: string;
  initiator: "main" | "renderer";
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** A logged host without its port and in lower case: `localhost:5173` and `[::1]:3101` name `localhost` and `[::1]`. */
function hostName(host: string): string {
  const lower = host.toLowerCase();
  if (lower.startsWith("[")) return lower.slice(0, lower.indexOf("]") + 1) || lower;
  const colon = lower.lastIndexOf(":");
  return colon > 0 && /^\d{1,5}$/u.test(lower.slice(colon + 1)) ? lower.slice(0, colon) : lower;
}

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
    const started = Date.parse(entry.startedAt ?? entry.at);
    return started >= from && started <= to;
  });
  if (inside.length === 0) {
    return { ok: false, detail: "The request log has no request in the Marketplace window, so nothing was checked." };
  }
  const offender = (entry: LoggedRequest): boolean => {
    const host = hostName(entry.host);
    return entry.initiator === "renderer" ? !LOOPBACK_HOSTS.has(host) : input.iconHosts.has(host);
  };
  const bad = inside.filter(offender);
  if (bad.length > 0) {
    return {
      ok: false,
      detail: `During the Marketplace steps ${bad.length} request${bad.length === 1 ? "" : "s"} went off this computer: ${[...new Set(bad.map((entry) => `${entry.initiator} to ${hostName(entry.host)}`))].join(", ")}.`,
    };
  }
  return {
    ok: true,
    detail: `${inside.length} request${inside.length === 1 ? "" : "s"} in the Marketplace window; the renderer made none off this computer and the main process contacted no icon host.`,
  };
}
