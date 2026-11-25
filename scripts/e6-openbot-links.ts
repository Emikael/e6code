import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Finds OpenBot's website, community, social and upstream-repository links in source files (SVC-1, T8). A line is
 * checked as written and again with its percent-encoding undone, so an encoded link does not hide.
 */

/** OpenBot's sites: openbot.run and openbot.site, with any sub-domain. */
const OPENBOT_SITE = /\bopenbot\.(?:run|site)\b/iu;

/** The upstream project's repository on any GitHub host, and the release asset host that serves its files. */
const UPSTREAM_REPOSITORY = /nightly-labs|objects\.githubusercontent\.com/iu;

/**
 * The community and social addresses of OpenBot that the app used to open: the Discord invite, its X, Threads,
 * Instagram, TikTok, Facebook, LinkedIn and Reddit pages, the X feedback and message addresses, and the contact mail.
 */
const OPENBOT_COMMUNITY = new RegExp(
  [
    String.raw`discord\.openbot`,
    String.raw`x\.com/(?:OpenBot_|norbertbodziony)`,
    String.raw`twitter\.com/(?:OpenBot|norbertbodziony)`,
    String.raw`norbertbodziony`,
    String.raw`threads\.com/@openbot`,
    String.raw`instagram\.com/openbot`,
    String.raw`tiktok\.com/@openbot`,
    String.raw`facebook\.com/profile\.php\?id=61595425259628`,
    String.raw`linkedin\.com/company/openbot`,
    String.raw`reddit\.com/r/OpenBot_`,
    String.raw`Feedback\s*for\s*OpenBot`,
    String.raw`hello@openbot`,
  ].join("|"),
  "iu",
);

function decoded(line: string): string {
  let text = line;
  for (let round = 0; round < 3; round += 1) {
    try {
      const next = decodeURIComponent(text);
      if (next === text) break;
      text = next;
    } catch {
      break;
    }
  }
  return text;
}

export type LinkKind = "site" | "repository" | "community";

/** The kinds of OpenBot link on one line, as written or once decoded. */
export function openBotLinkKinds(line: string): LinkKind[] {
  const forms = [line, decoded(line)];
  const kinds: LinkKind[] = [];
  if (forms.some((form) => OPENBOT_SITE.test(form))) kinds.push("site");
  if (forms.some((form) => UPSTREAM_REPOSITORY.test(form))) kinds.push("repository");
  if (forms.some((form) => OPENBOT_COMMUNITY.test(form))) kinds.push("community");
  return kinds;
}

export interface LinkHit {
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly kinds: LinkKind[];
}

const EXTENSIONS = /\.(?:ts|tsx|json|css|md|html)$/u;
const SKIPPED_NAMES = /\.(?:test|stories)\.tsx?$/u;

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(path);
    return EXTENSIONS.test(entry.name) && !SKIPPED_NAMES.test(entry.name) ? [path] : [];
  });
}

/** The source files (not tests or stories) under the given folders, as paths relative to the repository root. */
export function sourceFilesUnder(root: string, folders: readonly string[]): string[] {
  return folders
    .flatMap((folder) => files(join(root, folder)))
    .map((path) => relative(root, path).split("\\").join("/"));
}

/** Every line with an OpenBot link in the source files under the given folders of the repository. */
export function scanForOpenBotLinks(root: string, folders: readonly string[]): LinkHit[] {
  return folders
    .flatMap((folder) => files(join(root, folder)))
    .flatMap((path) => {
      const file = relative(root, path).split("\\").join("/");
      return readFileSync(path, "utf8")
        .split("\n")
        .flatMap((text, index) => {
          const kinds = openBotLinkKinds(text);
          return kinds.length === 0 ? [] : [{ file, line: index + 1, text: text.trim(), kinds }];
        });
    });
}
