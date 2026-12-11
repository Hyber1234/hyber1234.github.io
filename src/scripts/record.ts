/**
 * Global survival-mode high score: one all-time record shared by every visitor.
 *
 * The record lives on a small server (worker/ in this repo, a Cloudflare Worker + Durable
 * Object), whose URL is set in the CMS (Settings → Game record server) and arrives here as
 * <meta name="game-record-api">. Without it the feature simply stays hidden.
 *
 * Each run asks the server for a one-time ticket when it starts; the final score is sent
 * with that ticket once, and the server checks it (single use, plausible for the time the
 * ticket has been open) before it can become the record.
 */
type Listener = (score: number | null) => void;

const api = (document.querySelector<HTMLMetaElement>('meta[name="game-record-api"]')?.content || '').trim().replace(/\/+$/, '');
let record: number | null = null;
const listeners = new Set<Listener>();
let pollTimer = 0;

/** this browser's best survival score (always available, no server needed) */
const BEST_KEY = 'survival-best';
const readBest = () => { try { return Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0); } catch { return 0; } };
export const personalBest = {
  get: readBest,
  /** remember a finished run's score; true when it beat the previous best */
  save(score: number) {
    const prev = readBest();
    if (score <= prev) return false;
    try { localStorage.setItem(BEST_KEY, String(score)); } catch { /* private mode: just not kept */ }
    paint();
    return true;
  },
};
// every element that shows a high score (the card game's corner label): the world record when
// the server knows it, otherwise this browser's best
function paint() {
  const best = readBest();
  const label = record !== null && record > 0 ? `WR ${String(record).padStart(5, '0')}` : best > 0 ? `BEST ${String(best).padStart(5, '0')}` : '';
  document.querySelectorAll<HTMLElement>('[data-game-record]').forEach((e) => {
    e.hidden = !label;
    e.textContent = label;
  });
}
const set = (n: number | null) => {
  if (n === record) return;
  record = n;
  paint();
  listeners.forEach((l) => l(n));
};

async function call<T>(path: string, body?: unknown): Promise<T | null> {
  if (!api) return null;
  try {
    const r = await fetch(api + path, body === undefined
      ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null; // offline / server down: the game just carries on without the record
  }
}

const refresh = async () => {
  const r = await call<{ score: number }>('/record');
  if (r && Number.isFinite(r.score)) set(r.score);
};

export const gameRecord = {
  enabled: !!api,
  get: () => record,
  onChange(fn: Listener) { listeners.add(fn); fn(record); return () => listeners.delete(fn); },
  refresh,
  /** keep the shown record fresh while a game is on screen */
  poll(on: boolean) {
    clearInterval(pollTimer);
    pollTimer = 0;
    if (on && api) { refresh(); pollTimer = window.setInterval(refresh, 20000); }
  },
  /** a one-time ticket for this run (null when there is no server) */
  async startRun(): Promise<string | null> {
    const r = await call<{ token: string }>('/run', {});
    return r?.token ?? null;
  },
  /** send a finished run once; returns the record after it and whether this run set it */
  async submit(token: string, run: { score: number; ms: number; kills: number; bosses: number }) {
    const r = await call<{ record: number; isNew: boolean; accepted: boolean }>('/score', { token, ...run });
    if (r && Number.isFinite(r.record)) set(r.record);
    return r;
  },
};

{
  // fetch once when idle so the card game can show it; the survival overlay polls while open
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 4000 }) : setTimeout(cb, 1500));
  idle(() => { paint(); if (api) refresh(); });
}
