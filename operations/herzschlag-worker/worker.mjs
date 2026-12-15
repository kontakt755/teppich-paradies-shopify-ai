/**
 * Externer Herzschlag fuer den KI-Sekretaer (Cloudflare Worker `tp-herzschlag`).
 *
 * Der Mac meldet sich alle 5 Minuten per POST /ping (operations/scripts/herzschlag.mjs). Hoert der
 * Worker 15 Minuten nichts, schickt er dem Inhaber direkt eine Telegram-Nachricht. Der Cron-Lauf
 * (alle 5 Minuten) schreibt nur bei Zustandswechsel in KV (Gratis-Tarif: 1000 Schreibvorgaenge/Tag).
 * Auch ein Ping wird nur gespeichert, wenn sich die Teile aendern oder der gespeicherte Ping aelter als
 * PING_SCHREIB_MS ist (Lesen ist im Gratis-Tarif mit 100000/Tag kein Engpass).
 *
 * Secrets (nie im Repository): PING_SECRET, TELEGRAM_TOKEN, TELEGRAM_CHAT_ID. KV-Binding: HERZ.
 * Die Logik steht in reinen, exportierten Funktionen (bewerte, ...) und ist in Node testbar.
 */

export const STILL_MS = 15 * 60_000;
export const ERINNERUNG_MS = 6 * 3_600_000;
// Ein Ping wird nur gespeichert, wenn sich die Teile aendern oder der gespeicherte Ping so alt ist. Der Mac
// pingt alle 5 Minuten (mit etwas Streuung): 8 statt 10 Minuten, damit ein Ping bei 9,9 Minuten Abstand nicht
// uebersprungen wird und der gespeicherte Ping im Normalbetrieb nie die 15 Minuten von STILL_MS erreicht.
// Ergebnis: rund 144 statt 288 Schreibvorgaenge am Tag fuer die Pings.
export const PING_SCHREIB_MS = 8 * 60_000;
export const TEIL_NAMEN = Object.freeze({
  abholer: 'Telegram-Abholer steht',
  dashboard: 'Control Center antwortet nicht',
});

const UHR = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hour12: false });
export function uhrzeit(ms) { return UHR.format(new Date(ms)); }

/** Teile aus dem Ping auf bekannte Werte begrenzen; Unbekanntes zaehlt als nicht ok. */
export function normalisiereTeile(teile) {
  const t = teile && typeof teile === 'object' ? teile : {};
  return {
    abholer: ['ok', 'alt', 'fehlt'].includes(t.abholer) ? t.abholer : 'fehlt',
    dashboard: ['ok', 'aus'].includes(t.dashboard) ? t.dashboard : 'aus',
  };
}

function leererZustand() { return { alarm: null, teilSeit: {} }; }

/**
 * Bewertet den Stand. letzter: { zeit (ms), teile } oder null; zustand: { alarm, teilSeit }.
 * Rueckgabe: { nachricht: string|null, neuerZustand }. Keine Seiteneffekte.
 */
export function bewerte({ letzter, zustand, jetzt }) {
  const z = zustand && typeof zustand === 'object'
    ? { alarm: zustand.alarm || null, teilSeit: { ...(zustand.teilSeit || {}) } }
    : leererZustand();
  if (!letzter || !Number.isFinite(letzter.zeit)) return { nachricht: null, neuerZustand: z };

  // Mac still: letzter Ping zu alt.
  if (jetzt - letzter.zeit > STILL_MS) {
    if (!z.alarm || z.alarm.art !== 'mac') {
      const seit = letzter.zeit;
      return {
        nachricht: `Mac antwortet seit ${uhrzeit(seit)} nicht (Strom, Internet oder Mac aus). Bestellungen, Meldungen und Antworten im Bot ruhen, bis er wieder da ist.`,
        neuerZustand: { alarm: { art: 'mac', seit, letzterAlarm: jetzt }, teilSeit: z.teilSeit },
      };
    }
    if (jetzt - z.alarm.letzterAlarm >= ERINNERUNG_MS) {
      return {
        nachricht: `Erinnerung: Mac antwortet weiterhin nicht (seit ${uhrzeit(z.alarm.seit)}). Bestellungen, Meldungen und Antworten im Bot ruhen.`,
        neuerZustand: { alarm: { ...z.alarm, letzterAlarm: jetzt }, teilSeit: z.teilSeit },
      };
    }
    return { nachricht: null, neuerZustand: z };
  }

  // Ping frisch: Teile verfolgen (seit wann ist ein Teil nicht ok).
  const teile = normalisiereTeile(letzter.teile);
  const teilSeit = {};
  for (const name of Object.keys(TEIL_NAMEN)) {
    if (teile[name] !== 'ok') teilSeit[name] = z.teilSeit[name] ?? jetzt;
  }
  const kaputt = Object.keys(teilSeit).filter(n => jetzt - teilSeit[n] > STILL_MS).sort();

  if (z.alarm?.art === 'mac') {
    // Mac wieder da; haengende Teile meldet der naechste Lauf.
    return {
      nachricht: `Mac ist wieder da (Ausfall ${uhrzeit(z.alarm.seit)} bis ${uhrzeit(jetzt)}).`,
      neuerZustand: { alarm: null, teilSeit },
    };
  }

  if (kaputt.length === 0) {
    if (z.alarm) {
      const namen = (z.alarm.teile || []).map(n => TEIL_NAMEN[n]).join('; ');
      return {
        nachricht: `Wieder in Ordnung (vorher: ${namen}; Ausfall ${uhrzeit(z.alarm.seit)} bis ${uhrzeit(jetzt)}).`,
        neuerZustand: { alarm: null, teilSeit },
      };
    }
    return { nachricht: null, neuerZustand: { alarm: null, teilSeit } };
  }

  const schluessel = kaputt.join(',');
  const text = kaputt.map(n => TEIL_NAMEN[n]).join('; ');
  if (!z.alarm || (z.alarm.teile || []).join(',') !== schluessel) {
    const seit = Math.min(...kaputt.map(n => teilSeit[n]));
    return {
      nachricht: `Der Mac antwortet, aber: ${text} (seit ${uhrzeit(seit)}).`,
      neuerZustand: { alarm: { art: 'teile', teile: kaputt, seit, letzterAlarm: jetzt }, teilSeit },
    };
  }
  if (jetzt - z.alarm.letzterAlarm >= ERINNERUNG_MS) {
    return {
      nachricht: `Erinnerung: ${text} (seit ${uhrzeit(z.alarm.seit)}).`,
      neuerZustand: { alarm: { ...z.alarm, letzterAlarm: jetzt }, teilSeit },
    };
  }
  return { nachricht: null, neuerZustand: { alarm: z.alarm, teilSeit } };
}

