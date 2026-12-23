/**
 * Cloudflare Worker "tp-whatsapp-eingang" (Benutzer 08.12.2026): nimmt die Webhooks der WhatsApp Cloud API an
 * und legt sie fuer den Mac-Dienst operations/scripts/whatsapp-dolmetscher.mjs in eine kleine D1-Tabelle.
 *
 * Warum ein Worker und kein Tunnel: Der Mac mini braucht so keinen offenen Port und keine DNS-Aenderung
 * (workers.dev-Adresse); er holt die Ereignisse alle paar Sekunden ab und quittiert sie.
 *
 *   GET  /webhook    Pruefaufruf von Meta (hub.verify_token = VERIFY_TOKEN)
 *   POST /webhook    Ereignis; nur mit gueltiger X-Hub-Signature-256 (APP_SECRET). Nachrichten von Nummern aus ERLAUBT
 *                    (Verkaeufer, Abholer) landen in `ereignisse`, Nachrichten aller anderen (Kunden) in `kunden`
 *                    fuer die Antwortvorschlaege (operations/lib/whatsapp-antworten.mjs, Benutzer 16.12.2026).
 *   GET  /abholen    hoechstens 50 Ereignisse (Authorization: Bearer ABHOL_SCHLUESSEL)
 *   POST /quittieren {"bis": <id>} loescht bis einschliesslich id
 *   GET  /kunden, POST /kunden-quittieren   dasselbe fuer die Tabelle `kunden`
 *   POST /link       {"an": "4915..." oder "" (Chat waehlt man in WhatsApp), "text": "..."} -> {"pfad": "/a/<token>"} (mit ABHOL_SCHLUESSEL)
 *   GET  /a/<token>  Seite mit dem Antwortvorschlag und dem Knopf, der WhatsApp mit dem Text im Eingabefeld oeffnet;
 *                    48 h gueltig. So stehen weder Kundennummer noch Text in der Telegram-Nachricht.
 *   GET  /geoeffnet  {"token": [...]} der geoeffneten Vorschlaege (mit ABHOL_SCHLUESSEL): der Mac erinnert nur an ungeoeffnete.
 *
 * Geheimnisse nur per `wrangler secret put` (nie in wrangler.toml): APP_SECRET, VERIFY_TOKEN, ABHOL_SCHLUESSEL,
 * ERLAUBT (kommagetrennte Nummern im Format 4915...). Der Mac prueft die Signatur zusaetzlich selbst.
 */

