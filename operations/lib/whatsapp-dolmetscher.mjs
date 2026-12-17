/**
 * WhatsApp-Dolmetscher (Benutzer 08.12.2026): Die Verkaeufer schreiben an die zweite Firmennummer eine Nachricht,
 * die mit dem Rufnamen des Abholers beginnt ("<Rufname>, hol morgen …"). Der Dienst kuerzt den Auftrag auf einfache Saetze, schickt ihn dem Abholer auf Deutsch
 * und Tuerkisch und uebersetzt dessen Antwort (Tuerkisch, Bulgarisch oder einfaches Deutsch) zurueck an den Verkaeufer.
 *
 * Alles andere an die Nummer bleibt unangetastet: kein Lesebestaetigen, keine Antwort - dort antwortet weiter ein
 * Mensch in der WhatsApp-Business-App (Coexistence).
 *
 * Reine Funktionen ohne Netz und Dateien (ausser den KI-Aufrufen in ki*). Der Dienst steht in
 * operations/scripts/whatsapp-dolmetscher.mjs.
 */
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { e164 } from './whatsapp-api.mjs';
import { trVon } from './kettel-nachrichten.mjs';

export const STUNDE = 3600_000;
/** Meta laesst freie Texte nur 24 h nach der letzten Nachricht des Empfaengers zu; mit Abstand. */
export const FENSTER_MS = 23.5 * STUNDE;
/** So lange gehoert eine Antwort des Abholers ohne Zitat zum letzten Auftrag. */
export const ANTWORT_ZUORDNUNG_MS = 48 * STUNDE;
// Seit 2026-12-14 nur noch Tuerkisch an den Abholer (Wunsch Inhaber: sonst zu viel Text). Die zweisprachige Vorlage laden_auftrag bleibt bei Meta ungenutzt.
export const VORLAGE_AUFTRAG = 'laden_auftrag_tr';
export const VORLAGE_SPRACHE = { [VORLAGE_AUFTRAG]: 'tr' };
export const VORLAGE_ANTWORT = 'laden_antwort';

// --- Signatur -----------------------------------------------------------------

/** X-Hub-Signature-256 ("sha256=<hex>") ueber den unveraenderten Rohtext, zeitkonstant verglichen. */
export function signaturGueltig(roh, kopf, appSecret) {
  if (!appSecret || !kopf || !/^sha256=[0-9a-f]{64}$/i.test(String(kopf))) return false;
  const soll = Buffer.from(crypto.createHmac('sha256', appSecret).update(Buffer.from(String(roh), 'utf8')).digest('hex'), 'utf8');
  const ist = Buffer.from(String(kopf).slice(7).toLowerCase(), 'utf8');
  return soll.length === ist.length && crypto.timingSafeEqual(soll, ist);
}

// --- Webhook lesen ------------------------------------------------------------

/**
 * Eingehende Nachrichten aus einem Webhook-Body (nur Feld "messages" an unsere Nummer).
 * @returns {Array<{id, von, zeit:number, typ, text:string|null, zitiert:string|null, name:string|null}>}
 */
export function nachrichtenAus(body, phoneNumberId = null) {
  const aus = [];
  for (const entry of body?.entry || []) {
    for (const ch of entry?.changes || []) {
      if (ch?.field !== 'messages') continue;
      const v = ch.value || {};
      if (phoneNumberId && v.metadata?.phone_number_id && String(v.metadata.phone_number_id) !== String(phoneNumberId)) continue;
      const namen = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, c.profile?.name || null]));
      for (const m of v.messages || []) {
        if (!m?.id || !m?.from) continue;
        // Reaktion: kein context, die Bezugsnachricht steht in reaction.message_id; Emoji leer = Reaktion entfernt.
        const reaktion = m.type === 'reaction';
        aus.push({
          id: m.id, von: String(m.from), zeit: Number(m.timestamp || 0) * 1000, typ: m.type || 'unbekannt',
          text: m.type === 'text' ? String(m.text?.body ?? '') : (m.type === 'button' ? String(m.button?.text ?? '') : (reaktion ? String(m.reaction?.emoji ?? '') : null)),
          zitiert: (reaktion ? m.reaction?.message_id : m.context?.id) || null, name: namen[m.from] || null,
        });
      }
    }
  }
  return aus;
}

