# World-record server (survival mode)

A tiny Cloudflare Worker that keeps the all-time survival-mode record for everyone who plays
on the site. It's free to run on Cloudflare's free plan.

## Deploy (one time, ~5 minutes)

1. Make a free account at <https://dash.cloudflare.com/sign-up>.
2. In a terminal, from this `worker/` folder:

   ```sh
   npx wrangler login      # opens the browser to connect your Cloudflare account
   npx wrangler deploy     # prints the address, e.g. https://logo-record.<you>.workers.dev
   ```

3. Open the site's CMS → **Home** → *Fullscreen survival mode* → **World record server**, paste
   that address and Publish. The record then shows on the game card ("WR 00000") and in the
   survival HUD.

To test it locally: `npx wrangler dev` (serves on http://localhost:8787).

## What it does

| Request | Answer |
| --- | --- |
| `GET /record` | `{ score, at }` — the current record |
| `POST /run` | `{ token }` — a one-time ticket, taken when a run starts |
| `POST /score` `{ token, score, ms, kills, bosses }` | `{ accepted, isNew, record, reason? }` |

Checks on every submission:

- the ticket exists, is less than 6 h old and hasn't been used: one submission per run;
- the run can't claim more game time than the ticket has existed;
- the score fits the game's rules (steps of 5, bosses only past their score thresholds, at
  most 3000 + 250 points per second played, sane kill counts);
- only POSTs from the origins in `ALLOWED_ORIGINS` (wrangler.toml) are accepted, and each
  address can open 40 runs per 10 minutes.

Everything goes through one Durable Object, so tickets are spent and the record is updated
one request at a time (no double submissions, no lost updates).

A browser game can't fully prove a score is honest; these checks block replayed, forged-
out-of-thin-air and impossible scores. To reset the record, delete and redeploy the
Durable Object (or change `idFromName('global')` in `src/index.js`).
