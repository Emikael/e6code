# Brand assets: no OpenBot art ships (T11, ENG-345)

Requirements: BRAND-1, LIC-1. Design handoff: `Shared/e6/design/brand/final/` (mark C · Loop, accent E6 Iris, Visor avatars). Stage plan: `Shared/e6/tasks/t11-stage-plan.md`.

## 1. The check (`scripts/e6-brand-assets-check.ts`)

| Run | What it reads |
|---|---|
| `bun run check:assets` (CI calls it) | The image folder rule as before, then **source mode** |
| `bun run build`, then `bun scripts/e6-brand-assets-check.ts --built out` | Source mode and **build mode** |
| add `--final` | Also fails while a pending list that the run reads is not empty (the release condition) |
| add `--print-pending` | Prints what is found, read only, for a person to paste into the manifest |

- **Source mode:** no tracked file under `build/`, `src/renderer/src/assets/`, `src/renderer/stories/assets/`, `packages/ui/src/assets/` or `resources/` (which the package takes as its resources; added to the handoff's four) may hold the contents of a denylisted file, under any name. No desktop package (`package.json` and `packages/*/package.json`) may depend on `@norbert_bodziony/bloub` in any dependency list: a build folder does not show what the package would ship from `node_modules`. The parked apps and the root's version catalog may name it.
- **Build mode:** the folder must hold `main/index.js`, `main/start.js`, `preload/index.cjs`, `renderer/index.html` and a script in `renderer/assets/` (a dev run writes only the main and preload bundles into `out/`). Every file is hashed. In every `.js`, `.cjs`, `.mjs`, `.css`, `.html` and `.svg` file, every `data:` URI is decoded and hashed too (the build inlines small assets). The shapes and names below are searched in file names, in those text files and in the decoded `data:` URIs.
- **Denylist:** `scripts/e6-openbot-art-denylist.sha256` is the Designer's file, unchanged; the check and a test compare its own hash. It has 82 names and 77 distinct contents (some art ships under two names), so a finding names the first desktop path of its content.
- **Pending lists** (`scripts/e6-brand-assets-manifest.json`): `source`, `packages` and `built`, each listed exactly. A finding that is not listed fails, and so does a listed one that is no longer found, so each stage must take off what it replaced. No patterns and no allowed list. In `built`, denylisted contents carry their count (`x2`), so a second copy of listed art fails; a shape or name is listed once per bundle.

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

- The three that the desktop build never held, and the three logo images, are proved by synthetic samples in `scripts/e6-brand-assets-check.test.ts`, not by the real build. They stay as guards.
- **One exemption from the handoff's strings** (for the Manager and the Designer to accept): a match directly after `--` does not count for the three logo names. At the start, every hit of those names in the build was a `--openbot-logo-*` colour token (in the renderer, and once in the main bundle), and no image name was there. The tokens stay, so the plain strings could never pass. Any other use of the three names still fails.

## 3. What the check does not prove

- A re-encoded, resized or recoloured copy of old art has another hash. Only a kept file name or a listed shape would show it.
- It does not know how old `out/` is. Run `bun run build` first.
- A shape or name that is already listed for a bundle may appear in more files of that bundle without a failure, until the entry leaves the list.
- A `data:` URI that the app assembles while it runs is not decoded.
- The shapes and names are searched only in the build, not in `resources/`.
- Two folders that `electron-builder.yml` takes as extra resources are not checked: the generated voice runtime (`.openbot-build/voice/runtime`, not tracked) and `scripts/hosting`, which only the Linux package takes and which holds the old desktop logo (Linux is out of release 1). A test holds that list exact.
- It does not read a packaged app (`Contents/Resources` and `app.asar`); that is E10.
- The handoff puts source mode in the pre-commit hook as an option; it is not there. It runs in CI through `check:assets`.

## 4. Decisions (Manager, 2026-11-26)

- **`NOTICE`, "This product includes Blobatar 0.2.0": the block stays until G1** (the legal read). Extra credit is safer than missing credit. Bloub itself is removed in 11f, and the check will record the block as waiting for G1. **Waiver for QA:** the avatar handoff's QA check 24 and removal-list §6 expect no Blobatar block; both are waived **for that block only**.
- **Parked apps:** the old Bloub modules, the eye points and the wordmark path move to `apps/legacy-openbot-art/`. Only the parked apps and `scripts/marketplace-card-page.ts` import it; it is an excluded root of the brand manifest, and the build check proves that it does not ship.
- **Visor:** committed tests check data against the fixtures' index. The renderer is compared once with all 1,368 fixtures, without committing that comparison (stage 11d).
- **Dock and menu bar:** the evidence is the exact image files that the app loads (paths from the app's own functions, hashes matched to the handoff), drawn at Dock and menu-bar size. No screen capture. The real Dock and menu bar stay a manual check for the maintainer at the end of T11.
- **Page rail logo:** the macOS desktop rail shows no logo, so its screenshot comes from the web client's rail or its story.

## 5. Stage 11b: static assets, tokens, logo colours and the dev tint

- **Assets:** the app icons (production, dev, preview), the Icon Composer projects, the logo colour icons (lavender replaces white, which is now the default and uses the production icon), the menu bar icon, the DMG background and the three renderer logos are the handoff's files, byte for byte. `scripts/e6-brand-assets-handoff.sha256` lists their 57 hashes and `scripts/e6-brand-assets-handoff.test.ts` holds them and the exact folder contents. `scripts/generate-logo-color-icons.ts` is deleted.
- **Tokens:** the handoff's six patches, applied unchanged. The three logo tiles that turned dark in the light theme take `--openbot-paper`.
- **Dev worktree tint** (`src/main/development-worktree-icon.ts`): only tile pixels change. Tested on the rendered dev icon that the Dock gets: every pixel of the eye's circle and of the 6, and every black, white, grey or violet pixel, stays byte for byte, and no amber is left. One run inside Electron, with no window and a throwaway profile, gave the same pixels as the pure function.
  - **Change from the handoff** (for the Designer): it picks tile pixels by an RGB distance under 48 from the tile gradient. That leaves the tile's bright rim and its soft edge against the 6 amber (25,226 visible pixels failed the no-amber test). The tint picks tile pixels by their amber hue instead (hue 25 to 65 degrees, chroma 24 or more).
- **Open, for the Designer: the Dock-size icons carry no colour tag.** All 12 `*-macos-safe-area.png` files of the handoff have no `iCCP`, `cICP` or `sRGB` chunk, but their pixels are Display P3 values (the dev tile reads 220, 185, 114 where `#e3b866` is 227, 184, 102). All 12 full-size icons are tagged Display P3. The old OpenBot safe-area icons were tagged sRGB. Untagged values are shown as sRGB, so the Dock colours the app sets itself (dev, preview and the logo colours) come out slightly duller than designed. The files are kept as delivered, because the Dock evidence must match the handoff's hashes.

## 6. Asset inventory, old against new

Every file of the denylist, with what replaces it and the stage that does it. The 45 files of the Bloub package are added to the check in 11f, when Visor replaces them.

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