// --- Rollen und Erkennen ---------------------------------------------------------

/**
 * Rollen aus den privaten Stammdaten: absender.verkaeufer = [{name, whatsapp}], absender.abholer = {name, whatsapp}.
 * Steht absender.dolmetscherTest = {abholer: {name, whatsapp}} in den Stammdaten, gehen die Auftraege an diesen
 * Testempfaenger statt an den echten Abholer (Probebetrieb; der Eintrag wird erst nach Ja des Benutzers entfernt).
 */
export function rollenAus(absender = {}, { test = Boolean(absender.dolmetscherTest?.abholer) } = {}) {
  const verkaeufer = (absender.verkaeufer || []).map(v => ({ name: String(v.name || '').trim(), nummer: e164(v.whatsapp) })).filter(v => v.name && v.nummer);
  const quelle = test ? absender.dolmetscherTest?.abholer : absender.abholer;
  const abholer = quelle && e164(quelle.whatsapp) ? { name: String(quelle.name || 'Test').trim(), nummer: e164(quelle.whatsapp) } : null;
  return { verkaeufer, abholer, rufname: String(absender.abholer?.name || '').trim() || null };
  // Ohne Rufnamen wird nichts erkannt (auftragstext liefert null).
}

const ohneAkzent = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/İ/g, 'I');

/** "<Rufname>, hol morgen …" -> "hol morgen …"; null, wenn die Nachricht nicht mit dem Rufnamen beginnt. */
export function auftragstext(text, rufname) {
  if (!rufname) return null;
  const t = String(text || '').trim();
  const name = ohneAkzent(rufname).toLowerCase();
  const kopf = ohneAkzent(t.slice(0, name.length + 1)).toLowerCase();
  if (!kopf.startsWith(name) || /[a-z0-9]/i.test(kopf.slice(name.length))) return null;
  const rest = t.slice(name.length).replace(/^[\s,.:;!\-–—]+/, '').trim();
  return rest || null;
}

/**
 * Was mit einer eingehenden Nachricht geschieht. Rein.
 * @returns {{art:'auftrag', verkaeufer, text} | {art:'antwort', auftrag} | {art:'ignorieren', grund}}
 */
export function einordnen(n, { rollen, auftraege = [], jetzt = Date.now() }) {
  // Systemereignisse und nicht unterstuetzte Nachrichten sind keine Antwort; eine entfernte Reaktion auch nicht.
  if (['system', 'unsupported'].includes(n.typ)) return { art: 'ignorieren', grund: `kein Inhalt (${n.typ})` };
  if (n.typ === 'reaction' && !String(n.text || '').trim()) return { art: 'ignorieren', grund: 'Reaktion entfernt' };
  const verkaeufer = rollen.verkaeufer.find(v => v.nummer === n.von);
  if (verkaeufer) {
    const text = n.typ === 'text' ? auftragstext(n.text, rollen.rufname) : null;
    // Ein Verkaeufer, der zugleich Testempfaenger ist, antwortet ohne Rufnamen: dann ist es eine Antwort.
    if (text) return { art: 'auftrag', verkaeufer, text };
  }
  if (rollen.abholer && n.von === rollen.abholer.nummer) {
    // Eine Reaktion gehoert nur zu genau dem Auftrag, auf den sie sich bezieht - nie zum neuesten.
    if (n.typ === 'reaction') {
      const bezug = n.zitiert && auftraege.find(a => a.gesendetId === n.zitiert);
      return bezug ? { art: 'antwort', auftrag: bezug } : { art: 'ignorieren', grund: 'Reaktion ohne bekannten Auftrag' };
    }
    const passend = (n.zitiert && auftraege.find(a => a.gesendetId === n.zitiert))
      || [...auftraege].filter(a => a.abholer === n.von && jetzt - a.zeit < ANTWORT_ZUORDNUNG_MS).sort((x, y) => y.zeit - x.zeit)[0];
    if (passend) return { art: 'antwort', auftrag: passend };
    return { art: 'ignorieren', grund: 'Abholer ohne offenen Auftrag' };
  }
  return { art: 'ignorieren', grund: verkaeufer ? 'Verkäufer ohne Rufnamen' : 'fremde Nummer' };
}

