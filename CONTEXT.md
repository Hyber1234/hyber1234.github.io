# Project context — Gordan Golubović portfolio

Hand-off notes for continuing work in a new chat. Read this first.

## What it is
A bento-grid portfolio (dark, glass, playful), designed in pen.dev and built in Astro. One shell with in-place views: home grid, Projects panel, About panel, project pages.

- **Live:** https://hyber1234.github.io
- **Repo:** https://github.com/Hyber1234/hyber1234.github.io (branch `main`, repo root = `site/`)
- **Deploy:** every push to `main` → GitHub Actions (`.github/workflows/deploy.yml`, `withastro/action`) → GitHub Pages, ~40s.
- **Owner:** Gordan Golubović (GitHub `Hyber1234`, gordangolubovic007@gmail.com)

## Locations (Windows)
- Project folder: `C:\Users\Hyber\Downloads\bento-portfolio\`
  - `bento-portfolio.pen` — pen.dev design file. Old home frames (`Home — Desktop/Tablet/Phone`), `Projects — Desktop` + `Projects — Catalogue` (variation), `Project — Lumen Studio`, browser preview nodes (`Home · Desktop` qfAyb, `Home · Phone` Wc692, `Home · Tablet` BrVQW), shader rectangles: `Grain Gradient Background` (EYO2k), two `Tinted Glass` rects (cjQ7L panel preset, cczJW lines-bar preset).
  - `site/` — the Astro project (git repo)
  - `shaders/` — shaders used by the design file (`grain-gradient.glsl`, `tinted-glass.glsl`, `diagonal-stripes.glsl`, …)
  - `perf-lab/` — puppeteer + Edge performance/test scripts (not in git, see below)
- Source asset: `C:\Users\Hyber\Downloads\logo_v9_B_smooth.mp4` (→ `site/public/intro.mp4`).

## Tooling notes
- Prefix PATH in bash: `export PATH="/c/Program Files/nodejs:/c/Program Files/GitHub CLI:$PATH"`
- gh is authenticated; git pushes over HTTPS.
- Dev server: `cd site && npm run dev -- --port 4321` (background, log to `../dev.log`).
- Before pushing: `npx astro check` (0 errors) + `npm run build`. Workflow: change → check/build → commit → push → `gh run list -L1` (~40–55 s).
- Files have CRLF/LF mixes: when patching with scripts, normalise `\r\n` → `\n` first. Heredocs containing a line `EOF`/`%%EOF` break; write patch scripts to a file. In git-bash, set `MSYS_NO_PATHCONV=1` when passing `/paths` to node.
- pen.dev browser preview nodes are unreliable (rAF throttled off-screen, "capture already running"). Use `perf-lab` instead:
  - `lab.cjs <dist> <cpuThrottle> <label> [mobile]` — desktop/mobile scene timings.
  - `mlab.cjs <dist> <gpu|swift> <thr> <query> <heartLit> <ablate|profile|journey|governor>` — mobile (390×844@3, touch); swift = SwiftShader weak-GPU proxy.
  - `shot.cjs <dist> <out.png> <path> [js]` — screenshot after reveal. `loaf.cjs`/`mloaf.cjs` (long-animation-frame attribution), `mbench.cjs`, `hov.cjs`, `rev.cjs` (transition timeline), `chk.cjs`, `shine.cjs`.

## Stack
Astro (static), TypeScript, plain CSS (`src/styles/global.css`), matter-js (logo game), WebGL2 background + glass, Web Audio (synthesised sounds). Icons via `src/components/Icon.astro` (phosphor + lucide). Fonts: Syne 700, Inter Tight, JetBrains Mono, Press Start 2P (game score).

## File map (`site/src`)
- `components/Shell.astro` — the whole site markup (home grid, Projects panel, About panel, all project articles). `pages/index.astro` = `<Shell />`; `pages/projects/[slug].astro` = `<Shell project={slug} />` (starts with that project open, no intro). Inline head script opens `/#about` / `/#projects` directly.
- `data/projects.ts` — 6 projects (PLACEHOLDER copy/images/links).
- `components/NavCard.astro` (About me / Projects photo cards), `HeartFire.astro`, `Icon.astro`.
- `scripts/main.ts` — wiring (cursor, waves, router, hero, intro, playground, logo hover, carousel, background, overscroll, stripes shader + WebGL1 grain fallback, perf overlay).
- `scripts/router.ts` — in-place navigation via pushState (`/`, `/#projects`, `/#about`, `/projects/<slug>/`). `homeHidden()` pauses home loops; `viewchange` event. Transitions: home⇄panel FLIP; between views fade; Projects→project card flight; project→next project flight; project→Projects hero flies back to its card; project→home hero flies into the home Projects card while the home grid is held (`html.home-holding`).
- `scripts/projects-panel.ts`, `scripts/about.ts`, `scripts/project-view.ts` — view controllers (open/close modes, staging `.is-staging`, `flyClone`).
- `scripts/fluid.ts` — background renderer: draws the **grain gradient** (BG const = canvas values) into a surface texture each frame, then composites **tinted glass** panels (two presets, see below). Also first-visit GPU calibration, GPU timer queries, frozen mode, `__fx` switches / `__fxProfile`. (The old fluid sim is gone; name kept.)
- `scripts/perf.ts` — adaptive governor (see Performance). `scripts/perf-overlay.ts` (`?perf`), `scripts/fx.ts` (`window.__fx`).
- `scripts/text.ts` — global wave text entrance (letters; long paragraphs word-mode).
- `scripts/proximity.ts` — cursor border shine (`.shine` leaf element per card), full-outline glow on link cards (`.nav-card`, `.pcard`), 3D image tilt (`[data-tilt]`/`[data-tilt-img]`), letter roll on hover (home card titles + project card titles).
- `scripts/cursor.ts` — custom cursor: white 20px dot (30px over links), soft drop shadow, stretches along its direction when moving fast (mouse/trackpad only; `html.has-cursor` hides system cursor; `html.native-fs` brings it back while a video/embed is fullscreen).
- `scripts/hero.ts` (headline fit + letter scatter), `heart.ts` (shader heart on fire), `intro.ts` (load sequence; outline draw now fades out), `playground.ts`, `carousel.ts`, `audio.ts`, `overscroll.ts` (listeners on `.page`), `logo-hover.ts`.
- `public/` — `intro.mp4`, `about.webp`, `favicon.svg`, `diagonal-stripes.glsl`, `grain-gradient.glsl` (WebGL1 fallback copy), `resume.pdf` (placeholder).

