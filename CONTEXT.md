# Project context — Gordan Golubović portfolio

Hand-off notes for continuing work in a new chat. Read this first.

## What it is
A one-screen bento-grid portfolio (dark, glass, playful), designed in pen.dev and built in Astro.

- **Live:** https://hyber1234.github.io
- **Repo:** https://github.com/Hyber1234/hyber1234.github.io (branch `main`)
- **Deploy:** every push to `main` → GitHub Actions (`.github/workflows/deploy.yml`, `withastro/action`) → GitHub Pages, ~40s.
- **Owner:** Gordan Golubović (GitHub `Hyber1234`, gordangolubovic007@gmail.com)

## Locations (Windows)
- Project folder: `C:\Users\Hyber\Downloads\bento-portfolio\`
  - `bento-portfolio.pen` — pen.dev design file (frames `Home — Desktop`, `Home — Tablet`, `Home — Phone`, component `Nav Card`; also browser preview nodes "Home · Desktop/Tablet/Phone")
  - `site/` — the Astro project (this repo)
  - `shaders/` — shaders used by the design file
- Source assets the user supplied: `C:\Users\Hyber\Downloads\logo_v9_B_smooth.mp4` (→ `site/public/intro.mp4`), Powerr font zip (unused — Powerr never registered in pen.dev; site uses Google fonts).

## Tooling notes
- Node is at `C:\Program Files\nodejs` and gh at `C:\Program Files\GitHub CLI` — prefix PATH in bash:
  `export PATH="/c/Program Files/nodejs:/c/Program Files/GitHub CLI:$PATH"`
- gh is authenticated (repo + workflow scopes); git pushes over HTTPS via gh.
- Dev server: `cd site && npm run dev -- --port 4321` (run in background; log to `../dev.log`). Astro dev toolbar is disabled.
- Checks before pushing: `npx astro check` (0 errors) and `npm run build`.
- Workflow the user expects: make change → check/build → `git commit` → `git push` → wait for the Pages run (`gh run watch …`).
- pen.dev browser preview quirks: off-screen preview nodes throttle requestAnimationFrame (animations look frozen); screenshots/captures often trigger a reload ("waitForRepaint" error in dev.log). For tests, load the page in an `<iframe>` inside the preview and inspect it, or reason with math.

## Stack
Astro 7 (static, no framework), TypeScript, plain CSS (`src/styles/global.css`, tokens in `:root`), matter-js (physics), WebGL2 (fluid sim), Web Audio (synthesized sounds — no audio files). Icons: `@phosphor-icons/core` + `lucide-static` via `src/components/Icon.astro`. Fonts (Google): Syne 700 (display/titles), Inter Tight (UI), JetBrains Mono (eyebrow, overscroll msg), Press Start 2P (game score).

## File map (`site/src`)
- `pages/index.astro` — all markup; intro overlay, liquid canvas, header (logo + X/triangle deco), grid columns (About me, logo playground, hero, Projects, mockups carousel, email box, socials + stripes).
- `components/NavCard.astro` — photo card (About me / Projects), title in Syne.
- `components/Icon.astro` — inline SVG icons.
- `styles/global.css` — everything else. Breakpoints: desktop ≥1100 (3 columns), tablet <1100 (2-col grid areas), phone <640. Page is exactly `100dvh`, no scroll on any device.
- `scripts/main.ts` — wires everything (copy email, stripes shader, fluid bg, overscroll, intro, playground, logo hover, mute button, pointer effects).
- `scripts/intro.ts` — load sequence (see below). `TIMING` constants.
- `scripts/fluid.ts` — WebGL2 Navier–Stokes fluid background + glass panels (header, hero, social buttons) drawn in its display shader. `CONFIG`, `GLASS_SELECTOR`.
- `scripts/liquid.ts` + `public/liquid.glsl` — fallback procedural liquid if WebGL2 fluid fails.
- `scripts/playground.ts` — logo physics mini-game. `EXPLOSION`, `CHARGE`, `TIER_COLORS`, `TRAIL`, `HEALTH`, `GOLDEN`.
- `scripts/audio.ts` — all sounds (tick, hit, charge hum, charge-full chime, boom tiers, death, nuke) + game mute (`localStorage 'playground-muted'`).
- `scripts/carousel.ts` — mockups carousel: auto drift, drag/flick/wheel with momentum, prize-wheel pointer + click per image gap.
- `scripts/overscroll.ts` — rubber-band at page bottom showing "Nothing down here :P" (one per trackpad gesture).
- `scripts/logo-hover.ts` — header logo hover: frames extracted from intro.mp4 (black→alpha), reverse morph to front-facing H, blink loop, morph back on leave/click. `CLIP`, `SPEED`.
- `scripts/proximity.ts` — cursor border spotlight (`--mx/--my/--glow` per card), 3D tilt of About/Projects photos, letter-roll on card hover. `GLOW`, `TILT`.
- `public/` — `intro.mp4`, `about.webp` (user's photo), `favicon.svg` (logo, adapts to light/dark), `diagonal-stripes.glsl`, `liquid.glsl`.
- `src/logo.svg` — the user's logo (exported from pen.dev vector `r3p2Y`).

## Feature summary
- **Intro:** logo clip plays centred, cut at 2.05s (full logo) → logo flies/shrinks into header logo spot (screen blend) → card borders draw from top-middle both ways (SVG overlay, all finish together) → images fade + text letter-by-letter rise → liquid bg fades in (2s). `<html>` phase classes: `intro → drawing → revealing → revealed` (+ `logo-landed`). Click/key skips.
- **Background:** real fluid sim, subtle mouse/click interaction, glass (refraction, heavy frost, rim light) on header/hero/socials.
- **Cards:** transparent except mockups/logo box/stripes (solid `--bg`/`--card`). Borders `--border #ffffff40`. Cursor spotlight lights only nearby border portions. Hero text cyan accent on "Web & UI/UX" (`--accent #50ecff`).
- **Mockups carousel:** images fill width with natural proportions (desktop vertical), horizontal strip on tablet/phone; momentum incl. touch release velocity; wheel clicks synced to image gaps with a flapper pointer (visible only while hand-driven).
- **Mini-game (logo box):** 15 logos on desktop (count/size scale with box area), drag/throw, hover nudge, collision knocks, health = size (dies at 20%, red pulse + shards + death sound), score `000` top-left (+1, +10 gold), respawn waves scaled to survivors, random silent explosions, click empty space = blast, hold = charge (white→yellow→orange→cyan at 3s, shaky ring + hum, tiered booms), quick tap on a logo = blast, speed trails, golden logo (1/20, triple HP, kill within 5s → nuke half box width, big boom). Mute button top-right. Dev helper: `window.__playground.spawnGolden()` (dev only).
- **Email box:** white, copy-to-clipboard button. **Socials:** LinkedIn/Behance/Instagram icon buttons + animated diagonal-stripes box.

## Placeholders still to replace (ask the user)
- Email `hello@alexrowan.design` (index.astro `email` const).
- Social URLs (generic homepages) in index.astro `socials`.
- About me / Projects links go to `#about` / `#projects` (no pages yet).
- Mockup/Projects images are Unsplash stock.

## Design file notes (pen.dev)
- Design frames are older than the site in places (site has evolved further); the site is the source of truth now.
- Variables: bg, card, inset, border, border-soft, text, muted, faint, accent, glow.