// --- KI ------------------------------------------------------------------------

const DATUM = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });

export function promptAuftrag(text, { jetzt = new Date(), name = 'der Fahrer' } = {}) {
  return [
    `Du bist Dolmetscher in einem Bodenbelag-Laden. Ein Verkäufer gibt dem Fahrer ${name} einen Auftrag.`,
    `${name} spricht Türkisch und nur wenig Deutsch.`,
    `Heute ist ${DATUM.format(jetzt)}.`,
    '',
    'Aufgabe: Kürze den Auftrag auf höchstens drei sehr einfache, kurze Sätze und übersetze sie ins Türkische.',
    '- Ein Satz enthält "bitte" (Deutsch) bzw. "lütfen" (Türkisch).',
    '- Keine Anrede, kein Gruß, kein Dank, kein Absender (das ergänzt das Programm).',
    '- Relative Tage ("morgen", "Freitag") zusätzlich als Wochentag und Datum, z. B. "morgen (Mi 09.12.)".',
    '- Zahlen, Auftragsnummern (#1290), Mengen, Maße, Firmen- und Produktnamen genau übernehmen, nichts erfinden.',
    '- Ist etwas unklar, nichts ergänzen.',
    '',
    'Antworte nur mit JSON in einer Zeile: {"de":"…","tr":"…"}',
    '',
    'Auftrag:',
    '"""',
    String(text).slice(0, 2000),
    '"""',
  ].join('\n');
}

export function promptAntwort(text, { name = 'der Fahrer' } = {}) {
  return [
    `Du bist Dolmetscher in einem Bodenbelag-Laden. Der Fahrer ${name} antwortet einem Verkäufer.`,
    `${name} schreibt Türkisch, Bulgarisch oder einfaches Deutsch, oft ohne Satzzeichen und mit Tippfehlern.`,
    '',
    'Aufgabe: Übersetze die Antwort in klares, kurzes Deutsch. Sinn genau wiedergeben, nichts ergänzen.',
    'Zahlen, Auftragsnummern, Uhrzeiten, Firmen- und Produktnamen genau übernehmen.',
    'Gib die Ausgangssprache als Kürzel an: tr, bg, de oder andere.',
    '',
    'Antworte nur mit JSON in einer Zeile: {"de":"…","sprache":"tr"}',
    '',
    `Antwort von ${name}:`,
    '"""',
    String(text).slice(0, 2000),
    '"""',
  ].join('\n');
}

