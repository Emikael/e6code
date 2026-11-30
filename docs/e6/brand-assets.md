# Brand assets: no OpenBot art ships (T11, ENG-345)

Requirements: BRAND-1, LIC-1. Design handoff: `Shared/e6/design/brand/final/` (mark C · Loop, accent E6 Iris, Visor avatars). Stage plan: `Shared/e6/tasks/t11-stage-plan.md`.

## 1. The check (`scripts/e6-brand-assets-check.ts`)

| Run | What it reads |
|---|---|
| `bun run check:assets` (CI calls it) | The image folder rule as before, then **source mode** |
| `bun run build`, then `bun scripts/e6-brand-assets-check.ts --built out` | Source mode and **build mode** |
| add `--final` | Also fails while a pending list that the run reads is not empty (the release condition) |
| add `--print-pending` | Prints what is found, read only, for a person to paste into the manifest |

- **Old art** means, in both modes: the contents of a file on the Designer's denylist or of one of the Bloub package's 45 pictures; another PNG or WebP with the picture of one (below); or one of the shapes and names of section 2.
- **Source mode:** no tracked file under `build/`, `src/renderer/src/assets/`, `src/renderer/stories/assets/`, `packages/ui/src/assets/` or `resources/` (which the package takes as its resources; added to the handoff's four) may hold old art, under any name. In a text file (one with no NUL byte) the `data:` URIs are decoded too, and the shapes and names are searched; they are searched in every file name. No desktop package (`package.json` and `packages/*/package.json`) may depend on `@norbert_bodziony/bloub` in any dependency list: a build folder does not show what the package would ship from `node_modules`. The parked apps and the root's version catalog may name it.
- **Build mode, completeness:** the folder must hold every file that the entries of `electron.vite.config.ts` build (the check reads the config: 5 main, 3 preload, 7 pages), every file that a built page names in a `src` or `href`, and each configured page must load a script. A dev run writes only the main and preload bundles into `out/`.
- **Build mode, content:** every file is hashed and its picture compared. In every `.js`, `.cjs`, `.mjs`, `.css`, `.html` and `.svg` file, every literal `data:` URI is decoded (base64, also percent-escaped, wrapped or unpadded; percent-encoded text; a URI inside another, three deep), and compared the same way (the build inlines small assets). The shapes and names are searched in file names, in those text files and in the decoded contents.
- **Pages and drawings, in both modes** (`.html`, `.htm`, `.xhtml`, `.svg` and `.xml` files, and decoded contents that start with `<`) are also read as a browser reads them: jsdom, a development dependency the repository already had, parses them, so HTML character references in attribute values and text are decoded, and a URI that is a whole attribute value loses its tabs and line breaks. The shapes and names are searched in the parsed document written out again. What the text and the parsed page both hold is counted once; the larger count stands.
- **Denylists:** `scripts/e6-openbot-art-denylist.sha256` is the Designer's file, unchanged. It has 82 names and 77 distinct contents (some art ships under two names), so a finding names the first desktop path of its content. `scripts/e6-openbot-art-pictures.sha256` adds one picture hash for each of its 44 PNG and 28 WebP names. It is made from the files at `567cb1f8`, each first compared with the Designer's hash: `bun scripts/e6-brand-assets-check.ts --print-pictures 567cb1f8`. The check and a test pin both files. A test also recomputes the picture hashes of the old PNGs that the parked apps and `scripts/hosting` still hold.
- **Picture hashes** (`scripts/e6-image-hash.ts`, `node:zlib` only):
  - A PNG is hashed by its size and decoded RGBA pixels, so other metadata, compression, row filters or a lossless change of storage (palette, RGB, grey, 16-bit by its high byte) gives the same hash.
  - A WebP is hashed by its compressed picture data (`VP8 `, `VP8L`, `ALPH`, `ANMF`), so a change of metadata or container gives the same hash. **Another encoding of the same picture does not**: that needs a WebP decoder, which is a new dependency. All 28 old WebP files are lossy with alpha.
  - A PNG or WebP that cannot be read fails as `unreadable`. That includes an interlaced PNG and an animated one (any `acTL` chunk), whose other frames the hash would not see: no asset or build file here is either.
- **The Bloub package's pictures** (added in 11f): `scripts/e6-bloub-art.sha256` is the Designer's `bloub-assets.sha256`, unchanged, the 45 WebP files of the package, 0.7.0. `scripts/e6-bloub-art-pictures.sha256` holds a picture hash for each, made once from the installed files after each matched the Designer's hash. The check reads both lists with the others, and a test pins them.
- **Held for the legal read** (`held` in the manifest, added in 11f): a block of legal text that waits for G1, with its first line, the SHA-256 of the whole block and the reason. A block runs to the next line that starts "This product includes " (or the end), without its trailing blank lines. The check fails when anything in a recorded block changes, copyright and licence text included (the first version only looked for the first line, which the Reviewer showed to pass with the rest removed), when the block is gone (take the record off), and when `NOTICE` names Blobatar without a record. The G1 legal read (2026-11-30, ENG-354) removed the one recorded block, the Blobatar credit, so the list is empty now. `--final` allows a recorded block.
- **Pending lists** (`scripts/e6-brand-assets-manifest.json`): `source`, `packages` and `built`, each listed exactly. A finding that is not listed fails, and so does a listed one that is no longer found, so each stage must take off what it replaced. No patterns and no allowed list. A shape or name is listed as `signature <file> <id> x<count>`, and denylisted contents in the build carry their count too, so another file or another use fails. In a build path, the content hash at the end of an asset or chunk name is written `*`, so a rebuild keeps the entry; two chunks with one name share an entry, and their counts add.

## 2. Shapes and names

"At the start" means a build of `567cb1f8`, before any replacement.

| Id | What it is | At the start |
|---|---|---|
| `eye points` | OpenBot's scribble eye | in the renderer |
| `wordmark` | OpenBot's wordmark path | **never in the desktop build** (only the parked website imports it) |
| `tray title` | the old tray SVG's title | **never in the desktop build** (the SVG is in `build/`, which source mode covers) |
| `icon title` | `<title>OpenBot</title>` | **never in the desktop build** (same) |
| `body-lilac`, `fishing-still`, `fishing.webm`, `felt-pill-`, `felt-x-ball`, `ball-lilac`, `ball-mint`, `ball-pink`, `eye-left.webp` | plush asset names | in the renderer (`felt-x-ball`, `ball-mint` and `ball-pink` joined the Designer's list on 2026-11-26 and were added in 11b) |
| `openbot-logo-production`, `openbot-logo-dev`, `openbot-logo-preview` | the old renderer logo images | not in the build (only stories, previews and a seed script import them) |
| `bloub` (any case; added in 11f) | the avatar package that Visor replaced: its code, file names and strings | in the main and renderer bundles of the build before 11e |

- The three that the desktop build never held, and the three logo images, are proved by synthetic samples in `scripts/e6-brand-assets-check.test.ts`, not by the real build. They stay as guards.
- **One exemption from the handoff's strings** (the Designer accepted it; the Reviewer asked to narrow it to CSS uses). The kept colour tokens hold the three logo names: `--openbot-logo-production`, `--openbot-logo-production-eye`, `--openbot-logo-dev` and `--openbot-logo-preview`. Exactly these four are exempt, in file contents only, in three forms: a declaration (`--openbot-logo-dev: …`), a `var()` reference, and a quoted string that is the token and nothing else, but not one that `url(`, `src=` or `href=` takes. The third form is not CSS text: it is how the app sets, removes and reads the property from a script (`setProperty`, `removeProperty`, the share image's colour reader). Without it, the build could never pass. A file name, a `url()`, a longer string, a comment and every other use fail. Three source comments that named a token in backticks were reworded, since a build keeps them.

## 3. What the check does not prove

- A resized or recoloured copy of old art, or a WebP encoded again, has other hashes. Only a kept file name or a listed shape would show it. A PNG that was saved with other pixels, also invisible ones under a clear area, is another picture.
- A picture inside an `.ico`, `.icns`, `.car` or video file is compared as a whole file only.
- It does not know how old `out/` is. Run `bun run build` first. It does not follow the `require` and `import` paths between scripts: a missing chunk that no page names goes unseen.
- A `data:` URI that the app assembles while it runs is not decoded, nor one whose text is spelled with CSS hex escapes. Character references are read in pages and drawings only, not in a piece of HTML that a script holds as a string, and an entity that an XML document type defines is not read.
- **Known limit, a follow-up (Reviewer, 2026-11-26):** the third exemption of section 2 accepts any quoted string that is exactly a token, so a bare `new URL("--openbot-logo-dev", …)` argument is exempt too. Narrow it to the property calls (`setProperty`, `removeProperty` and the colour reader `token()`). A file of that name in the build is still found, since file names are never exempt.
- Two chunks with the same name share one pending entry: art could move between them without a change of the count.
- Two folders that `electron-builder.yml` takes as extra resources are not checked: the generated voice runtime (`.openbot-build/voice/runtime`, not tracked) and `scripts/hosting`, which only the Linux package takes and which holds the old desktop logo (Linux is out of release 1). A test holds that list exact.
- **On ENG-339's list (E10), by decision of the Manager:** the check opens no archive. It does not read inside gzip files or `app.asar`, nor a packaged app's `Contents/Resources`. The release check for the packaged app belongs to E10.
- The handoff puts source mode in the pre-commit hook as an option; it is not there. It runs in CI through `check:assets`.

## 4. Decisions (Manager, 2026-11-26)

- **`NOTICE`, "This product includes Blobatar 0.2.0": the block stayed until G1** (the legal read). Extra credit was safer than missing credit. Bloub itself is gone since 11f. **G1 (maintainer, 2026-11-30, ENG-354): remove the credit.** The block and its record in the manifest are gone, and the check still fails when `NOTICE` names Blobatar with no record. `NOTICE` has no Bloub entry: it ships with the desktop app, which no longer ships Bloub. The parked apps still depend on it (MIT, Jérémy Perret), so the Manager added to the G1 read that an app which ships it needs the entry. **Waiver for QA:** the avatar handoff's QA check 24 and removal-list §6 expect no Blobatar block; both are waived **for that block only**.
- **QA check 23** (Manager, 2026-11-26): its search, `rg -n "@norbert_bodziony/bloub|bloub-avatar" src packages scripts`, may hit `scripts/e6-brand-assets-check.ts` and `scripts/e6-brand-assets-check.test.ts`, which must name the package to forbid it. It also hits `scripts/e6-bloub-art.sha256` and `scripts/e6-bloub-art-pictures.sha256`, the check's two lists of the package's pictures: each line carries the picture's path in the package, and the first is the Designer's file, byte for byte. The Manager accepted these two as part of the exception (2026-11-27), so the search may hit these four files. Any other hit fails.
- **Parked apps:** the old Bloub modules, the eye points and the wordmark path move to `apps/legacy-openbot-art/`. Only the parked apps and `scripts/marketplace-card-page.ts` import it; it is an excluded root of the brand manifest, and the build check proves that it does not ship.
- **Visor:** committed tests check data against the fixtures' index. The renderer is compared once with all 1,368 fixtures, without committing that comparison (stage 11d).
- **Dock and menu bar:** the evidence is the exact image files that the app loads (paths from the app's own functions, hashes matched to the handoff), drawn at Dock and menu-bar size. No screen capture. The real Dock and menu bar stay a manual check for the maintainer at the end of T11.
- **Page rail logo:** the macOS desktop rail shows no logo, so its screenshot comes from the web client's rail or its story.

## 5. Stage 11b: static assets, tokens, logo colours and the dev tint

- **Assets:** the app icons (production, dev, preview), the Icon Composer projects, the logo colour icons (lavender replaces white, which is now the default and uses the production icon), the menu bar icon, the DMG background and the three renderer logos are the handoff's files, byte for byte. `scripts/e6-brand-assets-handoff.sha256` lists their 57 hashes and `scripts/e6-brand-assets-handoff.test.ts` holds them and the exact folder contents. `scripts/generate-logo-color-icons.ts` is deleted.
- **Tokens:** the handoff's six patches, applied unchanged. The three logo tiles that turned dark in the light theme take `--openbot-paper`.
- **Dev worktree tint** (`src/main/development-worktree-icon.ts`): only tile pixels change. Tested on the rendered dev icon that the Dock gets: every pixel of the eye's circle and of the 6, and every black, white, grey or violet pixel, stays byte for byte, and no amber is left. One run inside Electron, with no window and a throwaway profile, gave the same pixels as the pure function.
  - **Change from the handoff** (for the Designer): it picks tile pixels by an RGB distance under 48 from the tile gradient. That leaves the tile's bright rim and its soft edge against the 6 amber (25,226 visible pixels failed the no-amber test). The tint picks tile pixels by their amber hue instead (hue 25 to 65 degrees, chroma 24 or more).
- **Re-export (Designer, 2026-11-26).** The first handoff's 12 `*-macos-safe-area.png` files had Display P3 values and no colour tag, so the Dock colours that the app sets itself would have looked duller. The Designer re-exported 31 of the 57 files (24 icons, 3 renderer logos, 4 `.ico`): the PNGs are 8-bit sRGB with an `sRGB` chunk, losslessly compressed; the Dock files are 1024 px with an 824 px tile; the other icons and the renderer logos are 512 px. The 1600 px Display P3 masters stay in the handoff, outside the repository. The pin list is the Designer's new one. The tint test takes the tile from the image width at the same ratio, and its pixel-count floors are the same shares of the canvas.
- **Size, in the repository:** the logo colour icons are 2.5 MB (24.6 MB in the first export), the six main icon PNGs 0.8 MB (8.1 MB) and the three renderer logos 0.25 MB (6.8 MB).
- `scripts/compile-macos-icon.ts` is unchanged. Run again, it writes the production Dock file at 1600 px in Display P3: tagged and correct, but larger, and the pin test then fails until the handoff's file is back.
- **On ENG-339's list (E10):** the Mac app also packages the 12 Windows and Linux icon PNGs, which macOS never loads (about 1 MB at most). Leaving them out means moving entries of `electron-builder.yml` from the shared list to the Windows and Linux sections, which only a packaged app can prove.

## 6. Stage 11c: the Loop logo and the end of the plush art

- **`AppLogo`** is the Loop, from the handoff's markup, shape and styles. Its motion stops under reduced motion; its blink is skipped, and its loops pause, while AmbientMotion pauses or the logo is off screen (a local observer; the shared attribute now lives in `@openbot/brand/ambient-motion`). The off-screen selector of the handoff's styles was weaker than the loops it should pause, so they ran on; it is now as specific as they are. jsdom does not apply styles, so the motion gating is proved in a real renderer: once in a hidden Electron window for 11c, and **as a step of the 11g end-to-end run**. An interactive logo takes its name from the caller, in all 15 languages (`common.animateLogo`; a native review is on ENG-371).
- **The share cards** draw the logo as a standalone SVG, which gets no styles, so they set every fill and the iris's rest pose themselves (the handoff named only the 6 and the pupil). A one-off render matched the handoff's idle still in every pixel.
- **Loaders and empty states:** `PlushLoader` (same props, plus `logoVariant`), the global search and the empty Marketplace search show the look-around Loop in the build's logo, which each app screen reads from the app info and passes down; without it they show the regular logo. The web client's first loading screen passes its own build type. The stories' video is the handoff's clip.
- **Server tile** (`@openbot/brand/server-tile`, `ServerTile`): flat, with a monogram; the picker chooses a colour only. The saved shape is not shown, and a new colour or Auto keeps it, so no stored choice is lost (Reviewer; this replaces the handoff's "writes" line, which replaced the shape). In the 20 px server menu mark the monogram is set to the smallest text size, 13 px. The tile's radius and font are fallbacks, so a list can set them on a wrapper; checked once with computed styles in a hidden Electron window.
- **Sidebar badges:** flat pills, an X for a failed routine and three Iris dots. The felt tokens are gone; the parked mobile badge reads the accent tokens.
- **Parked art** (`apps/legacy-openbot-art`): the old logo's eye points and the wordmark. Only parked apps and `scripts/marketplace-card-page.ts` import it. The brand check lists it as an excluded root, and this check's `eye points` and `wordmark` signatures show that no build holds it.
- **Kept until the Bloub styles go (11e, 11f):** `SidebarPlushRingFilters` and its style, which `channel-avatar.css` still uses for Bloub avatars, and `serverPlushColor` and `serverPlushHex` in the Bloub module, which the parked mobile app imports.
- **Pending lists:** `source` and `built` are empty. `packages` keeps the three Bloub dependencies, which 11f removes.

## 7. Stage 11d: the Visor avatar's data

- `@openbot/brand/visor-avatar` is the handoff's normative reference: the choices from the seed and hue, the colours, the face search over 640 faces, the moods and activities, and the static SVG. The avatar hues and step activities come from the contracts; the picker's colour choices moved here, with the Visor hue colours. Nothing in the app imports it yet (11e), so the build is unchanged.
- **Committed tests** are data only (`src/renderer/src/visor-avatar.test.ts`): the resolved choices of all 1,368 fixtures (a compact copy of the handoff's index, rebuilt entry for entry before it was written), all 640 faces reached by the search, and the head colour rules.
- **One-off comparison, not committed:** the port's static SVG is the handoff's golden file, byte for byte, for 1,368 of 1,368; its size-independent SVG, face seeds and derived colours equal the reference's. Evidence: `11d-visor-port-comparison.txt`.

## 8. Stage 11e: Visor in the app

- **The avatar.** `AgentAvatar` draws Visor. Both layer sets (64 and 16 px) come from the shared drawing, and the avatar's own width picks one. A new face replaces only the face, so the scan line keeps sweeping.
- **Motion.** One variable, `--visor-play`, says whether the loops run. They hold off screen, with the window in the background, with reduced motion and with still faces. The breathing holds with them; before this stage's measurement it went on off screen and with still faces.
- **Picker and first agent.** The plush and flat choice is gone. The picker has an accessory row, shuffle changes shape, accessory and expression, and the twelve first-agent faces are the handoff's.
- **Colours.** An agent's colour is used only as `#rrggbb`; it can come from another computer, and the static avatar is built as SVG text. An agent on the automatic colour gets a new head colour, and so a new name colour. Names, pills and channel activity names keep the hue and move only the lightness. Solid own-message bubbles take the text colour that contrasts more.
- **The SVG as text** (Reviewer, with the 11d approval). A label, which can be an agent's name, is escaped, and the characters that XML cannot hold are dropped. Each picture names its own clip paths; a caller's prefix must be a plain id. So the byte comparison with the golden files now passes the reference's prefix, `visor`, and is still 1,368 of 1,368. No caller passes a label today. The handoff's reference module has neither rule.
- **Context styles.** Four rules that zoomed or shifted the old art are gone; with them, the marketplace skill picker row drew a stretched picture and the message mention chip a shifted one.
- **Splash and recovery window.** The pile is six Visor faces (`@openbot/brand/visor-crew`); physics and timing are unchanged. The recovery window shows the still Loop mark, drawn from the logo's own geometry, so its content policy no longer allows images.
- **Parked auth app:** only its imports, one avatar shape and its avatar stylesheet changed, so that it typechecks and draws one layer set. It was not built or looked at.
- **Left for 11f:** `ui/bloub-avatar.tsx` and the brand's Bloub modules (nothing in the desktop app imports them), the Bloub packages and their `optimizeDeps` entries, `scripts/marketplace-card-page.ts`, and `liveActivityBloubFile` in the team client.
- **Committed tests** assert data and behaviour: the colour guard, one geometry for the app and the static picture, the first-agent faces, the picker's seeds, bubble contrast and the splash crew.
- **Real-renderer check, not committed** (hidden Electron window, real components and stylesheet; to be repeated in 11g):
  - motion: every loop, blink and face change under each of the conditions above, hover, and the pointer limit (at most 1.8 picture units);
  - contrast from painted pixels, 17 colours in both themes: the lowest is 6.47 for a dark name, 5.32 for a light name, 5.14 for a dark pill and 4.71 for a light pill, and the text colours equal the samples in the handoff's `contrast.json`;
  - pictures: 1,330 of the 1,368 golden files against the component. 1,191 pairs match within 8 levels; the other 139 differ by at most 5 edge pixels, and the golden picture drawn twice gives the same list.
  - in context: in nine places the picture fills its box with no shift, and a 16 px chip shows the small layer set;
  - Evidence: `11e-renderer-check/`.

## 9. Stage 11f, first part: how the avatar sits in its box

- **Size** (Designer, spec §4 "Framing in the avatar box"): the picture is 120% of the avatar box with no shift. The old art's zoom and its 37 `--agent-avatar-optical-offset` settings are gone.
- **Centring needed more than the spec's rule.** A grid row sized by its content grew with the 120% picture, so the picture came out 120% wide by 144% tall and the head hung a tenth of the box too low. The old shift had hidden this. The avatar box and the marketplace tile now have one cell of their own size; a drawn person avatar keeps its grid; a message mention, which is not a grid, centres with margins and no longer clips what rises past its icon box.
- **Still pictures** (Designer, spec §4 "Still pictures"; a later commit of this stage): a composer mention takes 120% of its icon box, as the same mention does once sent; a photo keeps 100%. The agent template card draws the Visor at 360 px, centred in its hero. The marketplace share card stays at 100% of its 540 px slot. Measured: both mentions draw a 13 px head, nothing is cut, and the composer's height is unchanged.
- **Not changed:** the workflow presence circle keeps its own 100% rule.
- **Measured, not committed** (hidden Electron window, real stylesheet): sidebar, conversation, Dynamic Island and agent settings stories, and a page with the mention chip and marketplace places drawn with a pill head and an antenna. Every avatar there is 120%, square, centred, and no ancestor cuts its head or accessory. Evidence: `11f-framing-check/`. The real window is for 11g (QA 14b).

## 10. Stage 11f, second part: Bloub leaves the desktop app

- **Packages and settings:** the root, brand and ui packages no longer list `@norbert_bodziony/bloub`; the version catalog keeps it for the parked apps. It left `bunfig.toml`'s release-age exclusions, both `optimizeDeps` lists and a sentence of `CONTRIBUTING.md`. `bun.lock` changed only in which packages list it (`bun install --lockfile-only`).
- **Modules:** `bloub-avatar.ts` and `bloub-avatar-motion.ts` moved to `apps/legacy-openbot-art/`, which now declares Bloub and the contracts. The unused `ui/bloub-avatar.tsx` is deleted. The phone app imports the moved modules.
- **Parked auth app:** its Vite config lost the Bloub server-build plugin and the `optimizeDeps` list; nothing in it imports Bloub since 11e. It typechecks; it was not built.
- **A value the phone sees:** the file name of an agent's drawn picture in live activities held `bloub`. The helper is now `liveActivityDrawnAvatarFile` and the name part `drawn`, with the phone app's own use changed together. A phone app built before this change would show no drawn avatar; E6 has released none.
- **The phone's widget** (Reviewer, a fix on top of 11f): it shows a drawn picture as it is and cuts a photo to a circle, by the start of the file name. It still looked for the old start only, so every new drawing was cut. It now takes the shared `LIVE_ACTIVITY_DRAWN_AVATAR_PREFIX` through its layout's props (the layout runs alone in the widget and can name nothing outside itself), and also the old `avatar-bloub-`, which a running activity may still name. **Of the live activity naming, that legacy read in the parked widget is the one place in app code that keeps "bloub".** Its test, `apps/mobile/src/features/live-activity/live-activity-widget-avatar.test.ts`, spells it too (and puts the word in one made-up photo name). Neither matches QA 23's search, and the desktop's `src` and `packages` hold no "bloub" at all, tests included. Elsewhere the parked apps still use the Bloub package, and `scripts/` keeps the check with its lists and record and the phone stubs of `live-activity-server-mute-e2e.ts`. That test runs the layout that the real widget file hands the phone, with the phone's libraries stood in for; the phone app itself was not built or run.
- **Share card script:** `scripts/marketplace-card-page.ts` draws the agent with Visor. It still draws the old logo's eyes and the old name; the parked art list above covers the eyes.
- **Proof:** with the new rules, the build from before Visor fails with the 45 files and the name in four bundles, and `--final` failed on the three packages before the removal. Afterwards both pass with empty lists. Evidence: `11f-bloub-removal/`.

## 11. Stage 11g: what proves what

The live steps run only on a new profile, and are required there, so also in the release gate's first phase. They cost at least two more short provider turns (a second agent, and a sent mention that names it).

**First run** (`--fresh-profile`, at `55d7e0be`): 43 of 45 steps passed. `visor-settings-avatar` and `visor-screens` failed. A provider update pop-up, which comes from what is installed on the computer and stays until closed, covered the settings avatar; it most likely took the click too (the saved error is cut short). That run's results for the avatars are no proof: it also measured and photographed the covered avatar as if shown, and the Reviewer found that the framing and motion checks could pass wrongly.

**Second run** (a trial, `--fresh-profile` at `c04a74a8`): 45 of 45 steps passed, with all nine Visor screenshots (`11g-fresh-profile-run2/`). It met the rules below up to the paint rule, **only on the plain path**: in every place nothing was judged after scrolling, covered, blank or in error, so those paths have not run in the app. An update pop-up was on the screen before the avatar steps and gone from their screenshots. The first-agent screen counted 17 avatars where run 1 counted 18: the fourth suggestion card lies past its list's edge, wholly out of sight, and is no longer counted. The whole `run.sh` also ran as a trial (`11g-runsh-trial/`).

**Third run** (a trial, `--fresh-profile` at `a176bc77`): 44 of 45 steps passed (`11g-fresh-profile-run3/`). It was the first run in the app of the named avatars, the mask count, the binding of each motion read to its start, the pop-up count and the narrower wording of the verdicts. `visor-settings-avatar` failed on the mask count alone: the settings avatar and all 29 in the picker were counted as masked; their other readings were as expected, and the other nine reads counted none. The run recorded counts, not which element had the mask; on the settings component page, the same counts come from the settings panel's scroll fade.

**Release gate** (`--release-gate`, at `4ef980cc`): passed, with 43 of 43 steps in its first phase and 21 of 21 in its second (`11g-release-gate-4ef980cc/`). In it the check of both sides of a named box and the measurement of the settings panel's scroll fade, both described below, ran in the app: the settings avatar read 62 × 62 px, it and all 29 picker avatars were under the fade and clear of it, and no read counted a masked or a faded avatar. No avatar was scrolled into view, so the judging of a cut avatar where it is shown after scrolling did not meet a fade in the app; unit tests and a component page cover it (`11g-round4/`).

Each live verdict claims only what it measures: geometry, paint, presence and motion state. What a screen looks like rests on the screenshots, the Designer and QA.

- **Seen:** the framing and motion checks count only an avatar that a person can see: not hidden, not wholly clipped or scrolled away, and not under something else. **One that is on screen with something else over it fails its framing step**, however many others are clear. Covered is judged at the middle of the part on screen, just after each picture rather than in it.
- **Blank:** a box that is on screen and shows neither a photo that has loaded nor a Visor head with a drawn shape fails its step, however many others are fine; a missing, hidden or see-through picture shows nothing. A head counts as drawn only if one of its shapes can put something down: a fill, or a stroke with a width, in a colour that is not wholly see-through. A stroke that is merely there does not count, since the app gives each head's shape a transparent one until a place colours it. A box that is hidden, has no size or is clipped away as a whole is not on screen. The photo step waits for its image to load before the screenshot. In a hidden window on real avatars the earlier probe passed all seven blank cases, and this one fails them (`11g-probe-real-renderer/blank-result.txt`); the app's own components show no blank box.
- **Cut:** the head and what it wears are measured against the window and the inside edge of every ancestor that clips, also one whose edge the avatar's own box crosses. Where a list that scrolls cuts the drawing, the list is scrolled to show it, the avatar is judged there (covered too) and the list is put back, all in one pass of the page's code; a box that only hides what runs over it is never scrolled, and an avatar that cannot be shown whole is cut. The step's detail and `visor-measurements.json` say how many were judged that way. One that is scrolled out of its list as a whole is not in the picture and is not counted. On the app's own picker this counts all 25 avatars that show, 4 of them after scrolling, none cut, and leaves every list where it was (`11g-probe-real-renderer/stories-result.txt`). It replaces a rule that left such an avatar unjudged. Where every list stands is written down before the first scroll, so an error on the way still puts all of them back, and the step fails. It also fails when a list does not go back. From then on the run takes no screenshot at all, and the same holds after a place that could not be read and after agent settings that could not be closed. With the outer of two lists made to throw, the earlier probe left the inner one moved (`11g-probe-real-renderer/restore-result.txt`).
- **Named avatars:** four must each be found alone and pass every check above, whatever else a place has to spare, with each side of the box the designed size give or take 1 px and the two sides within 0.5 px of each other: the first-agent preview (72 px; the run's window is wider than 800 px, below which it is 62), the chat header's (18), the settings avatar (62) and the mention inside the message that was just sent (16), found by its words.
- **Masks:** **one mask does sit above avatars that a step reads: the agent settings panel's scroll fade**, over the settings avatar and the picker while the settings are longer than the panel. A `clip-path` on an avatar or above it fails its step, and so does every other mask, since neither is measured. The one that is measured is that fade (Manager): the `scroll-fade-*` rules of `auth.css` on the settings panel's scroller (`.settings-panel-content`), computed as a vertical gradient that is clear at each edge that the scroller's classes name and opaque 18 px in from it, laid once over the scroller's whole box, on a scroller drawn at its laid-out size. An avatar under it passes only if the part of its box on screen, and all that it draws, are inside that box and clear of each faded 18 px. **Band overlap is judged at the avatar's judged position** (Manager), as a cut is: where it stands, or, for one that is cut and that the check therefore scrolls a list to show, where it is shown after that scroll. So one that was cut and in a band when the picture was taken passes if it is clear where it is judged. On a scroller that the check itself scrolled, both edges count, since its classes are still those of where it stood. The same fade on any other element fails. A failure names the element (its tag and two class names, three elements at most), and a passing place says how many were under the fade. The sidebar list's own fade is two layers, so **a run whose sidebar list scrolls fails there** (Manager; tried on the sidebar's component page). On the settings component page, with the panel as tall as in the app and scrolling, the earlier rule rejects 1 and 29 avatars as run 3 did, and this one passes them, in both themes. It fails an avatar 20 px into the top fade, the same fade on the outer panel, and a `clip-path` or another mask above the avatar; at 30 px, where the panel's edge also cuts the avatar, it is scrolled into view, judged there and passes (`11g-round4/`). **Corrected:** this section said that no mask sat above an avatar that a step reads on a new profile. That was wrong. The component page had not shown the fade, since its panel grew to fit its settings and did not scroll.
- **The drawing's own frame:** a still picture clips what leaves its 100-unit frame, and the check measures from the avatar's box outwards. In 2,480 pictures (all 640 faces at both layer sets, and every shape and accessory in every mood and activity) no shape reaches past 3 to 97 across and 1.6 to 88 down, apart from shapes that the picture itself clips to the head or the screen (`11g-geometry/`). So today's drawing cannot be cut that way.
- **Motion:** one shown avatar, the settings avatar, is chosen once and read in all three conditions; the step fails when it is not shown at the start or the end of a watch, or was replaced. Each read counts only for the watch that the page said it started, and the page must ask for less motion, at the start and at the end, in the reduced-motion watch and in no other.
- **Update pop-up:** the run closes it with its close button, never its update button, before each screenshot, before the picker click and before each motion watch, and a screenshot with one over it does not count. A test holds the two selectors to the app's own pop-up.

| What | Proved by |
|---|---|
| Onboarding | live: `fresh-onboarding`, `brand-onboarding` |
| Agent creation with Visor | live: `visor-first-agent` |
| Sidebar, conversation, 62 px settings avatar and picker, with size, centring and clipping (QA 14b) | live: `visor-sidebar`, `visor-chat`, `visor-settings-avatar`; numbers in `visor-measurements.json` |
| Composer mention against the sent one (QA 14c) | live: `visor-mention` |
| Light theme, a photo avatar | live: `visor-light`, `visor-photo` (sidebar only) |
| Motion while focused, in the background, with reduced motion | live: `visor-motion`, the settings avatar (focus and the motion setting are emulated) |
| The logo and avatars off screen, on screen and back; avatars with still faces | `bun scripts/e6-offscreen-motion-e2e.ts`: asserts in a hidden window, writes `.openbot-build/e6-offscreen-motion/<run>/verdict.json` and exits 1 on a wrong state. It looks every 100 ms through each watch; the scan line's track must be there in every watch. The endless-loop rule applies across the three phases of the scroll (on screen, off screen, back), since still faces removes the avatars' loops on purpose: in those phases each item must have exactly its named loops in every look, and each loop is judged on its own, running in every look on screen and back and paused in every look off screen. Its five planted faults must fail. Three passed an earlier check: a loop that runs for a moment mid-watch, a loop that is gone instead of held (`11g-offscreen-round/`), and the working avatar's breathing held all through while its scan line runs (`11g-round4/`). A new profile has no list that scrolls |
| Pointer limit; the logo's click and pointer motion, and its pause in the background and with reduced motion | hidden window, printed numbers: `11e-renderer-check/`, `11c-offscreen-motion-check/` |
| Name and pill contrast from painted pixels | hidden window, `11e-renderer-check/`: a capture of a normal window is converted to the display's colour profile |
| Every screenshot taken (not what it shows) | live: `visor-screens` |
| Rail logo | hidden window, `11g-hidden-window-checks/`: the web rail's story. The macOS desktop rail has no logo, and the web client runs only in the parked auth app |
| Ring around a head | hidden window, `11g-hidden-window-checks/`, drawn on purpose; the app's own places are not forced |
| Dynamic Island (QA 14b), splash pile, recovery window | hidden window, `11e-renderer-check/` and `11f-framing-check/`: other windows, or states that the run cannot force |
| Agent template card (QA 14c) | hidden window, `11f-framing-check/`, the app's own function: publishing is off without central services |
| Marketplace share card (QA 14c) | its script, `11f-bloub-removal/` |
| Dock and menu bar | `scripts/e6-dock-tray-evidence.ts`: the exact files, by the app's own paths, against the Designer's hashes, then drawn. The hash part also runs as a test. The real Dock and menu bar stay a manual check |
| **Not covered:** the Marketplace skill picker in the app (QA 14b) and a real Marketplace dialog | Marketplace shows only Apps in this build; the other agent list there opens from an app's access settings, which the run does not set up (read in the source, not tried). Only rows drawn by class, `11f-framing-check/` |

The hidden-window checks run in order with `11g-hidden-window-checks/run.sh`. It stops when the off-screen check fails; the rest of it prints numbers that a person reads.

**Accepted limit** (Manager): the Marketplace skill picker and dialog stay uncovered, for QA to judge.

**Unproved.** No check covers these; none of them is claimed by a verdict.

- A loaded photo that is wholly transparent counts as shown. The run's own photo step plants a drawn one.
- Covering is read at the middle of the part on screen: something over another part of the avatar, as badges are by design, or something with `pointer-events: none`, is not seen.
- The screen may change between a screenshot and the measurement that follows it.
- In the live motion step: an avatar hidden and shown again within a watch; CSS transitions under reduced motion (only animations are counted); an animation that has ended before the read at the end of a watch (blinks are counted all through); `data-blink` switching while its animation is turned off, which counts as a blink.
- In paint: a `url()` fill or stroke that points at nothing or at something transparent counts as paint; a mask, clip or filter inside the drawing that removes it is not seen; neither is a colour that matches what lies behind it.
- A box that is missing, hidden or has no size is not on screen. Only a named avatar or a place's least count notices it.
- A later drawing that leaves its 100-unit frame would be cut inside a still picture without the check seeing it.
- The ring around a head, a stroke that a place colours, is not measured: the boxes that the check reads leave strokes out, and the frame was measured without the app's stylesheet. A cut ring is not seen.

**Known leftover, the share card script** (`scripts/marketplace-card-page.ts`): left as it is for T11 (Manager, who records it as a task for when Marketplace publishing returns). It still draws the "OpenBot" name and the old logo's eyes. No shipped file of the desktop app comes from it: the build does not hold it, electron-builder's `files` and `extraResources` do not take it, and no card is a tracked file. Its cards go to a Marketplace server (`scripts/review-agents.ts`, `scripts/review-skills.ts`) or to a folder that the person names.

## 12. Asset inventory, old against new

Every file of the denylist, with what replaces it and the stage that does it. The 45 files of the Bloub package have been in the check since 11f; Visor replaces them.

| Old OpenBot file | E6 replacement | Stage |
|---|---|---|
| `apps/auth-api/public/apple-touch-icon.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/auth-api/public/favicon-32x32.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/auth-api/public/favicon.ico` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/auth-api/public/icon-192x192.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/auth-api/public/icon-512x512.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/auth-api/public/openbot-social.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/mobile/assets/icons/android-adaptive-background.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/mobile/assets/icons/android-adaptive-eyes.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/mobile/assets/icons/app-icon.icon/Assets/eyes.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/mobile/assets/icons/app-icon.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/mobile/assets/icons/notification-icon.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `apps/mobile/assets/splash/eyes.png` | kept: parked app, out of release 1; not covered by the rule | later |
| `build/dmg-background.png` | `build/dmg-background.png` (Loop, same name) | 11b |
| `build/dmg-background@2x.png` | `build/dmg-background@2x.png` (Loop, same name) | 11b |
| `build/icon-dev-macos-safe-area.png` | `build/icon-dev-macos-safe-area.png` (Loop, same name) | 11b |
| `build/icon-dev.ico` | `build/icon-dev.ico` (Loop, same name) | 11b |
| `build/icon-dev.png` | `build/icon-dev.png` (Loop, same name) | 11b |
| `build/icon-preview-macos-safe-area.png` | `build/icon-preview-macos-safe-area.png` (Loop, same name) | 11b |
| `build/icon-preview.ico` | `build/icon-preview.ico` (Loop, same name) | 11b |
| `build/icon-preview.png` | `build/icon-preview.png` (Loop, same name) | 11b |
| `build/icon-production-macos-safe-area.png` | `build/icon-production-macos-safe-area.png` (Loop, same name) | 11b |
| `build/icon-production.icns` | `build/icon-production.icns` (Loop, same name) | 11b |
| `build/icon-production.ico` | `build/icon-production.ico` (Loop, same name) | 11b |
| `build/icon-production.icon/Assets/eyes.png` | `build/icon-production.icon/` (new folder; `eyes.png` goes) | 11b |
| `build/icon-production.png` | `build/icon-production.png` (Loop, same name) | 11b |
| `build/icon.ico` | `build/icon.ico` (Loop, same name) | 11b |
| `build/icon.svg` | `build/icon.svg` (Loop, same name) | 11b |
| `build/logo-colors/icon-beige-macos-safe-area.png` | `build/logo-colors/icon-beige-macos-safe-area.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-beige.png` | `build/logo-colors/icon-beige.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-blue-macos-safe-area.png` | `build/logo-colors/icon-blue-macos-safe-area.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-blue.png` | `build/logo-colors/icon-blue.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-gold-macos-safe-area.png` | `build/logo-colors/icon-gold-macos-safe-area.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-gold.png` | `build/logo-colors/icon-gold.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-gray-macos-safe-area.png` | `build/logo-colors/icon-gray-macos-safe-area.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-gray.png` | `build/logo-colors/icon-gray.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-green-macos-safe-area.png` | `build/logo-colors/icon-green-macos-safe-area.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-green.png` | `build/logo-colors/icon-green.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-pink-macos-safe-area.png` | `build/logo-colors/icon-pink-macos-safe-area.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-pink.png` | `build/logo-colors/icon-pink.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-rose-macos-safe-area.png` | `build/logo-colors/icon-rose-macos-safe-area.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-rose.png` | `build/logo-colors/icon-rose.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-terracotta-macos-safe-area.png` | `build/logo-colors/icon-terracotta-macos-safe-area.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-terracotta.png` | `build/logo-colors/icon-terracotta.png` (Loop, same name) | 11b |
| `build/logo-colors/icon-white-macos-safe-area.png` | gone: `white` is the default and uses the production icon; `lavender` is new | 11b |
| `build/logo-colors/icon-white.png` | gone: `white` is the default and uses the production icon; `lavender` is new | 11b |
| `build/macos/Assets.car` | `build/macos/Assets.car` (Loop, same name) | 11b |
| `build/macos/tray/tray-template.svg` | `build/macos/tray/tray-template.svg` (Loop, same name) | 11b |
| `build/macos/tray/trayTemplate.png` | `build/macos/tray/trayTemplate.png` (Loop, same name) | 11b |
| `build/macos/tray/trayTemplate@2x.png` | `build/macos/tray/trayTemplate@2x.png` (Loop, same name) | 11b |
| `packages/ui/src/assets/plush/ball-lilac.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/ball-mint.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/ball-pink.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/body-lilac.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/eye-left.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/eye-right.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/felt-pill-amber.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/felt-pill-lilac.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/felt-x-ball.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/fishing-still.webp` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/fishing.webm` | deleted; the look-around Loop or the Designer's piece | 11c |
| `packages/ui/src/assets/plush/server/ambre.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/bleu.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/orange.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/rose.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/rouge.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/capsule.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/carre.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/cercle.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/galet.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/hexagone.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/losange.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/nuage.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/pentagone.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/squircle.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/shape/triangle.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/turquoise.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/vert.webp` | deleted; the server tile per the Designer | 11c |
| `packages/ui/src/assets/plush/server/violet.webp` | deleted; the server tile per the Designer | 11c |
| `scripts/hosting/desktop/openbot-logo.png` | kept: Linux only, out of release 1; not covered by the rule | later |
| `src/renderer/src/assets/openbot-logo-dev.png` | `src/renderer/src/assets/e6-logo-dev.png` | 11b |
| `src/renderer/src/assets/openbot-logo-preview.png` | `src/renderer/src/assets/e6-logo-preview.png` | 11b |
| `src/renderer/src/assets/openbot-logo-production.png` | `src/renderer/src/assets/e6-logo-production.png` | 11b |
