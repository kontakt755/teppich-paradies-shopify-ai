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

// Aufrufgrenze je Besucher: hoechstens GRENZE Anfragen je Minute und IP, gezaehlt im Speicher der
// Worker-Instanz. Nur eine schwache Bremse: Cloudflare verteilt Anfragen auf viele Instanzen, jede
// zaehlt fuer sich (README, Messung 11.12.2026). Eine harte Grenze braucht einen gemeinsamen Zaehler.
export const GRENZE = 20;
const zaehler = new Map(); // ip -> { minute, anzahl }

export function erlaubt(ip, jetztMs, speicher = zaehler) {
  const minute = Math.floor(jetztMs / 60000);
  if (speicher.size > 5000) for (const [k, v] of speicher) if (v.minute !== minute) speicher.delete(k);
  const z = speicher.get(ip);
  if (!z || z.minute !== minute) { speicher.set(ip, { minute, anzahl: 1 }); return true; }
  z.anzahl += 1;
  return z.anzahl <= GRENZE;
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

// Harte Grenze: gemeinsamer Zaehler im Durable Object (eine Instanz je IP plus eine fuer den ganzen
// Shop), damit Cloudflare-Instanzen nicht jede fuer sich zaehlen. Je IP: GRENZE je Minute,
// GRENZE_TAG je Tag; ganzer Shop: GRENZE_SHOP_TAG je Tag. Faellt der Zaehler aus, wird abgelehnt
// (das Theme legt dann die bisherigen Zeilen an) - lieber alte Kasse als unbegrenzte Varianten.
export const GRENZE_TAG = 200;
export const GRENZE_SHOP_TAG = 3000;

export function zaehle(stand, jetztMs, grenzeMinute, grenzeTag) {
  const minute = Math.floor(jetztMs / 60000);
  const tag = Math.floor(jetztMs / 86400000);
  const s = { minute, anzahlMinute: 0, tag, anzahlTag: 0, ...(stand || {}) };
  if (s.minute !== minute) { s.minute = minute; s.anzahlMinute = 0; }
  if (s.tag !== tag) { s.tag = tag; s.anzahlTag = 0; }
  s.anzahlMinute += 1;
  s.anzahlTag += 1;
  return { stand: s, ok: s.anzahlMinute <= grenzeMinute && s.anzahlTag <= grenzeTag };
}

export class Zaehler {
  constructor(state) { this.state = state; }
  async fetch(request) {
    const u = new URL(request.url);
    const gm = Number(u.searchParams.get('minute')) || GRENZE;
    const gt = Number(u.searchParams.get('tag')) || GRENZE_TAG;
    const { stand, ok } = zaehle(await this.state.storage.get('z'), Date.now(), gm, gt);
    await this.state.storage.put('z', stand);
    return new Response(ok ? 'ja' : 'nein');
  }
}

async function hartErlaubt(env, ip) {
  if (!env.ZAEHLER) return true; // ohne Bindung (Tests) nur die weiche Bremse
  try {
    const frage = async (name, minute, tag) => {
      const stub = env.ZAEHLER.get(env.ZAEHLER.idFromName(name));
      const r = await stub.fetch(`https://z/?minute=${minute}&tag=${tag}`);
      return (await r.text()) === 'ja';
    };
    if (!(await frage(`ip:${ip}`, GRENZE, GRENZE_TAG))) return false;
    return await frage('shop', 1000000, GRENZE_SHOP_TAG);
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const h = kopf(env, request.headers.get('Origin'));
    const antwort = (status, koerper) => new Response(JSON.stringify(koerper), { status, headers: h });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/festpreis') return antwort(404, { ok: false, grund: 'unbekannt' });
    const ip = request.headers.get('CF-Connecting-IP') || 'unbekannt';
    if (!erlaubt(ip, Date.now()) || !(await hartErlaubt(env, ip))) return antwort(429, { ok: false, grund: 'zu-viele-anfragen' });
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
      return antwort(200, await festpreis(adminFuer(env), anfrage, { heute, publikation: env.PUBLIKATION, rollenBundle: env.ROLLEN_BUNDLE === '1' }));
    } catch {
      // Keine Einzelheiten nach aussen; das Theme faellt auf die bisherigen Zeilen zurueck.
      return antwort(502, { ok: false, grund: 'server-fehler' });
    }
  }
};