## Current look (latest state)
- **Background:** grain gradient (teal heatmap lobes, halftone dots, film grain), drifts on its own clock; no cursor/touch interaction. Values: speed 1.41, grain 0.045, grainSize 1, grainSpeed 1.54, opacity 0.3, halftone 1, dotSpacing 6.64, colours #071414/#0C3B42/#2CB4D2/#A6D6F3/#C4E1F2.
- **Glass:** tinted glass from `shaders/tinted-glass.glsl`. Preset 0 (header, hero, socials; matched in CSS for the scrolling project cards): tint #010F12, strength .36, frost 22.8, refraction 16, bevel 19.6, rim .08, darken .2, sheen .024, grain .0135. Preset 1 (`.socials__stripes` lines bar): strength .4, frost 23.4, refraction 28, rim .03, darken .12, grain .025.
- **Diagonal lines bar:** pill (999px radius), spacing 27.52 (CSS px), thickness .05, speed 19, line #6E6E6E.
- **No static strokes anywhere** (`--border*` = transparent); the proximity shine and link-card full-outline glow remain. About skill tags keep a #ffffff40 border.
- **Carousel container:** transparent (no bg).
- **Project cards:** no year pill (CMS toggle `projectsPage.fields.year` is off), title bottom-left, no arrows; hover = full outline glow + title letter roll + 3D tilt.
- **Projects banner** has the proximity shine (`data-glow`); its text hides immediately when returning home.
- **Word windows** clip only at the bottom (`clip-path`) so rising letters aren't cut at the sides/top; `.pcard .split-word` clips tight at the top for the roll.
- **Overview card text** no longer vanishes on hover (the text roll excludes wave text).
- Project content column 1440px (`--pp-side: max(var(--pad), (100vw - 1440px)/2)`), header narrows to match.

