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
