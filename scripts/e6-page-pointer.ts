import { z } from "zod";

/**
 * Pages that sit on top of the workspace as a titled page (T9). The window page itself takes no mouse input at desktop
 * widths (`pointer-events: none`); a rule gives it back to the controls of each page. These regions are the ones that
 * rule names. A DOM `element.click()` skips hit testing and proves nothing about it, so the end-to-end run presses each
 * region with a real mouse and asks where the press went.
 */
export const PAGE_REGIONS: Readonly<Record<string, readonly string[]>> = {
  Marketplace: [".marketplace-nav", ".skills-marketplace-body"],
  Schedule: [".routine-planner-toolbar", ".routine-planner-body"],
  Usage: [".agent-usage-body"],
};

const FIND = (selector: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  })`;

/** Whether a region is on the page and has a size. */
export function regionShown(selector: string): string {
  return `(() => Boolean(${FIND(selector)}))()`;
}

/** The point to press: just inside the top-left corner of the region, where there is padding rather than a control. */
export function regionPoint(selector: string): string {
  return `(() => {
  const region = ${FIND(selector)};
  if (!region) return JSON.stringify(null);
  region.scrollIntoView({ block: "nearest" });
  const box = region.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(box.left + 6), y: Math.round(box.top + 6) });
})()`;
}

const point = z.object({ x: z.number(), y: z.number() });
export type RegionPoint = z.infer<typeof point>;

export function readRegionPoint(text: string | null): RegionPoint | null {
  try {
    const parsed = point.safeParse(JSON.parse(text ?? ""));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Remembers what the next mouse press lands on, as the browser decided after hit testing. */
export const ARM_POINTER_PROBE = `(() => {
  window.__e6Pointer = null;
  document.addEventListener("pointerdown", (event) => { window.__e6Pointer = event.target; }, { capture: true, once: true });
})()`;

/** Whether the armed press landed in the region (or a child of it), and what it landed on if not. */
export function READ_POINTER_PROBE(selector: string): string {
  return `(() => {
  const target = window.__e6Pointer;
  const region = ${FIND(selector)};
  const reached = Boolean(target && region && region.contains(target));
  const landedOn = !reached && target && target.tagName
    ? target.tagName.toLowerCase() + (typeof target.className === "string" && target.className ? "." + target.className.trim().split(/\\s+/u)[0] : "")
    : null;
  return JSON.stringify({ reached, landedOn });
})()`;
}

const reading = z.object({ reached: z.boolean(), landedOn: z.string().nullable() });

export interface PointerResult {
  page: string;
  region: string;
  reached: boolean;
  landedOn: string | null;
}

export function readPointer(text: string | null): { reached: boolean; landedOn: string | null } {
  try {
    const parsed = reading.safeParse(JSON.parse(text ?? ""));
    return parsed.success ? parsed.data : { reached: false, landedOn: null };
  } catch {
    return { reached: false, landedOn: null };
  }
}

export function pointerVerdict(results: readonly PointerResult[]): { ok: boolean; detail: string } {
  if (results.length === 0) return { ok: false, detail: "No page region was pressed, so nothing was checked." };
  const missed = results.filter((result) => !result.reached);
  if (missed.length > 0) {
    return {
      ok: false,
      detail: `A real mouse press did not reach ${missed.length} region${missed.length === 1 ? "" : "s"}: ${missed
        .map(
          (result) =>
            `${result.page} ${result.region} (${result.landedOn === null ? "not on the page or no press arrived" : `went to ${result.landedOn}`})`,
        )
        .join("; ")}.`,
    };
  }
  return {
    ok: true,
    detail: `A real mouse press reached all ${results.length} regions of ${[...new Set(results.map((result) => result.page))].join(", ")}.`,
  };
}