### Halftone rework (canvas only — NOT yet synced to the site)
- `shaders/grain-gradient.glsl` (used by `EYO2k`) got a new halftone modelled on an ink-print reference: a domain-warped, flowing dot screen, noise-driven patches that blend coarse (stretched) dots with fine dots, plus stochastic stipple. Helper `htLayer()`; the halftone block in `main()` replaced the old fixed 45° grid.
- Colours unchanged — the halftone only modulates the teal heatmap.
- New sliders: `u_coarse` (14), `u_fine` (4), `u_scaleMix` (0.5), `u_scaleNoise` (1.2), `u_warp` (40), `u_stretch` (1.4), `u_angle` (30°), `u_stipple` (0.5), `u_contrast` (EYO2k 1.2), `u_bright` (0), `u_rough` (0.25). `u_dotSpacing` unused.
- EYO2k current values: u_speed 2.1, u_grain 0.045, u_grainSize 1, u_grainSpeed 1.54, u_opacity 0.56, u_halftone 1, colours #040a0a/#0C3B42/#2CB4D2/#A6D6F3/#c4e1f2.
- To ship: copy the shader into `site/public/` and port the new uniforms + halftone block into the surface shader / `BG` const in `site/src/scripts/fluid.ts` (sizes there are CSS px via `uPx`), then check/build/push.

## Global design rules
- **Wave text entrance:** ALL newly appearing text uses the intro's letter-by-letter wave (letter-rise 650 ms). `scripts/text.ts` (WAVE_SELECTOR, WORD_SELECTOR, playWave/resetWave/ensureWaves). Add new text selectors there.
- **Card transitions are sequenced:** the flying photo lands first, then the destination's content comes in.
- No static strokes; hover glow/shine only.

## Performance
- `perf.ts` governor: everyone starts full (except software GL). First visit: fluid.ts times real frames (budget 8 ms) and seeds the starting GPU rung. Then measures frame pacing vs max(refresh, 60 fps) and steps down only the saturated ladder — GPU (frost taps, render scale 0.75→0.4, frozen background) or CPU (trails/particles, pointer effects ≤60 Hz, word-wave, game 45 Hz); probes back up after smooth runs. Remembered for the tab only, in sessionStorage `perf-level`. Override `?quality=high|low|off`. Inspect `window.__perf.state()`; on a phone open `?perf` for an overlay.
- Verified fixes so far: leaf `.shine` element, non-passive listeners scoped to `.page`, single shaded surface for glass, tilt layers only while moving, settled waves, idle text splitting, srcsets, content-visibility on closed views, game canvas only touched when drawn, no background rendering during intro.
- Not physically tested on the user's phone; ask for `?perf` numbers if lag is reported.

- **Don't lose this (it regressed once, 22 Dec 2026)**: reopening projects must cost the same every time. In fluid.ts, frozen redraws go through the single `redrawFor()` loop (never start a rAF loop per `viewchange` / `bgpalette`), `initFramebuffers` frees the old texture, and a canvas resize is followed by `render()` in the same task (otherwise it flashes black). In perf.ts, jerky page changes don't count against a device that measured fast at load (`provenFast`), a remembered weak GPU rung is dropped when the load-time measurement is strong, and unfocused desktop windows aren't judged. The first version of this fix sat only in the owner's local folder and was never pushed.
- **Don't lose this either (29 Dec 2026)**: glass on anything that scrolls (project overview, Glass blocks, glass stat cards) is CSS `backdrop-filter` in `blocks.css`, never a panel in fluid.ts. The WebGL canvas is fixed and drawn by script while the browser scrolls on its own thread, so glass drawn there trails its card whenever the main thread is busy (worst right after opening a project). fluid.ts only draws the header and home panels, which don't scroll. Opacity on `.pview` / `.pp` cuts the cards' blur off from the background: fade the sections (`fadeSections`, `.pview.view-fade-*`).
- **Lite mode** (`html.perf-min`, `isLite()` in perf.ts, `styles/lite.css`): emergency step below both ladders. Decided while loading, on every visit (`bootCheck` / `bootGpu`: GPU ms for a real full-quality frame, a fixed CPU job, frame pace behind the intro; 2 points = lite before the reveal), and in use (each slow second adds to a score that fades slowly, so bursts of lag add up). Stays for the visit; reloads included (sessionStorage `perf-lite`), and is forgotten when the tab closes: a slow visit must never affect the next one (owner's choice). Off in it: live background (one still picture), glass blur (CSS tints), carousel/lab-card drift, hover previews, shine/tilt, drawn cursor (kept in survival), entrances and card flights, intro. Videos keep autoplaying and looping everywhere (owner's choice). Never remove content there. Test with `?quality=lite`, or `__perf.lite()` / `__perf.lite(false)`; `?perf` shows LITE.
- Governor also: judges pages under 12 fps (it used to skip them), ignores 1.4 s after a view change, and treats a steady 30 fps that doesn't react to lighter rungs as a browser cap (battery saver) and restores full quality.

