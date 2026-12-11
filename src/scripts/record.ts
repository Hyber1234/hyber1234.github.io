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

const set = (n: number | null) => {
  if (n === record) return;
  record = n;
  // every element that shows the record (the card game's corner label included)
  document.querySelectorAll<HTMLElement>('[data-game-record]').forEach((e) => {
    e.hidden = n === null;
    const v = e.querySelector<HTMLElement>('[data-game-record-n]') ?? e;
    v.textContent = n === null ? '' : String(n).padStart(5, '0');
  });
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

if (api) {
  // fetch once when idle so the card game can show it; the survival overlay polls while open
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 4000 }) : setTimeout(cb, 1500));
  idle(refresh);
}