/** Zeitkonstanter Vergleich: beide Seiten per SHA-256 auf gleiche Laenge, dann XOR ueber alle Bytes. */
export async function gleichZeitkonstant(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export async function sendeTelegram(env, text, holen = globalThis.fetch) {
  const url = `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`;
  let antwort;
  try {
    antwort = await holen(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
    });
  } catch {
    // Der Fehlertext der Laufzeit kann die URL (mit Token) enthalten: nie weitergeben.
    throw new Error('Telegram nicht erreichbar');
  }
  if (!antwort.ok) throw new Error(`Telegram antwortet mit ${antwort.status}`);
}

/** Gespeicherter Ping noch jung und mit denselben Teilen? Dann muss nichts geschrieben werden. */
async function istUnveraendert(env, teile, jetzt) {
  let gespeichert = null;
  try {
    const roh = await env.HERZ.get('ping');
    gespeichert = roh ? JSON.parse(roh) : null;
  } catch { return false; } // Lesefehler oder kaputtes JSON: lieber schreiben
  if (!gespeichert || !Number.isFinite(gespeichert.zeit)) return false;
  const alter = jetzt - gespeichert.zeit;
  if (alter < 0 || alter >= PING_SCHREIB_MS) return false;
  const alt = normalisiereTeile(gespeichert.teile);
  return Object.keys(TEIL_NAMEN).every(n => alt[n] === teile[n]);
}

export async function behandlePing(request, env, jetzt = Date.now()) {
  const m = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '');
  if (!env.PING_SECRET || !m || !(await gleichZeitkonstant(m[1], env.PING_SECRET))) return new Response(null, { status: 401 });
  let koerper;
  try { koerper = await request.json(); } catch { return new Response(null, { status: 400 }); }
  const teile = normalisiereTeile(koerper?.teile);
  if (await istUnveraendert(env, teile, jetzt)) return new Response(null, { status: 204 });
  // Ohne Ablaufzeit: sonst verfiele der letzte Ping nach Tagen und ein langer Ausfall wuerde nicht mehr erinnert (Codex-Review #2817).
  await env.HERZ.put('ping', JSON.stringify({ zeit: jetzt, teile }));
  return new Response(null, { status: 204 });
}

export async function lauf(env, jetzt = Date.now(), holen = globalThis.fetch) {
  const rohPing = await env.HERZ.get('ping');
  const rohZustand = await env.HERZ.get('zustand');
  let letzter = null;
  let zustand = null;
  try { letzter = rohPing ? JSON.parse(rohPing) : null; } catch { letzter = null; }
  try { zustand = rohZustand ? JSON.parse(rohZustand) : null; } catch { zustand = null; }
  const { nachricht, neuerZustand } = bewerte({ letzter, zustand, jetzt });
  // Erst senden, dann Zustand sichern: scheitert Telegram, kommt der naechste Lauf nochmal.
  if (nachricht) await sendeTelegram(env, nachricht, holen);
  const alt = JSON.stringify(zustand ?? leererZustand());
  const neu = JSON.stringify(neuerZustand);
  if (alt !== neu) await env.HERZ.put('zustand', neu);
  return { gesendet: Boolean(nachricht), geschrieben: alt !== neu };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/ping') return new Response(null, { status: 404 });
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    return behandlePing(request, env);
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(lauf(env).catch(e => console.error('Herzschlag-Lauf fehlgeschlagen:', e?.message || 'Fehler')));
  },
};
