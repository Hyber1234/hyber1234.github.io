/**
 * World record for the survival mini-game on hyber1234.github.io.
 *
 *   GET  /record  → { score, at }                       the all-time record
 *   POST /run     → { token }                           a one-time ticket, taken when a run starts
 *   POST /score   { token, score, ms, kills, bosses }   → { accepted, isNew, record, reason? }
 *
 * Everything goes through one Durable Object, so tickets and the record are updated one
 * request at a time: a ticket can be spent once (no duplicate submissions) and two record
 * attempts can't overwrite each other.
 *
 * A browser game can't prove a score is honest, so the checks make cheating impractical
 * rather than impossible: the ticket must be real and unused, the run can't claim more game
 * time than the ticket has existed, and the score has to fit the game's own rules (steps of
 * 5, bosses only at their score thresholds, a ceiling on points per second).
 */
import { DurableObject } from 'cloudflare:workers';

const TICKET_TTL = 6 * 60 * 60 * 1000; // a run can last up to 6 h
const TICKETS_PER_IP = 40; // new tickets per IP per 10 minutes
const json = (body, status, cors) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors },
});

export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const okOrigin = allowed.includes(origin);
    const cors = okOrigin ? {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
      vary: 'origin',
    } : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: okOrigin ? 204 : 403, headers: cors });
    const url = new URL(request.url);
    const stub = env.RECORD.get(env.RECORD.idFromName('global'));
    try {
      if (request.method === 'GET' && url.pathname === '/record') return json(await stub.getRecord(), 200, cors);
      if (request.method !== 'POST') return json({ error: 'not found' }, 404, cors);
      if (!okOrigin) return json({ error: 'origin not allowed' }, 403, cors);
      if (url.pathname === '/run') {
        const ip = request.headers.get('cf-connecting-ip') || 'unknown';
        const r = await stub.newTicket(ip);
        return json(r, r.error ? 429 : 200, cors);
      }
      if (url.pathname === '/score') {
        let body;
        try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400, cors); }
        const { status = 200, ...r } = await stub.submit(body);
        return json(r, status, cors);
      }
      return json({ error: 'not found' }, 404, cors);
    } catch (e) {
      return json({ error: 'server error' }, 500, cors);
    }
  },
};

const int = (v) => (Number.isInteger(v) && v >= 0 && v <= 1e9 ? v : null);

export class Record extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, t0 INTEGER NOT NULL, ip TEXT, used INTEGER NOT NULL DEFAULT 0)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS record (k INTEGER PRIMARY KEY CHECK (k = 1), score INTEGER NOT NULL, at INTEGER NOT NULL, ms INTEGER NOT NULL)`);
    this.sql.exec(`INSERT OR IGNORE INTO record (k, score, at, ms) VALUES (1, 0, 0, 0)`);
  }

  current() {
    const r = this.sql.exec(`SELECT score, at FROM record WHERE k = 1`).one();
    return { score: r.score, at: r.at };
  }

  async getRecord() { return this.current(); }

  async newTicket(ip) {
    const now = Date.now();
    this.sql.exec(`DELETE FROM tickets WHERE t0 < ?`, now - TICKET_TTL);
    const recent = this.sql.exec(`SELECT COUNT(*) AS n FROM tickets WHERE ip = ? AND t0 > ?`, ip, now - 10 * 60 * 1000).one().n;
    if (recent >= TICKETS_PER_IP) return { error: 'too many runs, try again later' };
    const id = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
    this.sql.exec(`INSERT INTO tickets (id, t0, ip) VALUES (?, ?, ?)`, id, now, ip);
    return { token: id };
  }

  async submit(body) {
    const now = Date.now();
    const token = typeof body?.token === 'string' ? body.token : '';
    const score = int(body?.score), ms = int(body?.ms), kills = int(body?.kills), bosses = int(body?.bosses);
    const reject = (reason, status = 422) => ({ accepted: false, isNew: false, record: this.current().score, reason, status });
    if (!/^[0-9a-f]{64}$/.test(token)) return reject('bad ticket', 400);
    if (score === null || ms === null || kills === null || bosses === null) return reject('bad numbers', 400);
    const t = this.sql.exec(`SELECT t0, used FROM tickets WHERE id = ?`, token).toArray()[0];
    if (!t) return reject('unknown or expired ticket', 404);
    if (t.used) return reject('this run was already submitted', 409);
    // spend the ticket first: whatever happens next, it can't be used again
    this.sql.exec(`UPDATE tickets SET used = 1 WHERE id = ?`, token);

    const secs = ms / 1000;
    if (ms > now - t.t0 + 5000) return reject('run longer than its ticket');
    if (score % 5 !== 0) return reject('impossible score');
    if (score > 3000 + secs * 250) return reject('score too high for the time played');
    if (kills > 100 + secs * 40) return reject('too many kills for the time played');
    // boss n only appears once the score reaches 250·n·(n+1)
    if (bosses > 0 && score < 250 * bosses * (bosses + 1)) return reject('bosses don\'t match the score');

    const rec = this.current();
    if (score > rec.score) {
      this.sql.exec(`UPDATE record SET score = ?, at = ?, ms = ? WHERE k = 1`, score, now, ms);
      return { accepted: true, isNew: true, record: score };
    }
    return { accepted: true, isNew: false, record: rec.score };
  }
}