/** Erstes JSON-Objekt aus einer KI-Antwort (auch mit Codeblock drumherum). */
export function jsonAus(text) {
  const t = String(text || '');
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

/** Zahlen und Auftragsnummern aus dem Original muessen in der Uebersetzung stehen. */
const zahlen = t => (String(t).match(/#?\d+(?:[.,]\d+)?/g) || []).map(z => z.replace(',', '.'));
// Das # vor Auftragsnummern zaehlt nicht: "1290" und "#1290" sind dieselbe Zahl (in beide Richtungen).
const ohneRaute = x => x.replace(/^#/, '');
const fehlendeZahlen = (original, ziel) => { const z = new Set(zahlen(ziel).map(ohneRaute)); return zahlen(original).filter(x => !z.has(ohneRaute(x))); };
const einzeilig = t => String(t ?? '').replace(/[ \t]+/g, ' ').trim();

/** Prueft die Auftrags-Uebersetzung; liefert {ok, de, tr, fehler[]}. */
export function pruefeAuftrag(original, j) {
  const fehler = [];
  const de = einzeilig(j?.de); const tr = einzeilig(j?.tr);
  if (!de || !tr) fehler.push('leer');
  if (de.length > 500 || tr.length > 600) fehler.push('zu lang');
  if (de && tr && de === tr) fehler.push('nicht übersetzt');
  const fehltDe = fehlendeZahlen(original, de); const fehltTr = fehlendeZahlen(original, tr);
  if (fehltDe.length || fehltTr.length) fehler.push(`Zahl fehlt: ${[...new Set([...fehltDe, ...fehltTr])].join(', ')}`);
  return { ok: !fehler.length, de, tr, fehler };
}

export function pruefeAntwort(original, j) {
  const fehler = [];
  const de = einzeilig(j?.de);
  const sprache = /^(tr|bg|de)$/.test(String(j?.sprache || '')) ? j.sprache : 'andere';
  if (!de) fehler.push('leer');
  if (de.length > 1200) fehler.push('zu lang');
  const fehlt = fehlendeZahlen(original, de);
  if (fehlt.length) fehler.push(`Zahl fehlt: ${fehlt.join(', ')}`);
  return { ok: !fehler.length, de, sprache, fehler };
}

function bin(env, name, variable) {
  if (env[variable]) return env[variable];
  const lokal = path.join(os.homedir(), '.local', 'bin', name);
  return fs.existsSync(lokal) ? lokal : name;
}

function starte(befehl, args, { env, cwd, zeitlimitMs }) {
  return new Promise((resolve, reject) => {
    const kind = spawn(befehl, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let aus = ''; let err = '';
    const uhr = setTimeout(() => kind.kill('SIGTERM'), zeitlimitMs);
    kind.stdout.on('data', d => { aus += d; });
    kind.stderr.on('data', d => { err += d; });
    kind.on('error', e => { clearTimeout(uhr); reject(e); });
    kind.on('close', code => { clearTimeout(uhr); code === 0 ? resolve(aus) : reject(new Error(`${path.basename(befehl)} endete mit ${code ?? 'Zeitlimit'}: ${err.slice(0, 200)}`)); });
  });
}

/** Claude ueber das Abo: ohne Werkzeuge, ohne Sitzung, kein API-Schluessel. */
export async function kiClaude(prompt, { env = process.env, cwd = os.tmpdir(), zeitlimitMs = 90_000, modell = 'sonnet' } = {}) {
  const sauber = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(CLAUDE|ANTHROPIC_)/.test(k)));
  const nutzer = env.USER || env.LOGNAME || os.userInfo().username;
  const args = ['-p', '--model', modell, '--tools', '', '--output-format', 'json', '--no-session-persistence', '--disable-slash-commands', '--permission-mode', 'dontAsk', '--', prompt];
  const aus = await starte(bin(env, 'claude', 'TP_CLAUDE_BIN'), args, { env: { ...sauber, USER: nutzer, LOGNAME: nutzer }, cwd, zeitlimitMs });
  let t = aus; try { t = String(JSON.parse(aus).result ?? ''); } catch { /* reiner Text */ }
  return t;
}

/** Gemini per Antigravity-CLI agy (Google-Anmeldung, kein API-Schluessel), Plan-Modus. */
export async function kiGemini(prompt, { env = process.env, cwd = os.tmpdir(), zeitlimitMs = 90_000, modell = env.TP_GEMINI_MODELL || 'gemini-4-hydrogen-medium' } = {}) {
  const args = [`-p=${prompt}`, '--mode', 'plan', '--output-format', 'json', '--model', modell, '--print-timeout', '2m'];
  const aus = await starte(bin(env, 'agy', 'AGY_BIN'), args, { env, cwd, zeitlimitMs });
  const zeile = aus.trim().split('\n').filter(z => z.trim().startsWith('{')).at(-1);
  try { return String(JSON.parse(zeile).response ?? ''); } catch { return aus; }
}

/**
 * Uebersetzen mit Rueckfall: zuerst Claude; bei Fehler, Zeitlimit oder ungueltigem Ergebnis Gemini.
 * Liefert {ok, ...ergebnis, ki, fehler[]}.
 */
export async function uebersetze(art, text, { ki = [['claude', kiClaude], ['gemini', kiGemini]], jetzt = new Date(), name } = {}) {
  const prompt = art === 'auftrag' ? promptAuftrag(text, { jetzt, name }) : promptAntwort(text, { name });
  const pruefe = art === 'auftrag' ? pruefeAuftrag : pruefeAntwort;
  const fehler = [];
  for (const [name, fn] of ki) {
    try {
      const r = pruefe(text, jsonAus(await fn(prompt)));
      if (r.ok) return { ...r, ki: name, fehler };
      fehler.push(`${name}: ${r.fehler.join('; ')}`);
    } catch (e) { fehler.push(`${name}: ${String(e?.message || e).slice(0, 200)}`); }
  }
  return { ok: false, ki: null, fehler };
}

// --- Texte -----------------------------------------------------------------------

/** Freier Text an den Abholer (im 24-Stunden-Fenster): nur Tuerkisch, mit dem Namen des Absenders. */
export function textAnAbholer({ abholerName, verkaeufer, tr }) {
  return [`Merhaba ${abholerName}, ${trVon(verkaeufer)} mesaj:`, tr, 'Teşekkürler!'].join('\n');
}

/** Parameter der Vorlage laden_auftrag_tr (Meta: keine Zeilenumbrueche in Platzhaltern). */
export const vorlageAuftragParams = ({ abholerName, verkaeufer, tr }) =>
  [abholerName, verkaeufer, einzeilig(tr).replace(/\n/g, ' ')];

const SPRACHE = { tr: 'Türkisch', bg: 'Bulgarisch', de: 'Deutsch', andere: 'einer anderen Sprache' };

/** Antwort an den Verkaeufer; das Original darunter, damit nichts verloren geht. */
export function textAnVerkaeufer({ abholerName, de, sprache, original }) {
  const kopf = sprache === 'de' ? `Antwort von ${abholerName}:` : `Antwort von ${abholerName} (aus dem ${SPRACHE[sprache] || 'Original'} übersetzt):`;
  const zeilen = [kopf, de];
  if (sprache !== 'de' && original) zeilen.push('', `Original: ${String(original).trim().slice(0, 500)}`);
  return zeilen.join('\n');
}

export const vorlageAntwortParams = ({ abholerName, de }) => [abholerName, einzeilig(de).replace(/\n/g, ' ')];

/** Hinweis an den Verkaeufer, wenn etwas nicht uebersetzbar ist (Sprachnachricht, Foto, KI gestoert). */
export function hinweisAnVerkaeufer(art, abholerName) {
  if (art === 'medien') return `${abholerName} hat eine Sprachnachricht oder ein Foto geschickt – bitte in der WhatsApp-Business-App ansehen.`;
  if (art === 'auftrag-gestoert') return `Dolmetscher gerade gestört – Nachricht ging NICHT an ${abholerName}. Bitte später noch einmal oder direkt schreiben.`;
  return `Antwort von ${abholerName} konnte nicht übersetzt werden – bitte in der WhatsApp-Business-App ansehen.`;
}

// --- Vorlagen bei Meta ----------------------------------------------------------

/** Texte der Utility-Vorlagen, wie sie bei Meta eingereicht werden (Reihenfolge = Parameter oben). */
export const VORLAGEN = {
  [VORLAGE_AUFTRAG]: {
    sprache: 'tr',
    text: 'Merhaba {{1}}, Teppich Paradies mağazasından {{2}} yeni bir iş gönderdi. İş: {{3}} Çok teşekkürler!',
    beispiel: ['Mert', 'Paul', 'Lütfen yarın (Çarşamba 09.12.) toptancıdan 2 rulo halıfleks al, #1290 için.'],
  },
  [VORLAGE_ANTWORT]: {
    text: 'Antwort von {{1}} zu Ihrem Auftrag: {{2}} (übersetzt, Teppich Paradies)',
    beispiel: ['Mert', 'Ich hole die Ware morgen um 9 Uhr ab.'],
  },
};

// --- Zustand ---------------------------------------------------------------------

export function leererZustand() { return { verarbeitet: {}, auftraege: [], fenster: {} }; }

/** Alte Eintraege weg: verarbeitete IDs nach 7 Tagen, Auftraege nach 7 Tagen, hoechstens 50. */
export function aufraeumen(z, jetzt = Date.now()) {
  const grenze = jetzt - 7 * 24 * STUNDE;
  z.verarbeitet = Object.fromEntries(Object.entries(z.verarbeitet || {}).filter(([, t]) => t > grenze));
  z.auftraege = (z.auftraege || []).filter(a => a.zeit > grenze).slice(-50);
  z.fenster = Object.fromEntries(Object.entries(z.fenster || {}).filter(([, t]) => t > jetzt - 2 * 24 * STUNDE));
  return z;
}

export const fensterOffen = (z, nummer, jetzt = Date.now()) => Boolean(z.fenster?.[nummer] && jetzt - z.fenster[nummer] < FENSTER_MS);
