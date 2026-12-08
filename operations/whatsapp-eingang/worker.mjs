/**
 * Cloudflare Worker "tp-whatsapp-eingang" (Benutzer 08.12.2026): nimmt die Webhooks der WhatsApp Cloud API an
 * und legt sie fuer den Mac-Dienst operations/scripts/whatsapp-dolmetscher.mjs in eine kleine D1-Tabelle.
 *
 * Warum ein Worker und kein Tunnel: Der Mac mini braucht so keinen offenen Port und keine DNS-Aenderung
 * (workers.dev-Adresse); er holt die Ereignisse alle paar Sekunden ab und quittiert sie.
 *
 *   GET  /webhook    Pruefaufruf von Meta (hub.verify_token = VERIFY_TOKEN)
 *   POST /webhook    Ereignis; nur mit gueltiger X-Hub-Signature-256 (APP_SECRET). Gespeichert wird nur, wenn eine
 *                    Nachricht von einer Nummer aus ERLAUBT kommt (Verkaeufer, Abholer) - Kundennachrichten an die
 *                    Nummer landen nie in der Tabelle.
 *   GET  /abholen    hoechstens 50 Ereignisse (Authorization: Bearer ABHOL_SCHLUESSEL)
 *   POST /quittieren {"bis": <id>} loescht bis einschliesslich id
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
      if (absender(body).some(v => erlaubt.has(v))) {
        await env.DB.prepare('INSERT INTO ereignisse (empfangen, signatur, roh) VALUES (?, ?, ?)').bind(new Date().toISOString(), sig, roh).run();
      }
      // Meta erwartet schnell 200, sonst wiederholt es; alles andere bleibt in der Business-App.
      return antwort(200, 'ok');
    }
    if (url.pathname === '/abholen' && req.method === 'GET') {
      if (!(await berechtigt(req, env))) return antwort(401, 'nein');
      const { results } = await env.DB.prepare('SELECT id, empfangen, signatur, roh FROM ereignisse ORDER BY id LIMIT 50').all();
      return antwort(200, { ereignisse: results || [] });
    }
    if (url.pathname === '/quittieren' && req.method === 'POST') {
      if (!(await berechtigt(req, env))) return antwort(401, 'nein');
      const { bis } = await req.json().catch(() => ({}));
      if (!Number.isInteger(bis)) return antwort(400, 'bis fehlt');
      await env.DB.prepare('DELETE FROM ereignisse WHERE id <= ? OR empfangen < ?').bind(bis, new Date(Date.now() - 7 * 864e5).toISOString()).run();
      return antwort(200, { ok: true });
    }
    return antwort(404, 'nicht gefunden');
  },
};
