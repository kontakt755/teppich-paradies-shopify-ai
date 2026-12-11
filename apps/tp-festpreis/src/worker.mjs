// Cloudflare Worker: POST /festpreis  { produkt, variante, form, w, l }
// Antwort: { ok: true, variante, preisCent, vergleichCent, properties } oder { ok: false, grund }.
// Geheimnisse (wrangler secret): SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET.
// Variablen (wrangler.toml): SHOP, PUBLIKATION, ERLAUBTE_HERKUNFT (kommagetrennt), API_VERSION.
import { festpreis } from './festpreis.mjs';

let token = null; // { wert, bis } - je Worker-Instanz, Shopify-Token gilt 24 h

async function adminToken(env) {
  if (token && token.bis > Date.now()) return token.wert;
  const r = await fetch(`https://${env.SHOP}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.SHOPIFY_CLIENT_ID, client_secret: env.SHOPIFY_CLIENT_SECRET })
  });
  if (!r.ok) throw new Error(`token ${r.status}`);
  const j = await r.json();
  token = { wert: j.access_token, bis: Date.now() + Math.max(60, (j.expires_in || 3600) - 300) * 1000 };
  return token.wert;
}

function adminFuer(env) {
  return async (query, variables) => {
    const r = await fetch(`https://${env.SHOP}/admin/api/${env.API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await adminToken(env) },
      body: JSON.stringify({ query, variables })
    });
    if (!r.ok) throw new Error(`admin ${r.status}`);
    const j = await r.json();
    if (j.errors) throw new Error('admin graphql');
    return j.data;
  };
}

function kopf(env, herkunft) {
  const erlaubt = String(env.ERLAUBTE_HERKUNFT || '').split(',').map((s) => s.trim()).filter(Boolean);
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (herkunft && erlaubt.includes(herkunft)) {
    h['Access-Control-Allow-Origin'] = herkunft;
    h['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  return h;
}

export default {
  async fetch(request, env) {
    const h = kopf(env, request.headers.get('Origin'));
    const antwort = (status, koerper) => new Response(JSON.stringify(koerper), { status, headers: h });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/festpreis') return antwort(404, { ok: false, grund: 'unbekannt' });
    let anfrage;
    try {
      const text = await request.text();
      if (text.length > 2000) return antwort(400, { ok: false, grund: 'anfrage-ungueltig' });
      anfrage = JSON.parse(text);
    } catch {
      return antwort(400, { ok: false, grund: 'anfrage-ungueltig' });
    }
    try {
      const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
      return antwort(200, await festpreis(adminFuer(env), anfrage, { heute, publikation: env.PUBLIKATION }));
    } catch {
      // Keine Einzelheiten nach aussen; das Theme faellt auf die bisherigen Zeilen zurueck.
      return antwort(502, { ok: false, grund: 'server-fehler' });
    }
  }
};