const enc = new TextEncoder();

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Zeitkonstanter Vergleich gleich langer Zeichenketten. */
function gleich(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function signaturOk(roh, kopf, secret) {
  if (!secret || !/^sha256=[0-9a-f]{64}$/i.test(String(kopf || ''))) return false;
  return gleich(await hmacHex(secret, roh), String(kopf).slice(7).toLowerCase());
}

/** Absender aller Nachrichten im Body (Feld messages). */
export function absender(body) {
  const von = [];
  for (const e of body?.entry || []) for (const c of e?.changes || []) {
    if (c?.field !== 'messages') continue;
    for (const m of c.value?.messages || []) if (m?.from) von.push(String(m.from));
  }
  return von;
}

const LINK_GUELTIG_MS = 48 * 3600_000;
const esc = t => String(t).replace(/[&<>"']/g, z => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[z]));

export function linkSeite(an, text) {
  // Ohne Nummer (an = '') fragt WhatsApp nach dem Chat.
  const q = `${an ? `phone=${an}&` : ''}text=${encodeURIComponent(text)}`;
  return `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Antwort in WhatsApp</title>
<style>body{font:17px/1.45 system-ui;margin:0 auto;max-width:34rem;padding:20px;background:#f4f4f2;color:#1b1b1b}
.t{background:#d9fdd3;border-radius:14px;padding:14px 16px;white-space:pre-wrap;margin:14px 0 22px}
a{display:block;text-align:center;padding:16px;border-radius:12px;margin:10px 0;text-decoration:none;font-weight:600}
.h{background:#0b7a5b;color:#fff}.n{border:1px solid #0b7a5b;color:#0b7a5b}small{color:#666}</style>
<h1 style="font-size:19px">${an ? `Vorbereitete Antwort an +${esc(an)}` : 'Vorbereitete Antwort – Chat in WhatsApp wählen'}</h1>
<div class="t">${esc(text)}</div>
<a class="h" href="${esc(`whatsapp-smb://send?${q}`)}">In WhatsApp Business öffnen</a>
<a class="n" href="${esc(`https://wa.me/${an}?text=${encodeURIComponent(text)}`)}">In WhatsApp öffnen</a>
<p><small>Der Text steht dann im Eingabefeld. Gesendet wird erst, wenn du auf Senden tippst.</small></p></html>`;
}

const seite = (status, html) => new Response(html, {
  status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' },
});

const antwort = (status, daten) => new Response(typeof daten === 'string' ? daten : JSON.stringify(daten ?? {}), {
  status, headers: { 'content-type': typeof daten === 'string' ? 'text/plain' : 'application/json', 'cache-control': 'no-store' },
});

async function berechtigt(req, env) {
  const kopf = req.headers.get('authorization') || '';
  return Boolean(env.ABHOL_SCHLUESSEL) && gleich(kopf, `Bearer ${env.ABHOL_SCHLUESSEL}`);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/webhook' && req.method === 'GET') {
      const ok = url.searchParams.get('hub.mode') === 'subscribe' && env.VERIFY_TOKEN && gleich(url.searchParams.get('hub.verify_token') || '', env.VERIFY_TOKEN);
      return ok ? antwort(200, url.searchParams.get('hub.challenge') || '') : antwort(403, 'nein');
    }
    if (url.pathname === '/webhook' && req.method === 'POST') {
      const roh = await req.text();
      const sig = req.headers.get('x-hub-signature-256');
      if (!(await signaturOk(roh, sig, env.APP_SECRET))) return antwort(401, 'signatur');
      let body; try { body = JSON.parse(roh); } catch { return antwort(200, 'ok'); }
      const erlaubt = new Set(String(env.ERLAUBT || '').split(',').map(s => s.trim()).filter(Boolean));
      const von = absender(body);
      const tabellen = [];
      if (von.some(v => erlaubt.has(v))) tabellen.push('ereignisse');
      if (von.some(v => !erlaubt.has(v))) tabellen.push('kunden');
      for (const t of tabellen) {
        await env.DB.prepare(`INSERT INTO ${t} (empfangen, signatur, roh) VALUES (?, ?, ?)`).bind(new Date().toISOString(), sig, roh).run();
      }
      // Meta erwartet schnell 200, sonst wiederholt es; alles andere bleibt in der Business-App.
      return antwort(200, 'ok');
    }
    if ((url.pathname === '/abholen' || url.pathname === '/kunden') && req.method === 'GET') {
      if (!(await berechtigt(req, env))) return antwort(401, 'nein');
      const t = url.pathname === '/kunden' ? 'kunden' : 'ereignisse';
      const { results } = await env.DB.prepare(`SELECT id, empfangen, signatur, roh FROM ${t} ORDER BY id LIMIT 50`).all();
      return antwort(200, { ereignisse: results || [] });
    }
    if ((url.pathname === '/quittieren' || url.pathname === '/kunden-quittieren') && req.method === 'POST') {
      const t = url.pathname === '/kunden-quittieren' ? 'kunden' : 'ereignisse';
      if (!(await berechtigt(req, env))) return antwort(401, 'nein');
      const { bis } = await req.json().catch(() => ({}));
      if (!Number.isInteger(bis)) return antwort(400, 'bis fehlt');
      await env.DB.prepare(`DELETE FROM ${t} WHERE id <= ? OR empfangen < ?`).bind(bis, new Date(Date.now() - 7 * 864e5).toISOString()).run();
      return antwort(200, { ok: true });
    }
    if (url.pathname === '/link' && req.method === 'POST') {
      if (!(await berechtigt(req, env))) return antwort(401, 'nein');
      const { an, text } = await req.json().catch(() => ({}));
      if (!/^(\d{8,15})?$/.test(String(an ?? '-')) || typeof text !== 'string' || !text.trim() || text.length > 2000) return antwort(400, 'an oder text ungültig');
      const token = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
      await env.DB.prepare('DELETE FROM links WHERE erstellt < ?').bind(Date.now() - LINK_GUELTIG_MS).run();
      await env.DB.prepare('INSERT INTO links (token, an, text, erstellt) VALUES (?, ?, ?, ?)').bind(token, String(an), text, Date.now()).run();
      return antwort(200, { pfad: `/a/${token}` });
    }
    if (url.pathname === '/geoeffnet' && req.method === 'GET') {
      if (!(await berechtigt(req, env))) return antwort(401, 'nein');
      await env.DB.prepare('DELETE FROM geoeffnet WHERE am < ?').bind(Date.now() - 2 * LINK_GUELTIG_MS).run();
      const { results } = await env.DB.prepare('SELECT token FROM geoeffnet').all();
      return antwort(200, { token: (results || []).map(r => r.token) });
    }
    const link = req.method === 'GET' && /^\/a\/([0-9a-f]{48})$/.exec(url.pathname);
    if (link) {
      const z = await env.DB.prepare('SELECT an, text, erstellt FROM links WHERE token = ?').bind(link[1]).first();
      if (!z || Date.now() - z.erstellt > LINK_GUELTIG_MS) return seite(410, '<!doctype html><meta charset="utf-8"><p>Dieser Vorschlag ist abgelaufen.</p>');
      // Merken, dass jemand den Vorschlag gesehen hat; ein Fehler hier darf die Seite nie verhindern.
      try { await env.DB.prepare('INSERT OR IGNORE INTO geoeffnet (token, am) VALUES (?, ?)').bind(link[1], Date.now()).run(); } catch { /* nur die Erinnerung */ }
      return seite(200, linkSeite(z.an, z.text));
    }
    return antwort(404, 'nicht gefunden');
  },
};