## Features (unchanged basics)
- **Phone-only settings** (owner's choice): settings apply to every device; one changed with the Phone preview selected (or "Phone only" in the inspector) goes to `phoneLook` on the block / `project.display` (path → value) and wins under 640px. Words and files are always shared (`SHARED` in `src/lib/phone.ts`, which has the whole model). The site renders such a part twice (`blk-only-desktop` / `blk-only-phone`, `both()` in render.ts); the hero is there once and switches by class (`pp-hero--p-*`, `--shade-p`). Things a phone would override by itself (stacked columns) are un-forced by `ph-*` classes, end of `blocks.css`. A new block setting is phone-able automatically; add it to `SHARED` if it's content and to `LABELS` for its chip.
- **CMS speed** (keep it this way): the draft is immutable: `updateBlock` / `updateProject` / `edit` copy only what they touch and keep every other object, so identity = "unchanged"; JSON, file usage and block HTML are cached per object (`js`, `stringsIn`, `blockHtml`). `useStore(pick)` redraws only when the picked values change. The builder patches single blocks (`patchParts` in `src/admin/frame.tsx`), the selected preview first and the others in the next frames; panning / zooming changes one transform, and anything that restyles the three pages waits until the zoom rests (`zoomed`). No `backdrop-filter`, `opacity: 0` layers or `will-change` inside the previews: each one is paid for on every pan. Images come from the site's own resized copies (`hasVariants`), video stills are kept in IndexedDB.
- **Full width means edge to edge** (owner's choice): blocks without a background have no side padding, so they line up with the cards; "Full" (block or shared Width setting) overrides true-size / capped media (end of `blocks.css`). Justified galleries fill every row (`fitRows` in `scripts/fit-line.ts`).
- **Overview text width** (`display.bodyWidth`, px; builder → Overview): applies on every screen whose card has that room, full width on narrower ones. Unset = 60ch.
- **Project banner title** (`fitHero` in `scripts/fit-line.ts`): desktop / tablet: the title shrinks so the tags always fit beside it, with at least 130px between them on desktop (owner's choice). Phones (< 640px, and small tablets when the title would lose a third of its size): tags go under it, scaled to one row.
- **No video plays in the CMS** (owner's choice): `src/admin/stills.tsx` turns videos into still pictures (one frame grabbed per video, one at a time, then unloaded). Preview HTML goes through `stillHtml` + `fillStills`; lists use `<Still>`. Never put a `<video src>` into the CMS that loads by itself.
- **Project page spacing**: 30px between all cards, 20px on phones (`--pp-gap` on `.pp`); that is a block's M spacing, S and L are relative to it.
- **Quote fine tuning** (`look` on quote blocks, `lib/quote.ts`): font, weight, size, row / letter spacing, width, alignment, colour, name / role / picture sizes and gaps. Unset = the style's default. `scripts/fonts.mjs` self-hosts any font a quote uses.
- **Header on project pages** (owner's choice): on phones, tablets and laptops (screen up to 1800px wide, or touch; never on large desktop screens) scrolling down folds it up into its top edge, tied to the scroll distance (slow scroll = slow fold), contents shrinking with it; scrolling up unfolds it the same way in half the distance. The logo and menu fade with the fold. At rest it finishes the way it was going. The project frame has the same margin above (folded) and below (`--pad`). All in `scripts/nav-fold.ts` (`foldWith`), `.header.is-folding` and the media query after `.pp` in global.css. The Projects panel does the same on phones only (< 640px), where its banner scrolls along with the cards (`.projects__scroll`; `display: contents` on wider screens). Only `.pview`'s top edge moves, the scroller is anchored to its bottom, so the content never shifts. While it can fold, its glass is the CSS one (`html.nav-hides`), not WebGL.
- **Focus viewer** (`scripts/lightbox.ts`, wired in `blocks.ts`): on project pages a click opens images, GIFs and videos **without** controls; videos with controls keep their own player and fullscreen (owner's choice). Video links, embeds and compare sliders get a corner `.blk-focus` button. In the viewer a video continues from the page's position, has controls, and hands its position back on close.
- Intro: logo clip → flies to header → outlines draw then fade → images + letter-wave text → background fades in. Skipped when entering a view URL.
- Mini-game (logo box): drag/throw, health, score, charge blasts, golden logo, mute (no score/sound on touch devices).
- Mockups carousel: drift, drag/flick with momentum (touch tuned), wheel ticks.
- Heart: shader fire toggle in header. About panel: photo hand-off, wave text, xylophone tag hovers, resume download.

## Placeholders still to replace (ask the user)
- Projects data (`src/data/projects.ts`): titles, copy, images, links (all six share one gallery set).
- About panel copy/facts/skills (`Shell.astro` `about` const), `public/resume.pdf`.
- Social URLs (generic homepages) in `Shell.astro` `socials`.
- Mockup/project images are Unsplash stock.

## Optimisation pass (22 Dec 2026)
- **Rollback:** branch `backup/2026-12-22-before-optimisation` (commit 31bca40) is the site right before this pass.
- **Background** (`fluid.ts`): the surface is redrawn ~30×/s (`SURF_MS`); in between only the glass, and only when a panel moved. Lobe positions are uniforms (`lobesAt`), surface texture is RGB10_A2. Stops under the open Playground board.
- **Survival** is its own chunk: `loadSurvival()` in playground.ts imports it in idle time / on hovering the card / on PLAY (early clicks are replayed). Sounds are prepared ahead (`warmSounds`).
- **Project videos**: the build writes `data-hold-src` / `data-hold-autoplay` (Shell.astro `holdVideos`); `scripts/project-media.ts` hands them over when the project opens. Same for the Playground board (`wakeBoard` in lab.ts).
- **HTML embeds** load only when used (click on the cover, or Focus). Until then they show a screenshot made at build time by `scripts/posters.mjs` (headless Chrome via puppeteer-core; every html block × its page sizes → `public/media/_p/` + `src/lib/posters.json`, git-ignored; no Chrome = plain dark window). In use: `html.hx-live` pauses the background drift (`yielding` in fluid.ts), project videos wait behind Focus, `html.perf-lite` (GPU rung ≥ 2) drops the backdrop blur. Left alone: rAF held + CSS animations paused (`applyRest`). Project closed: iframe removed (`unload`), so its state starts over. The CMS and ?preview-in-a-frame load embeds straight away.
- **Hover videos**: redrawn only when the clip has a new frame (requestVideoFrameCallback).
- **Fonts** come from @fontsource packages via `scripts/fonts.mjs` (→ `public/fonts`, `src/lib/fonts.json`, git-ignored). A new font choice in types.ts `FONTS` needs its package installed, otherwise it falls back to Google.
- **MP4s** get their index moved to the front in `dist/` after each build (`scripts/faststart.mjs`), byte-for-byte otherwise.
- **Layout reads** (card boxes in proximity.ts, canvas sizes, cursor hit-test) are cached or done once per frame.

## Planning notes in the builder + Storage page (2026-12-26)
- **Shared editor**: `src/scripts/board-editor.ts` (`createBoard(host)`) holds all canvas editing that used to be in lab-editor.ts (tools, selection, resize/scale, clipboard, Alt-drag, guides, menu, shortcuts, text, dropped/pasted files). `lab-editor.ts` = the Lab's host (draft, uploads, publish). The CMS builder is the second host (`mode: 'notes'`, in builder.tsx "planning notes"). Change editing behaviour in board-editor.ts and both get it. Styles: `src/styles/board.css`.
- **Notes**: `project.notes` (LabItem[], extra kind `note` = sticky note) while editing; on publish `bare()` strips them from projects.json and they go to `cms/notes.json` ({ slug: items }), pictures to `cms/refs/` (address `ref:<name>`). Neither is in the site build, but the repo is public. A publish with only `cms/` files gets `[skip ci]` (no deploy). Unreferenced refs are deleted at publish (undo steps count as references). Notes edits don't bump `updated`; undo is the store's.
- In the builder an empty-canvas drag still pans; Shift+drag = selection box. New items are sized for the current zoom (`unit()`). Properties show in the inspector column (`propsIn`). Copy/paste of blocks uses the real clipboard now (`cms-block:` text), so pasted images work; plain text pastes as a sticky note.
- **Storage** (`#/storage`, sidebar meter): `loadStorage()` = git tree sizes + repo size + `/build-size.json` (written by `scripts/build-size.mjs` at build). Limits shown: Pages site 1 GB, repo 1 GB suggested / 5 GB strongly recommended, localStorage ~5 MB.
- `usageOf()` now also counts logos, hover videos and templates (they were listed as "Unused").
