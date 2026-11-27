import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as runtimeValues from "@openbot/contracts/runtime-values";
import {
  type AgentLiveActivityProps,
  LIVE_ACTIVITY_MOODS,
  liveActivityDrawnAvatarFile,
} from "@openbot/team-client/live-activity-props";
import { transformWithOxc } from "vite";
import { describe, expect, it } from "vitest";
import * as liveActivityOpen from "../apps/mobile/src/features/live-activity/model/live-activity-open";

/**
 * T11 (11f review): the phone's Live Activity widget shows a picture that the phone drew as it is, and cuts a photo to
 * a circle. It tells them apart by the file name, which the computer writes with the shared helper. The widget's layout
 * is a piece of text that runs on its own in the widget, so this takes the real file, stands in for the phone's
 * libraries, takes the layout that the app hands to the phone, and runs it.
 */

const ROOT = join(import.meta.dirname, "..");
const WIDGETS = "apps/mobile/src/features/live-activity/agent-live-activity-widgets.ios.tsx";
const FOLDER = "/widgets/";

/** Stands for any component or style modifier: a component is its name, a modifier says its name and what it got. */
const named = (name: string) => Object.assign((...args: unknown[]) => `${name}:${JSON.stringify(args)}`, { as: name });

/** Loads the widget file and returns the layout text that it hands to the phone. */
async function handedLayout(): Promise<{ layout: string; scope: ReadonlyMap<string, unknown> }> {
  const compiled = await transformWithOxc(readFileSync(join(ROOT, WIDGETS), "utf8"), WIDGETS, {
    jsx: { runtime: "classic", pragma: "h", pragmaFrag: "Fragment" },
  });
  const layouts: string[] = [];
  const names = new Set<string>();
  const real = new Map<string, object>([
    ["@openbot/contracts/runtime-values", runtimeValues],
    ["./model/live-activity-open", liveActivityOpen],
    ["@openbot/team-client/live-activity-props", await import("@openbot/team-client/live-activity-props")],
  ]);
  const stands = new Map<string, object>(
    Object.entries({
      "expo-widgets": { LiveActivity: class {}, widgetsDirectory: FOLDER },
      "expo-widgets/build/ExpoWidgets": {
        default: {
          LiveActivityFactory: class {
            constructor(_name: string, layout: string) {
              layouts.push(layout);
            }
            getInstances() {
              return [];
            }
          },
        },
      },
      "expo-file-system": {
        Directory: class {
          list() {
            return [];
          }
        },
        File: class {
          exists = false;
          textSync() {
            return "";
          }
          write() {}
          writeSync() {}
        },
        Paths: { document: "/documents" },
      },
    }),
  );
  const load = (specifier: string, wanted: readonly string[]): object => {
    const module =
      real.get(specifier) ?? stands.get(specifier) ?? Object.fromEntries(wanted.map((name) => [name, named(name)]));
    // What the layout names, it finds beside it in the widget: the components and the modifiers.
    if (specifier.startsWith("@expo/ui/")) for (const name of wanted) names.add(name);
    return module;
  };
  const script = compiled.code
    .replace(/^import\s+(\w+)\s+from\s+"([^"]+)";$/gmu, 'const $1 = load("$2", []).default;')
    .replace(/^import\s+\{([^}]*)\}\s+from\s+"([^"]+)";$/gmu, (_, list: string, specifier: string) => {
      const wanted = list
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "");
      return `const {${wanted.join(",")}} = load("${specifier}", ${JSON.stringify(wanted)});`;
    })
    .replace(/^export const /gmu, "const ");
  const agentLiveActivity: () => unknown = new Function("load", `${script}\nreturn agentLiveActivity;`)(load);
  agentLiveActivity();
  const scope = new Map<string, unknown>(
    [...names].map((name) => [name, name.charAt(0) === name.charAt(0).toUpperCase() ? name : named(name)]),
  );
  const [layout] = layouts;
  if (layout === undefined) throw new Error("The widget file handed the phone no layout.");
  return { layout, scope };
}

/** The JSX of the layout, kept as plain values to look through. */
const h = (type: string, props: object | null, ...children: unknown[]) => ({
  type,
  props: { ...props, children },
});

/** Every picture that the layout draws from a file, with the modifiers on it. */
function pictures(value: unknown, found: { file: string; modifiers: string[] }[] = []) {
  if (Array.isArray(value)) for (const item of value) pictures(item, found);
  else if (runtimeValues.isDynamicRecord(value)) {
    const props = runtimeValues.isDynamicRecord(value.props) ? value.props : null;
    if (value.type === "Image" && typeof props?.uiImage === "string")
      found.push({
        file: props.uiImage.slice(FOLDER.length),
        modifiers: Array.isArray(props.modifiers) ? props.modifiers.map(String) : [],
      });
    for (const item of Object.values(value)) pictures(item, found);
  }
  return found;
}

const content = (avatar: string): AgentLiveActivityProps => ({
  mode: "working",
  label: "Working",
  symbol: "sparkles",
  tint: "#5e9efd",
  title: "Builder",
  detail: "Writing",
  compact: "1",
  compactTint: "#5e9efd",
  footer: "",
  detailLines: 2,
  detailMarkdown: false,
  rows: [],
  avatar,
  tapUrl: "e6code2://open",
  buttons: [],
  agents: [],
  agentCount: 1,
  listUrl: "e6code2://agents",
  moreLabel: "",
  appName: "E6 Code 2",
  staleLabel: "Stale",
  staleDetail: "",
});

/** Whether the layout cuts every drawing of this file to a circle: `null` when it never draws it, or not alike. */
async function circled(file: string): Promise<boolean | null> {
  const { layout, scope } = await handedLayout();
  const environment = new Map<string, unknown>([["h", h], ["Fragment", "Fragment"], ...scope]);
  const run = new Function(...environment.keys(), `return ${layout};`)(...environment.values());
  const drawn = pictures(run(content(file), { isStale: false, colorScheme: "dark" })).filter((p) => p.file === file);
  const cuts = new Set(drawn.map((p) => p.modifiers.some((modifier) => modifier.startsWith("clipShape:"))));
  return cuts.size === 1 ? [...cuts][0] === true : null;
}

describe("the widget's pictures", () => {
  it("shows the picture that the phone drew as it is, for all four moods, under the name the computer writes", async () => {
    expect(LIVE_ACTIVITY_MOODS).toEqual(["working", "responded", "failed", "waiting"]);
    for (const mood of LIVE_ACTIVITY_MOODS)
      for (const [seed, hue] of [
        ["agent one", 215],
        ["agent-2:face:7", null],
      ] as const)
        expect(await circled(liveActivityDrawnAvatarFile(seed, hue, mood)), `${seed} ${mood}`).toBe(false);
  });

  it("still shows as it is a drawing saved before the rename, which a running activity may name", async () => {
    expect(await circled("avatar-bloub-agent_20_one-215-working.png")).toBe(false);
  });

  it("cuts a photo to a circle, also of an agent or server whose name holds the word", async () => {
    for (const file of ["avatar-server_2d_1-agent_2d_a-v3.png", "avatar-s-drawn-v1.jpg", "avatar-s-bloub-v1.jpg"])
      expect(await circled(file), file).toBe(true);
  });

  it("is saved by the phone under the very name that the computer writes", () => {
    const hook = readFileSync(join(ROOT, "apps/mobile/src/features/live-activity/use-live-activity.ts"), "utf8");
    expect(hook).toContain("liveActivityDrawnAvatarName(agent.avatarSeed, agent.avatarHue, mood)");
    expect(hook).not.toContain('liveActivityFileName(["drawn"');
  });
});
