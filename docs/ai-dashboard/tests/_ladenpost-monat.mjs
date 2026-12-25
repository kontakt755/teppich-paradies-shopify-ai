/**
 * Monats-Haertetest der Ladenpost: ein Laden-Postfach als Attrappe, ein Monat Ladenbetrieb aus Bausteinen, zwei bis
 * vier Mitarbeiter und ein Pruefer fuer die Kerneigenschaft "Kein Kundenanliegen verschwindet unbemerkt".
 *
 * Nur erfundene Daten (Namen, Adressen unter example.com/.org/.net/.invalid, Nummern). Kein Netz, kein echtes
 * Postfach, kein Mailserver: Versand und kontakt@ sind Listen im Arbeitsspeicher. Die Ladenpost selbst
 * (scripts/ladenpost-api.mjs, Vorgaenge, Rueckfragen, Sendekennungen) laeuft echt gegen einen Wegwerfordner.
 *
 * Zufall mit festem Startwert: derselbe Startwert ergibt denselben Monat, ein Fehler ist also nachstellbar
 * (`LP_MONAT_SEED=<zahl> node --test docs/ai-dashboard/tests/ladenpost-monat.test.mjs`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createLadenpost } from '../../../scripts/ladenpost-api.mjs';
import * as echt from '../../../operations/lib/ladenpost.mjs';
import * as schreib from '../../../operations/lib/ladenpost-schreiben.mjs';
import { leseVorgaenge, vorgaengePfad } from '../../../operations/lib/ladenpost-vorgaenge.mjs';
import { ladenPostfachPfad } from '../../../operations/lib/laden-mails.mjs';
import { postfachPfad } from '../../../operations/lib/nachfass-versand.mjs';
import { stammdatenPfad } from '../../../operations/lib/lieferanten.mjs';
import { startAbschnitte, tagVon } from '../lib/ladenpost.mjs';
import { wegwerfOrdner } from '../../../scripts/test-temp.mjs';
import { echterPostweg } from './_ladenpost-postweg.mjs';

export const LADEN = 'laden@example.invalid';
export const HAUPT = 'kontakt@example.invalid';
export const BOUNCE = 'mailer-daemon@mx.example.net';
export const LIEFERANT = 'auftrag@lieferant-a.example';
/** Steht nur in der kontakt@-Attrappe. Taucht es in einer Antwort der Ladenpost auf, ist Vertrauliches sichtbar. */
export const VERTRAULICH = ['VERTRAULICH-Betreff', 'GEHEIMTEXT', 'anwalt-kopie@example.org'];
const MIN = 60_000;
const STUNDE = 60 * MIN;
const TAG = 24 * STUNDE;
export const ruhe = async () => { for (let i = 0; i < 30; i += 1) await new Promise(r => { setImmediate(r); }); };

/** Zufall mit festem Startwert (mulberry32). */
export function zufall(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = (x, y) => x + Math.floor(r() * (y - x + 1));
  r.wahl = l => l[Math.floor(r() * l.length)];
  r.ja = p => r() < p;
  return r;
}

const ORDNER_UNSICHTBAR = new Set(['Papierkorb', 'Spam']);

/**
 * Laden-Postfach und Ladenpost wie im Dienst. Ordner: INBOX, Gesendet, Archiv, Papierkorb, Spam. Eine verschobene
 * Mail bekommt wie bei IMAP eine neue Kennung. `s.stoerung` steuert den naechsten Versand:
 * 'vorher' (Verbindung weg, Mail nicht raus), 'unklar' (Mail raus, Antwort des Servers fehlt), 'absturz' (Mail raus,
 * Dienst stirbt vor dem Vermerk). `postweg: 'imap'`: derselbe Laden, aber mit dem echten Lese- und Schreibweg der
 * Ladenpost gegen den nachgebauten Mailserver und mit Outlook daneben (_ladenpost-postweg.mjs).
 */
export function attrappe({ personen, start, postweg = 'attrappe' }) {
  const dir = wegwerfOrdner('lp-monat-');
  fs.writeFileSync(ladenPostfachPfad(dir), JSON.stringify({ host: 'imap.example.invalid', benutzer: LADEN, passwort: 'test-passwort' }), { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), JSON.stringify(personen));
  fs.writeFileSync(path.join(dir, 'ladenpost-signatur.txt'), 'Testladen am Testweg 1');
  fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
  fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: 'smtp.example.invalid', port: 465, benutzer: HAUPT, passwort: 'test-passwort' }), { mode: 0o600 });
  fs.mkdirSync(path.dirname(stammdatenPfad(dir)), { recursive: true });
  fs.writeFileSync(stammdatenPfad(dir), JSON.stringify({ lieferanten: { A: { name: 'Lieferant A', postfachDomains: ['lieferant-a.example'] } } }));

  const s = { dir, uhr: new Date(start), mails: new Map(), zugestellt: [], kontakt: [], nr: 0, stoerung: null, unzustellbar: new Set(), neueMails: [], beiZustellung: null, versuch: null, antworten: 0, vertraulich: [], umgezogen: null };
  const eigen = a => /@example\.invalid$/i.test(a);
  s.neueId = () => `m${(s.nr += 1)}`;
  s.ziel = name => name;
  /** Eine Mail liegt im Postfach; gibt sie mit ihrer Kennung zurueck. */
  s.lege = m => { const id = s.neueId(); const neu = { messageId: `<${id}@example.com>`, ...m, id }; s.mails.set(id, neu); return neu; };
  /** Eine Mail kommt an. `art`: kunde, auto, spam, newsletter, bounce, lieferant, fwd, portal. */
  s.empfange = ({ adresse, name = '', betreff, art = 'kunde', ordner = 'INBOX', fall = null, messageId = null, text = 'Testtext', ...kopfdaten }) => {
    const m = s.lege({ adresse: adresse.toLowerCase(), name, am: s.uhr.toISOString(), betreff, vonUns: false, intern: eigen(adresse), ordner, beantwortet: false, gelesen: false, ...(messageId ? { messageId } : {}), art, fall, text, ...kopfdaten });
    s.neueMails.push(m);
    return m;
  };
  const kopf = m => ({ id: m.id, adresse: m.adresse, am: m.am, name: m.name, betreff: m.betreff, vonUns: m.vonUns, posteingang: m.ordner === 'INBOX', ...(m.ordner === 'Gesendet' ? { gesendet: true } : {}), intern: m.intern });
  s.sichtbar = (tage = 30, jetzt = s.uhr) => [...s.mails.values()].filter(m => !ORDNER_UNSICHTBAR.has(m.ordner) && jetzt - new Date(m.am) <= tage * TAG);
  const lib = {
    ...echt,
    ordnerListe: async () => ['INBOX', 'Gesendet', 'Archiv', 'Papierkorb', 'Spam'].map(n => ({ schluessel: n, name: n, art: n === 'INBOX' ? 'eingang' : n === 'Gesendet' ? 'gesendet' : n === 'Papierkorb' ? 'papierkorb' : n === 'Spam' ? 'spam' : 'ordner', mails: 0, ungelesen: 0 })),
    juengsteMails: async (_, { tage = 30, jetzt = s.uhr } = {}) => s.sichtbar(tage, jetzt).map(kopf),
    mailListe: async () => ({ mails: [], gesamt: 0, weiter: null }),
    mailLesen: async (_, { id }) => {
      const m = s.mails.get(id);
      if (!m) throw new echt.ImapFehler('Diese Mail liegt nicht mehr hier.');
      const g = { name: m.name, adresse: m.adresse };
      const wir = { name: 'Testladen', adresse: LADEN };
      const antwortAn = m.vonUns ? [m.adresse] : echt.KEINE_ANTWORT.test(m.adresse) ? [] : [m.adresse];
      return { id, art: m.ordner === 'INBOX' ? 'eingang' : 'ordner', am: m.am, gegenueber: g, von: m.vonUns ? wir : g, an: m.vonUns ? m.adresse : LADEN, kopie: '', antwortAn, betreff: m.betreff, text: m.text, messageId: m.messageId, referenzen: [], dateien: [], beantwortet: m.beantwortet, vonUns: m.vonUns, gelesen: true };
    },
    mailsMit: async (_, adresse, { tage = 365, jetzt = s.uhr } = {}) => s.sichtbar(tage, jetzt).filter(m => m.adresse === adresse).map(m => ({ id: m.id, am: m.am, betreff: m.betreff, vonUns: m.vonUns, art: m.ordner === 'INBOX' ? 'eingang' : m.ordner === 'Gesendet' ? 'gesendet' : 'ordner' })),
    anhaengeLesen: async () => [],
  };
  const schreiben = {
    ...schreib,
    sendeLadenmail: async (_, x) => {
      const art = s.stoerung; s.stoerung = null;
      if (art === 'vorher') throw Object.assign(new Error('Verbindung weg'), { schritt: 'Verbindung' });
      const empfaenger = [...x.an, ...(x.kopie || [])].map(a => a.toLowerCase());
      const z = { am: s.uhr.toISOString(), an: empfaenger, betreff: x.betreff, antwortAuf: x.antwortAuf, versuch: s.versuch };
      s.zugestellt.push(z);
      s.beiZustellung?.(z);
      if (art === 'unklar') throw Object.assign(new Error('Antwort fehlt'), { unklar: true });
      if (art === 'absturz') return new Promise(() => {});
      const ziel = empfaenger.find(a => !eigen(a)) || empfaenger[0];
      const id = s.neueId();
      s.mails.set(id, { id, adresse: ziel, name: '', am: s.uhr.toISOString(), betreff: x.betreff, vonUns: true, intern: false, ordner: 'Gesendet', beantwortet: false, gelesen: true, messageId: `<${id}@example.invalid>`, art: 'aus', text: x.text });
      if (x.antwortAuf && s.mails.has(x.antwortAuf)) s.mails.get(x.antwortAuf).beantwortet = true;
      return { hinweis: null };
    },
    verschiebe: async (_, { id, ziel, vorher }) => {
      const m = s.mails.get(id);
      if (!m) throw new echt.ImapFehler('Diese Mail liegt nicht mehr hier.');
      await vorher?.(ziel === 'Papierkorb' ? 'papierkorb' : 'ordner');
      s.mails.delete(id);
      const neu = { ...m, id: s.neueId(), ordner: ziel };
      s.mails.set(neu.id, neu);
      s.beiUmzug?.(id, neu.id);
      s.umgezogen = neu.id;
      return { nach: ziel, art: ziel === 'Papierkorb' ? 'papierkorb' : 'ordner', id: neu.id };
    },
    markiereGelesen: async () => {},
  };
  /** kontakt@ (Gmail-Nachbau): nur Gesendet. Liefert mehr als die echte Abfrage, damit ein Durchreichen auffiele. */
  const hauptGesendet = async (adressen, { tage = 30 } = {}) => s.kontakt
    .filter(k => s.uhr - new Date(k.am) <= tage * TAG && k.an.some(a => adressen.includes(a)))
    .map(k => ({ an: k.an, am: k.am, automatisch: false, betreff: `${VERTRAULICH[0]} ${k.betreff}`, text: VERTRAULICH[1], bezug: 'adresse' }));
  const api = { kundenDetail: () => ({ verfuegbar: false }), kundenSuche: () => ({ treffer: [] }) };
  const pruefeAntwort = (name, wert) => {
    const t = JSON.stringify(wert ?? null);
    for (const v of VERTRAULICH) if (t.includes(v)) s.vertraulich.push({ name, v, am: s.uhr.toISOString() });
    return wert;
  };
  const weg = postweg === 'imap' ? echterPostweg(s, { laden: LADEN }) : { lib, schreiben };
  /** Warten, bis die Hintergrundarbeit der Ladenpost (Uebersicht, kontakt@) steht. */
  s.ruhe = async () => { await ruhe(); if (s.server) for (let still = 0; still < 10;) { await new Promise(x => { setImmediate(x); }); still = s.server.offen ? 0 : still + 1; } };
  const starte = () => {
    const roh = createLadenpost({ api, dir: () => dir, ...weg, claude: async () => { throw new Error('Claude ist im Test gesperrt'); }, hauptGesendet, now: () => s.uhr });
    // Jede Antwort der Ladenpost wird auf Vertrauliches aus kontakt@ durchsucht.
    return Object.fromEntries(Object.entries(roh).map(([k, f]) => [k, async (...a) => { s.antworten += 1; try { const w = await f.apply(roh, a); if (s.server) await s.ruhe(); return pruefeAntwort(k, w); } catch (e) { pruefeAntwort(k, { fehler: e.message, extra: e.extra }); throw e; } }]));
  };
  s.post = starte();
  /** Der Dienst stirbt und startet neu: Arbeitsspeicher weg, Dateien bleiben. */
  s.neustart = () => { s.post = starte(); };
  s.gespeichert = adresse => leseVorgaenge(vorgaengePfad(dir))[adresse] || null;
  s.tag = () => tagVon(s.uhr);
  s.weiter = ms => { s.uhr = new Date(s.uhr.getTime() + ms); };
  /** Frische Uebersicht: die Ladenpost frischt nach 90 Sekunden im Hintergrund auf. */
  s.uebersicht = async () => {
    s.weiter(95_000);
    await s.post.vorgaenge(); await s.ruhe();
    return s.post.vorgaenge();
  };
  return s;
}

/* ------------------------------------------------------------------ Bausteine */

const VORNAMEN = ['Ilka', 'Bodo', 'Femke', 'Hajo', 'Runa', 'Tilo', 'Wiebke', 'Kasimir', 'Lene', 'Otmar', 'Svea', 'Gernot', 'Mila', 'Ruprecht', 'Ylva', 'Arvid', 'Edda', 'Konstantin', 'Nele', 'Piet'];
const NACHNAMEN = ['Tannreis', 'Kranichfeld', 'Lindwurm', 'Moosbach', 'Fichtelberg', 'Uferweide', 'Sandhaus', 'Birkenkamp', 'Wolkenstein', 'Hagebutt', 'Ostwind', 'Kieselbach', 'Rosentau', 'Haselnuss', 'Grauberg', 'Seidelbast', 'Ackerwinde', 'Lerchenfeld', 'Mohnblume', 'Steinklee'];
const DOMAINS = ['example.com', 'example.org', 'example.net'];
const THEMEN = ['Teppichboden für das Wohnzimmer', 'Angebot Vinyl Küche', 'Muster Sisal', 'Maßteppich rund', 'Treppe belegen', 'Termin Aufmaß', 'Lieferzeit Bestellung', 'Kettelservice', 'Restrolle Velours', 'Läufer Flur'];

/**
 * Bausteine eines Vorgangs mit Gewicht. Jeder liefert Ereignisse { in (ms ab Start des Falls), typ, ... } und
 * Eigenschaften des Kunden (wie oft er antwortet, ob er eine Abwesenheitsnotiz schickt ...).
 */
export const BAUSTEINE = [
  ['einfach', 26, () => ({ runden: 0, mails: [{ in: 0 }] })],
  ['mehrere-anfragen', 8, r => ({ runden: 1, mails: [{ in: 0 }, { in: r.int(2, 30) * STUNDE, thema: true }, ...(r.ja(0.5) ? [{ in: r.int(31, 120) * STUNDE, thema: true }] : [])] })],
  ['familie', 6, () => ({ runden: 1, familie: true, mails: [{ in: 0 }, { in: 3 * STUNDE, wer: 1 }] })],
  ['familie-gleiche-adresse', 3, () => ({ runden: 0, mails: [{ in: 0 }, { in: 20 * MIN, thema: true, vorname: 1 }] })],
  ['zwei-adressen', 5, r => ({ runden: 1, zweiAdressen: true, mails: [{ in: 0 }, { in: r.int(4, 48) * STUNDE, adresse: 1 }] })],
  ['alte-erledigte', 6, r => ({ runden: 1, vorgeschichte: r.int(35, 80), mails: [{ in: 0, aw: true }] })],
  ['angebot-mehrfach', 7, r => ({ runden: r.int(2, 4), mails: [{ in: 0 }] })],
  ['reklamation', 5, r => ({ runden: 1, vorgeschichte: r.int(20, 60), mails: [{ in: 0, betreff: 'Reklamation Bestellung' }] })],
  ['lieferant-und-kunde', 5, r => ({ runden: 1, lieferant: true, mails: [{ in: 0 }], extra: [{ in: r.int(2, 30) * STUNDE, typ: 'lieferant' }] })],
  ['anhang-fehlt', 4, () => ({ runden: 1, anhangFehlt: true, mails: [{ in: 0, betreff: 'Fotos vom Raum' }] })],
  ['weitergeleitet-kunde', 3, () => ({ runden: 1, mails: [{ in: 0, betreff: 'Fwd: Angebot von Bekannten' }] })],
  ['anruf-nach-mail', 6, r => ({ runden: 0, mails: [{ in: 0 }], extra: [{ in: r.int(1, 26) * STUNDE, typ: 'anruf' }] })],
  ['doppelt-zugestellt', 3, () => ({ runden: 0, mails: [{ in: 0, doppelt: true }] })],
  ['abwesenheitsnotiz', 4, () => ({ runden: 1, abwesenheitsnotiz: true, mails: [{ in: 0 }] })],
  ['unzustellbar', 2, () => ({ runden: 0, tippfehler: true, mails: [], extra: [{ in: 0, typ: 'telefonwunsch' }] })],
  ['kontakt-antwortet', 3, r => ({ runden: 0, mails: [{ in: 0 }], extra: [{ in: r.int(1, 20) * STUNDE, typ: 'kontakt' }] })],
  ['inhaber-leitet-weiter', 2, () => ({ runden: 0, fwdInhaber: true, mails: [] })],
  ['portal-anfrage', 1, () => ({ runden: 0, portal: true, mails: [] })],
  ['spam', 8, () => ({ runden: 0, spam: true, mails: [] })],
  ['newsletter', 5, () => ({ runden: 0, newsletter: true, mails: [] })],
];

/**
 * Zusaetzlich mit `parallel`: was im Laden mit Outlook daneben, einem Inhaber-Postfach und schwierigen Mails dazukommt.
 * `kopf` sind Kopfdaten der ersten Mail (An, Kopie, Antwortadresse, Anhang) fuer den echten Postweg.
 */
const BETREFFE = ['🧶 Teppich „Größe“ 2,40 × 3,10 m – geht das?', 'Re: AW: Fwd: Anfrage <b>dringend</b> & "Zitat"', 'Preis: 12,50 €/m² (statt 19,90 €) – 50 % Rabatt?', '[EXTERN] Maß 1/2" \\ Übergangsprofil', `Langer Betreff ${'sehr '.repeat(60)}lang`];
export const BAUSTEINE_PARALLEL = [
  ['outlook-antwortet', 6, r => ({ runden: 1, mails: [{ in: 0 }], extra: [{ in: r.int(1, 20) * STUNDE, typ: 'outlook-antwort' }] })],
  ['outlook-schreibt-zuerst', 3, r => ({ runden: 1, mails: [], extra: [{ in: 0, typ: 'outlook-neu' }, { in: r.int(1, 5) * STUNDE, typ: 'outlook-neu' }] })],
  ['langer-verlauf', 3, r => ({ runden: r.int(12, 22), schnell: true, mails: [{ in: 0 }] })],
  ['adresse-sonderzeichen', 4, () => ({ runden: 1, sonderadresse: true, mails: [{ in: 0 }] })],
  ['betreff-sonderzeichen', 5, r => ({ runden: 1, mails: [{ in: 0, betreff: r.wahl(BETREFFE) }] })],
  ['anhang-gross', 4, r => ({ runden: 1, weiterleiten: r.ja(0.5), mails: [{ in: 0, betreff: 'Fotos und Grundriss', kopf: { anhang: { name: 'Grundriss.pdf', bytes: r.wahl([200_000, 3_000_000, 9_000_000]) } } }] })],
  ['weiterleiten', 4, () => ({ runden: 1, weiterleiten: true, mails: [{ in: 0 }] })],
  ['kopie-dritter', 4, () => ({ runden: 1, dritter: true, mails: [{ in: 0 }] })],
  ['blindkopie', 2, () => ({ runden: 0, mails: [{ in: 0, kopf: { an: 'verteiler@example.org' } }] })],
  ['formular', 4, () => ({ runden: 1, formular: true, mails: [{ in: 0, betreff: 'Neue Kundennachricht' }] })],
  ['kontakt-mittendrin', 5, r => ({ runden: 2, mails: [{ in: 0 }], extra: [{ in: r.int(4, 90) * STUNDE, typ: 'kontakt' }] })],
  ['kontakt-mit-kopie-laden', 2, r => ({ runden: 0, mails: [{ in: 0 }], extra: [{ in: r.int(1, 10) * STUNDE, typ: 'kontakt-kopie' }] })],
];

/** Erfundener Kunde mit Fall-Nummer: Adressen sind eindeutig, Nachnamen wiederholen sich (Familien). */
export function fallBauen(r, nr, baustein) {
  const [art, , bau] = baustein;
  const b = bau(r);
  const nach = r.wahl(NACHNAMEN);
  const vor = r.wahl(VORNAMEN);
  const dom = r.wahl(DOMAINS);
  const a = `${vor}.${nach}.${nr}@${dom}`.toLowerCase();
  const adressen = [a];
  if (b.familie) adressen.push(`${r.wahl(VORNAMEN)}.${nach}.${nr}f@${dom}`.toLowerCase());
  if (b.zweiAdressen) adressen.push(`${nach}.${nr}.mobil@${r.wahl(DOMAINS)}`.toLowerCase());
  if (b.tippfehler) adressen.push(`${vor}.${nach}.${nr}@exmaple.com`.toLowerCase());
  if (b.sonderadresse) adressen[0] = r.wahl([`o'${nach}.${nr}@${dom}`, `${vor}+teppich.${nr}@${dom}`, `${nach}_${nr}.x-y@sub.${dom}`, `${nach}&co.${nr}@${dom}`]).toLowerCase();
  if (b.dritter) adressen.push(`architekt.${nr}@${r.wahl(DOMAINS)}`);
  if (b.spam) adressen[0] = `angebot-${nr}@werbung-${nr % 7}.example.net`;
  if (b.newsletter) adressen[0] = `newsletter@laden-${nr % 5}.example.net`;
  if (b.portal) adressen[0] = `noreply@portal-${nr % 3}.example.net`;
  return { nr, art, ...b, name: `${vor} ${nach}`, nachname: nach, adressen, thema: r.wahl(THEMEN), gesendet: 0 };
}

/* ------------------------------------------------------------------ Pruefer */

/**
 * Wahrheit des Simulators je eingegangener Nachricht: offen, bis jemand sie gesehen und etwas damit getan hat.
 * `zustand`: offen | beantwortet | erledigt | wartet | wiedervorlage | weggeworfen. Was die Ladenpost zeigt, wird
 * gegen diese Wahrheit geprueft, nie gegen ihre eigene Logik.
 */
export function pruefer(s, { anwesend }) {
  const nachrichten = new Map(); // Mail-ID (bei Eingang) -> Wahrheit
  const befunde = [];
  const schwach = new Map();
  const doppelt = [];
  const falscheFragen = [];
  const offenTrotzAntwort = [];
  const gemeldet = new Set();
  const echtArten = new Set(['kunde', 'fwd', 'portal', 'bounce']);
  const p = {
    nachrichten, befunde, schwach, doppelt, falscheFragen, offenTrotzAntwort,
    neu(m) { if (echtArten.has(m.art)) nachrichten.set(m.id, { id: m.id, adresse: m.adresse, am: m.am, art: m.art, fall: m.fall, zustand: 'offen', durch: null }); },
    /** Alles, was `wer` beim Kunden `adresse` bis `bis` sehen konnte, ist bearbeitet. */
    bearbeitet(adresse, { wer, bis, zustand }) {
      for (const n of nachrichten.values()) if (n.adresse === adresse && n.am <= bis && (n.zustand === 'offen' || zustand !== 'wiedervorlage')) Object.assign(n, { zustand, durch: { wer, am: s.uhr.toISOString() } });
    },
    weggeworfen(id, wer) { const n = [...nachrichten.values()].find(x => (x.mailId || x.id) === id); if (n && n.zustand === 'offen') Object.assign(n, { zustand: 'weggeworfen', durch: { wer, am: s.uhr.toISOString() } }); },
    /** Outlook hat eine offene Kundenmail verschoben oder geloescht (Weg 4: die Ladenpost sieht nur, dass sie weg ist). */
    outlook(id, was) { const n = [...nachrichten.values()].find(x => (x.mailId || x.id) === id); if (n?.zustand === 'offen') n.outlook = was; },
    umzug(alt, neu) { for (const n of nachrichten.values()) if ((n.mailId || n.id) === alt) n.mailId = neu; },
    /**
     * Nach jedem Schritt: jede offene Nachricht muss in einer Liste stehen, die morgens jemand sieht, bei einer
     * erreichbaren Person oder ohne Zustaendigen. Was nur als Verweis ("2 ältere Vorgänge") oder nur im Posteingang
     * steht, zaehlt als schwach sichtbar.
     */
    pruefe(zeilen, { schritt, stand, abwesendGemeldet = new Set() }) {
      const je = new Map(zeilen.map(v => [v.adresse, v]));
      const ab = startAbschnitte(zeilen, { jetzt: s.uhr });
      const abschnitt = new Map();
      for (const [name, liste] of Object.entries(ab)) for (const v of name === 'nebenbei' ? Object.values(liste).flat() : liste) abschnitt.set(v, name === 'nebenbei' ? 'nebenbei' : name);
      const da = anwesend(s.tag());
      const fehler = (weg, n, mehr = '') => {
        if (n.outlook) weg = `outlook-${n.outlook}`;
        const k = `${weg}|${n.id}`;
        if (gemeldet.has(k)) return;
        gemeldet.add(k);
        befunde.push({ weg, nachricht: n.id, adresse: n.adresse, art: n.art, fall: n.fall, am: n.am, tag: s.tag(), schritt, mehr });
      };
      let datei = null;
      const gespeichert = a => { datei ??= leseVorgaenge(vorgaengePfad(s.dir)); return Object.hasOwn(datei, a) ? datei[a] : null; };
      for (const n of nachrichten.values()) {
        // Was nach dem Stand der Uebersicht kam, ist noch unterwegs (die Ansicht frischt jede Minute auf).
        if (stand && n.am >= stand) continue;
        const m = s.mails.get(n.mailId || n.id);
        const v = je.get(n.adresse);
        if (n.zustand === 'weggeworfen') {
          // Weggeworfen ist in Ordnung, wenn der Kunde sichtbar offen bleibt oder mit Name und Zeit erledigt ist.
          const e = v && gespeichert(n.adresse)?.eintraege?.filter(x => x.art === 'erledigt').at(-1);
          // Auch in Ordnung: jemand hat bewusst einen Tag gesetzt (Wieder melden, Rueckruf), der Kunde kommt dann zurueck.
          const offenSichtbar = v && (['wartet', 'faellig', 'fuerMich', 'ohneVertretung'].includes(abschnitt.get(v)) || (abschnitt.get(v) === 'warten' && v.stand.wiedermelden));
          // Oder jemand hat danach mit Namen weitergeklickt (stand z. B. wegen einer Abwesenheitsnotiz noch als offen da).
          const spaeterGeklickt = v && gespeichert(n.adresse)?.eintraege?.some(x => x.wer && x.art !== 'notiz' && x.am > n.durch.am);
          if (!offenSichtbar && !spaeterGeklickt && !(v?.stand.art === 'erledigt' && e?.wer)) fehler('papierkorb-ohne-namen', n, 'In den Papierkorb gelegt, kein Name und keine Zeit beim Kunden');
          continue;
        }
        if (n.zustand !== 'offen') {
          if (['wartet', 'wiedervorlage'].includes(n.zustand) && !v) fehler('wiedervorlage-verschwunden', n);
          continue;
        }
        if (!v) {
          if (m?.ordner === 'INBOX' && (n.art !== 'kunde' || m.intern)) { schwach.set(n.id, 'nur-posteingang'); continue; }
          fehler(m && ORDNER_UNSICHTBAR.has(m.ordner) ? `ordner-${m.ordner.toLowerCase()}` : m?.ordner !== 'INBOX' ? 'ausserhalb-posteingang-ohne-vorgang' : 'nirgends', n, m ? `Ordner ${m.ordner}` : 'Mail weg');
          continue;
        }
        const wo = abschnitt.get(v) || 'keiner';
        if (wo === 'nebenbei') { schwach.set(n.id, 'nur-verweis'); continue; }
        if (wo === 'erledigt') { fehler('erledigt-trotz-neuer-mail', n, `erledigt ${v.stand.am}`); continue; }
        if (wo === 'warten') { fehler(v.stand.wiedermelden ? 'wiedervorlage-verdeckt-mail' : 'wartet-obwohl-kunde-schrieb', n, v.stand.art); continue; }
        const zustaendig = v.uebergabe?.an || v.wer || v.stand.wer;
        if (zustaendig && !da.has(zustaendig) && !v.ohneVertretung) fehler(abwesendGemeldet.has(zustaendig) ? 'abwesend-ohne-vertretung' : 'abwesend-nicht-eingetragen', n, `${zustaendig} ist nicht da`);
      }
    },
  };
  return p;
}

/* ------------------------------------------------------------------ Monat */

const wochentag = d => new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 = Sonntag
/** Arbeitsrunden im Laden (Ortszeit) und Feierabend. */
const RUNDEN = ['08:20', '09:40', '11:00', '12:30', '14:00', '15:30', '16:50'];
const STUNDE_BERLIN = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' });
const stundeVon = d => Number(STUNDE_BERLIN.format(d));
/** Ortszeit des Ladens als Zeitpunkt, auch nach der Zeitumstellung (umgestellt wird nachts an einem Sonntag). */
const utc = (tag, hhmm) => { const [h, m] = hhmm.split(':').map(Number); return Date.parse(`${tag}T00:00:00Z`) + ((h - (stundeVon(new Date(`${tag}T12:00:00Z`)) - 12)) * 60 + m) * MIN; };
const betreffAw = b => `AW: ${String(b || '').replace(/^\s*(?:(?:re|aw|wg|fwd?)\s*:\s*)+/i, '')}`;
const tagPlusN = (tag, n) => new Date(Date.parse(`${tag}T12:00:00Z`) + n * TAG).toISOString().slice(0, 10);

/**
 * Ein Monat Ladenbetrieb. `faelle`: Zahl der Vorgaenge (Kunden, Spam, Newsletter, Unzustellbar ...). Mitarbeiter:
 * Person 2 ist drei Tage krank, Person 3 acht Tage im Urlaub, Person 4 arbeitet nur Mo, Mi, Fr (in Woche 3 vergisst
 * der Laden, ihre freien Tage einzutragen). Gibt Befunde, schwach Sichtbares, Doppelantworten und Zahlen zurueck.
 *
 * `parallel` (nur mit `postweg: 'imap'`): Outlook arbeitet am selben Postfach mit (antwortet, verschiebt, loescht, waehrend
 * ein Vorgang offen ist), kontakt@ antwortet zwischendurch, dazu Weiterleitungen, Kopien, grosse Anhaenge, liegen
 * gebliebene Entwuerfe, falscher Name bei "Ich bin", Suche und Neustarts am Tag. `zu`: Tage, an denen der Laden zu ist.
 */
export async function monat({ seed, faelle = 520, personen = ['Anna', 'Ben', 'Cem', 'Dora'], tage = 28, start = '2027-01-04', pruefeJedenSchritt = true, postweg = 'attrappe', parallel = false, zu = [] } = {}) {
  const r = zufall(seed);
  const s = attrappe({ personen, start: `${start}T05:00:00Z`, postweg });
  const tagListe = Array.from({ length: tage }, (_, i) => tagPlusN(start, i));
  const geoeffnet = d => wochentag(d) !== 0 && !zu.includes(d);
  const plan = new Map();
  const krank = { person: personen[1], von: 3, bis: 5 };
  const urlaub = { person: personen[2], von: 10, bis: 17 };
  const teilzeit = personen[3];
  const vergessen = new Set(tagListe.slice(14, 21));
  for (const [i, d] of tagListe.entries()) {
    const da = new Set();
    if (geoeffnet(d)) for (const p of personen) {
      if (p === krank.person && i >= krank.von && i <= krank.bis) continue;
      if (p === urlaub.person && i >= urlaub.von && i <= urlaub.bis) continue;
      if (p === teilzeit && ![1, 3, 5].includes(wochentag(d))) continue;
      da.add(p);
    }
    plan.set(d, da);
  }
  const anwesend = d => plan.get(d) || new Set();
  const P = pruefer(s, { anwesend });
  const mitAbwesenheit = typeof s.post.abwesenheit === 'function';
  /** Was der Laden eingetragen hat (oder ohne Funktion: eingetragen haette). */
  const eingetragen = [];
  const gemeldet = d => new Set(eingetragen.filter(e => e.ab <= s.uhr.getTime() && e.von <= d && e.bis >= d).map(e => e.person));
  const stats = { faelle: 0, arten: {}, kundenmails: 0, klicks: 0, gesendet: 0, rueckfragen: 0, bestaetigt: 0, verworfen: 0, wiederholt: 0, unklar: 0, neustarts: 0, uebernahme409: 0, uebersprungen: 0, papierkorb: 0, rueckgaengig: 0, uebergeben: 0, abgelehnt: [], fehler: [], pruefungen: 0, outlook: {}, weitergeleitet: 0, entwuerfe: 0, suchen: 0, suchFehler: [], falscherName: 0, mailWeg: 0, hinweise: {} };
  const notizen = [];
  const queue = [];
  let seq = 0;
  const plane = (t, name, f) => {
    const e = { t, nr: seq += 1, name, f };
    let lo = 0; let hi = queue.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (queue[mid].t < t || (queue[mid].t === t && queue[mid].nr < e.nr)) lo = mid + 1; else hi = mid; }
    queue.splice(lo, 0, e);
  };
  const fallVon = new Map();
  const fallListe = [];
  s.beiUmzug = (alt, neu) => P.umzug(alt, neu);
  const versuchen = async f => { try { return { ok: true, wert: await f() }; } catch (e) { return { ok: false, status: e.status, text: e.message, konflikt: e.extra?.konflikt }; } };

  // ---- Kundenseite
  const kundenmail = (fall, { adresse = fall.adressen[0], betreff, art = 'kunde', doppelt = false, vorname = 0, kopf = {} } = {}) => {
    const name = vorname ? `${VORNAMEN[(fall.nr + 7) % VORNAMEN.length]} ${fall.nachname}` : fall.name;
    const mehr = { ...(fall.formular ? { von: 'mailer@shopify.com', antwortAn: adresse } : {}), ...(fall.dritter ? { kopie: fall.adressen[1] } : {}), ...(parallel ? { text: `Vorgang ${fall.nr}: Guten Tag` } : {}), ...kopf };
    const m = s.empfange({ adresse, name, betreff: betreff || fall.thema, art, fall: fall.nr, ...mehr });
    P.neu(m);
    stats.kundenmails += 1;
    fall.letzteKunde.set(adresse, m.am);
    if (doppelt) { s.weiter(1000); P.neu(s.empfange({ adresse, name, betreff: m.betreff, art, fall: fall.nr, messageId: m.messageId })); }
    return m;
  };
  const zustellungen = [];
  /** Wer hat wann bei welcher Adresse etwas getan (Wahrheit fuer "war die Rueckfrage berechtigt?"). */
  const taten = [];
  s.beiZustellung = z => {
    zustellungen.push(z);
    const v = z.versuch;
    for (const a of z.an) {
      const fall = fallVon.get(a);
      // Doppelantwort: eine fruehere Mail an dieselbe Adresse seit der letzten Kundenmail, die der Sender nicht kannte,
      // und keine Rueckfrage vor dem Senden.
      const seitKunde = fall?.letzteKunde.get(a) || '';
      const frueher = zustellungen.filter(x => x !== z && x.an.includes(a) && x.am > seitKunde && x.versuch?.sendeId !== v?.sendeId && (!v?.seit || x.am > v.seit) && !(v?.platz && x.versuch?.platz === v.platz));
      if (v && !v.rueckfrage && frueher.length && v.art !== 'weiter' && !['outlook', 'kontakt@'].includes(v.wer)) P.doppelt.push({ adresse: a, fall: fall?.nr, wer: v.wer, am: z.am, seit: v.seit, seitKunde, vorher: frueher.map(x => x.versuch?.wer || '?'), vorherAm: frueher.map(x => x.am), ladenSchriebVorher: Boolean(fall?.vorgeschichte) || zustellungen.some(x => x !== z && x.an.includes(a) && x.versuch?.wer !== 'kontakt@' && x.am < frueher[0].am), autoDazwischen: [...s.mails.values()].some(x => x.art === 'auto' && x.adresse === a && x.am > frueher[0].am), sendeId: v.sendeId,
        // Bekannte Grenzen der Ladenpost, getrennt gezaehlt: Adresse nicht durchsuchbar (Hinweis beim Senden statt
        // Rueckfrage) und Outlook-Mail bis drei Minuten neben einem Ladenpost-Versand an dieselbe Adresse (gilt bewusst als
        // dessen Ablage, `aussen` in scripts/ladenpost-api.mjs). "Nicht pruefbar" nur, wenn alle frueheren Mails aus Outlook oder
        // kontakt@ kamen: die Rueckfrage zu Kollegen haengt nicht an der Suche und muss auch hier kommen (Pruefung PR 3549).
        nichtPruefbar: !echt.durchsuchbar(a) && frueher.every(x => ['outlook', 'kontakt@'].includes(x.versuch?.wer)),
        ablageNah: frueher.every(x => x.versuch?.wer === 'outlook' && zustellungen.some(y => y !== x && y.an.includes(a) && y.versuch && !['outlook', 'kontakt@'].includes(y.versuch.wer) && Math.abs(Date.parse(y.am) - Date.parse(x.am)) <= 180_000)) });
      taten.push({ adresse: a, am: z.am, platz: v?.platz || v?.wer, wer: v?.wer, art: 'mail' });
      if (fall && v?.wer !== 'kontakt@' && a !== (fall.dritter && fall.adressen[1])) reagiere(fall, a, z);
    }
  };
  function reagiere(fall, a, z) {
    if (s.unzustellbar.has(a)) {
      plane(s.uhr.getTime() + 3 * MIN, 'unzustellbar', () => { P.neu(s.empfange({ adresse: BOUNCE, name: 'Mail Delivery System', betreff: `Unzustellbar: ${z.betreff}`, art: 'bounce', fall: fall.nr })); });
      return;
    }
    if (fall.reagiertAuf && fall.reagiertAuf >= (fall.letzteKunde.get(a) || '')) return;
    fall.reagiertAuf = z.am;
    if (fall.abwesenheitsnotiz && !fall.notizDa) {
      fall.notizDa = true;
      plane(s.uhr.getTime() + MIN, 'abwesenheitsnotiz', () => { s.empfange({ adresse: a, name: fall.name, betreff: `Automatische Antwort: ${z.betreff}`, art: 'auto', fall: fall.nr }); });
    }
    if (fall.runden > 0) {
      fall.runden -= 1;
      plane(s.uhr.getTime() + (fall.schnell ? r.int(1, 7) : r.int(2, 50)) * STUNDE, 'kunde-antwortet', () => kundenmail(fall, { adresse: a, betreff: fall.anhangFehlt && !fall.anhangDa ? (fall.anhangDa = true, 'Fotos – jetzt mit Anhang') : betreffAw(z.betreff) }));
    }
  }

  // ---- Neben der Ladenpost: Inhaber (kontakt@) und Outlook am selben Laden-Postfach
  let kontaktNr = 0;
  function kontaktSchreibt(fall) {
    const a = fall.adressen[0];
    const am = s.uhr.toISOString();
    s.kontakt.push({ an: [a, VERTRAULICH[2]], am, betreff: fall.thema });
    s.beiZustellung({ am, an: [a], betreff: 'kontakt', versuch: { wer: 'kontakt@', platz: 'kontakt@', seit: am, sendeId: `kontakt-${(kontaktNr += 1)}` } });
    P.bearbeitet(a, { wer: 'kontakt@', bis: am, zustand: 'beantwortet' });
  }
  const zaehl = was => { stats.outlook[was] = (stats.outlook[was] || 0) + 1; };
  /** In Outlook die neueste Mail dieses Kunden beantworten; danach liegt sie oft in einem Ordner. */
  function outlookAntwortet(adresse, { andere = false } = {}) {
    const mails = [...s.mails.values()].filter(m => m.adresse === adresse && !m.vonUns && m.ordner === 'INBOX').sort((a, b) => a.am.localeCompare(b.am));
    const m = andere && mails.length > 1 ? mails[0] : mails.at(-1);
    if (!m) return;
    zaehl('antwort');
    s.outlook.sende({ an: adresse, betreff: betreffAw(m.betreff), auf: m.id });
    P.bearbeitet(adresse, { wer: 'outlook', bis: s.uhr.toISOString(), zustand: 'beantwortet' });
    if (r.ja(0.4)) { zaehl('abgelegt'); s.outlook.verschiebe(m.id, 'Archiv'); }
  }
  /** Waehrend der Vorgang in der Ladenpost offen ist: Outlook oder kontakt@ kommt dazwischen. */
  function dazwischen(o) {
    const adresse = o.kunde.adresse;
    const fall = fallVon.get(adresse);
    const m = s.mails.get(o.mail.id);
    if (!fall || !m || m.vonUns || !['kunde'].includes(m.art)) return;
    const x = r();
    if (x < 0.05) outlookAntwortet(adresse, { andere: r.ja(0.5) });
    else if (x < 0.07) { zaehl('verschoben-offen'); P.outlook(m.id, 'verschoben'); s.outlook.verschiebe(m.id, 'Archiv'); }
    else if (x < 0.08) { zaehl('geloescht-offen'); P.outlook(m.id, 'geloescht'); s.outlook.verschiebe(m.id, 'Papierkorb'); }
    else if (x < 0.11) kontaktSchreibt(fall);
    else if (x < 0.13) kundenmail(fall, { adresse, betreff: 'Nachtrag' });
  }

  // ---- Faelle anlegen (mit Vorgeschichte vor dem Monat)
  const vorab = {};
  const bausteine = parallel ? [...BAUSTEINE, ...BAUSTEINE_PARALLEL] : BAUSTEINE;
  const summe = bausteine.reduce((n, b) => n + b[1], 0);
  for (let nr = 1; nr <= faelle; nr += 1) {
    let x = r() * summe;
    const b = bausteine.find(z => (x -= z[1]) < 0) || bausteine[0];
    const fall = fallBauen(r, nr, b);
    fall.letzteKunde = new Map();
    fallListe.push(fall);
    stats.faelle += 1;
    stats.arten[fall.art] = (stats.arten[fall.art] || 0) + 1;
    for (const a of fall.adressen) fallVon.set(a, fall);
    if (fall.tippfehler) s.unzustellbar.add(fall.adressen[1]);
    const tagNr = r.int(0, tage - 4);
    const beginn = Date.parse(`${tagListe[tagNr]}T00:00:00Z`) + (r.ja(0.75) ? r.int(7 * 60, 17 * 60) : r.int(0, 23 * 60)) * MIN;
    if (fall.vorgeschichte) {
      const alt = new Date(Date.parse(`${start}T09:00:00Z`) - fall.vorgeschichte * TAG);
      const a = fall.adressen[0];
      s.lege({ adresse: a, name: fall.name, am: alt.toISOString(), betreff: fall.thema, vonUns: false, intern: false, ordner: 'Archiv', beantwortet: true, gelesen: true, art: 'alt', fall: nr, text: 'alt' });
      s.lege({ adresse: a, name: '', am: new Date(alt.getTime() + STUNDE).toISOString(), betreff: betreffAw(fall.thema), vonUns: true, intern: false, ordner: 'Gesendet', beantwortet: false, gelesen: true, art: 'aus', text: 'alt' });
      const am = new Date(alt.getTime() + 2 * STUNDE).toISOString();
      vorab[a] = { wer: null, stand: { art: 'erledigt', am, gesehen: am }, nachfassenAm: null, eintraege: [{ id: `v${nr}`, am, wer: personen[0], art: 'erledigt', text: 'Erledigt' }] };
    }
    for (const m of fall.mails) plane(beginn + m.in, 'kundenmail', () => kundenmail(fall, { adresse: fall.adressen[m.adresse ?? m.wer ?? 0], betreff: m.betreff || (m.aw ? betreffAw(fall.thema) : m.thema ? r.wahl(THEMEN) : undefined), doppelt: m.doppelt, vorname: m.vorname, kopf: m.kopf }));
    if (fall.spam) plane(beginn, 'spam', () => { s.empfange({ adresse: fall.adressen[0], name: 'Werbung', betreff: 'Mehr Kunden mit SEO', art: 'spam', fall: nr }); });
    if (fall.newsletter) plane(beginn, 'newsletter', () => { s.empfange({ adresse: fall.adressen[0], name: 'Newsletter', betreff: 'Angebote der Woche', art: 'newsletter', fall: nr }); });
    if (fall.fwdInhaber) plane(beginn, 'weitergeleitet-vom-inhaber', () => { P.neu(s.empfange({ adresse: HAUPT, name: 'Inhaber', betreff: `WG: Anfrage ${fall.name}`, art: 'fwd', fall: nr })); });
    if (fall.portal) plane(beginn, 'portal', () => { P.neu(s.empfange({ adresse: fall.adressen[0], name: 'Portal', betreff: `Neue Anfrage: ${fall.thema}`, art: 'portal', fall: nr })); });
    for (const e of fall.extra || []) {
      if (e.typ === 'lieferant') plane(beginn + e.in, 'lieferant', () => { s.empfange({ adresse: LIEFERANT, name: 'Lieferant A', betreff: `Liefertermin zu Auftrag ${nr}`, art: 'lieferant', fall: nr }); });
      if (e.typ === 'anruf') plane(beginn + e.in, 'anruf', () => aufgaben.push({ art: 'anruf', fall }));
      if (e.typ === 'telefonwunsch') plane(beginn + e.in, 'telefonwunsch', () => aufgaben.push({ art: 'telefonwunsch', fall }));
      if (e.typ === 'kontakt') plane(beginn + e.in, 'kontakt-antwortet', () => kontaktSchreibt(fall));
      if (e.typ === 'kontakt-kopie') {
        plane(beginn + e.in, 'kontakt-antwortet', () => {
          // Der Inhaber antwortet aus kontakt@ und setzt verkauf@ in Kopie: die Mail liegt im Posteingang des Ladens.
          kontaktSchreibt(fall);
          s.lege({ adresse: fall.adressen[0], name: '', am: s.uhr.toISOString(), betreff: betreffAw(fall.thema), vonUns: true, intern: false, ordner: 'INBOX', gelesen: false, art: 'aus', text: 'Antwort des Inhabers mit Kopie an den Laden', name_: 'Inhaber', von: HAUPT, an: fall.adressen[0], kopie: LADEN });
        });
      }
      if (e.typ === 'outlook-antwort') plane(beginn + e.in, 'outlook', () => outlookAntwortet(fall.adressen[0]));
      if (e.typ === 'outlook-neu') plane(beginn + e.in, 'outlook', () => { zaehl('neu'); s.outlook.sende({ an: fall.adressen[0], betreff: `Ihr Besuch: ${fall.thema}` }); P.bearbeitet(fall.adressen[0], { wer: 'outlook', bis: s.uhr.toISOString(), zustand: 'beantwortet' }); });
    }
  }
  if (Object.keys(vorab).length) fs.writeFileSync(vorgaengePfad(s.dir), JSON.stringify({ version: 1, vorgaenge: vorab }));

  // ---- Mitarbeiter
  const aufgaben = [];
  let sendeNr = 0;
  const kennung = () => `lpmonat-${String(sendeNr += 1).padStart(10, '0')}`;
  const neuesteVon = adresse => [...s.mails.values()].filter(m => m.adresse === adresse && !m.vonUns && !ORDNER_UNSICHTBAR.has(m.ordner)).sort((a, b) => a.am.localeCompare(b.am)).at(-1) || null;
  const platzVon = Object.fromEntries(personen.map(p => [p, `platz-${p.toLowerCase()}-0001`]));
  /** Falscher Name bei "Ich bin": Person -> Name, unter dem sie an diesem Tag arbeitet. */
  const tarnung = new Map();
  const nameVon = wer => tarnung.get(wer) || wer;
  async function oeffne(id) {
    const ladezeit = s.uhr.toISOString();
    const mail = await s.post.mail({ id });
    // Wie post.mjs: eine ungelesene Mail gilt mit dem Oeffnen als gelesen (danach holt die Ansicht die Ordner neu).
    if (parallel && !mail.gelesen) { await s.post.gelesen({ id, gelesen: true }); if (r.ja(0.9)) await s.post.ordner(); }
    const kunde = await s.post.kunde({ id });
    // kontakt@ darf nur bei Kunden erscheinen, an die das Laden-Postfach selbst schon geschrieben hat.
    if (kunde.verlauf.some(v => v.art === 'haupt') && ![...s.mails.values()].some(m => m.vonUns && m.ordner === 'Gesendet' && [m.adresse, ...String(m.kopie || '').split(/,\s*/)].includes(kunde.adresse)) && !zustellungen.some(z => z.versuch?.wer !== 'kontakt@' && z.an.includes(kunde.adresse))) s.vertraulich.push({ name: 'kunde', v: 'Zeitpunkt ohne Beleg', am: s.uhr.toISOString(), adresse: kunde.adresse });
    const o = { mail, kunde, ladezeit, art: s.mails.get(id)?.art };
    // Wie post.mjs: steht eine neuere, ungeoeffnete Mail im Verlauf, kennt der Bildschirm nur die offene Mail.
    o.gesehen = () => {
      const neuer = (o.kunde?.verlauf || []).some(x => x.art === 'ein' && x.id && x.id !== o.mail?.id && o.mail?.am && x.am > o.mail.am);
      return (neuer ? o.mail?.gesehen : o.kunde?.gesehen || o.mail?.gesehen) || null;
    };
    return o;
  }
  const klick = async (wer, o, aktion, mehr = {}) => {
    stats.klicks += 1;
    const e = await versuchen(() => s.post.vorgang({ id: o.mail.id, aktion, wer: nameVon(wer), platz: platzVon[wer], gesehen: o.gesehen(), klick: o.kunde.vorgang?.klick ?? null, ...mehr }));
    if (e.ok) { taten.push({ adresse: o.kunde.adresse, am: s.uhr.toISOString(), platz: platzVon[wer], wer: nameVon(wer), art: aktion }); o.kunde.vorgang = e.wert; if (mehr.text) notizen.push({ adresse: o.kunde.adresse, text: mehr.text, aktion }); }
    return e;
  };
  /** Senden wie post-schreiben.mjs: nach einer Rueckfrage neue Kennung plus Bestaetigung, nach "nicht gesendet" noch einmal. */
  /** War die Rueckfrage berechtigt? Je Schluessel der Rueckfrage der Gegenbeweis aus dem, was wirklich geschah. */
  function pruefeFrage(e, { wer, args, seit }) {
    const mail = args.id ? s.mails.get(args.id) : null;
    for (const k of e.konflikt || []) {
      const m = /^(\w+):(.*?):(\d{4}-.*|[^:]*)$/.exec(k);
      if (k.startsWith('an:')) continue;
      const art = k.split(':')[0]; const a = m?.[2] || ''; const am = m?.[3] || '';
      // Fremd ist, was unter anderem Namen oder an einem anderen Platz geschah: mehr weiss die Ladenpost nicht. Wer bei "Ich bin"
      // einen falschen Namen gewaehlt hat (Tarnung), wird zu Recht nach den eigenen Schritten unter seinem echten Namen gefragt.
      const fremd = taten.filter(x => x.adresse === a && (x.platz !== platzVon[wer] || (x.wer && x.wer !== nameVon(wer))));
      const nah = x => Math.abs(Date.parse(x.am) - Date.parse(am)) <= 180_000;
      // Auch die eigene Mail zaehlt, wenn sie nach dem Beginn eines liegen gebliebenen Entwurfs unter einem anderen Namen
      // rausging: dann waere er doppelt. Unter demselben Namen fragt die Ladenpost dort nicht; eine Rueckfrage waere falsch.
      const eigeneSeither = seit && taten.some(x => x.adresse === a && x.art === 'mail' && x.am > seit && x.wer !== nameVon(wer));
      const echt = art === 'spur' ? eigeneSeither || fremd.some(x => (!seit || x.am >= seit))
        : art === 'aussen' ? fremd.some(x => x.wer === 'outlook' && nah(x))
          : art === 'kontakt' ? fremd.some(x => x.wer === 'kontakt@' && nah(x))
            : ['unklar', 'laeuft'].includes(art) ? zustellungen.some(z => z.unklar && z.an.includes(a))
              : mail ? zustellungen.some(z => z.an.includes(mail.adresse) && z.am >= mail.am) : true;
      const schonGezeigt = art === 'aussen' && seit && am <= seit;
      if (!echt || schonGezeigt) P.falscheFragen.push({ art: schonGezeigt && echt ? 'aussen-schon-gezeigt' : art, adresse: a || mail?.adresse, fall: fallVon.get(a || mail?.adresse)?.nr, wer, am: s.uhr.toISOString(), seit, text: e.text });
    }
  }
  const o_ = args => { const m = s.mails.get(args.id); return m ? `${m.art} ${m.adresse} vonUns=${m.vonUns}` : 'ohne Mail'; };
  async function senden(wer, args, seit) {
    let sendeId = kennung();
    args = { platz: platzVon[wer], ...args };
    const versuch = { wer: nameVon(wer), platz: platzVon[wer], seit, rueckfrage: false, sendeId, art: args.art };
    let bestaetigt = null;
    let stoerung = r.ja(0.012) ? 'vorher' : r.ja(0.006) ? 'unklar' : r.ja(0.004) ? 'absturz' : parallel && r.ja(0.01) ? 'ablage' : null;
    if (parallel) await versuchen(() => s.post.schreibt({ id: args.id, an: args.an, wer: nameVon(wer), platz: platzVon[wer] }));
    for (let i = 0; i < 5; i += 1) {
      versuch.sendeId = sendeId;
      s.versuch = versuch;
      s.stoerung = stoerung; stoerung = null;
      if (s.stoerung === 'absturz') {
        s.post.senden({ ...args, sendeId, wer: nameVon(wer), bestaetigt }).catch(() => {});
        await s.ruhe();
        if (zustellungen.at(-1)?.versuch === versuch) zustellungen.at(-1).unklar = true;
        s.neustart(); stats.neustarts += 1;
        s.weiter(2 * MIN);
        continue; // die Ansicht sieht nur "keine Verbindung" und sendet dieselbe Mail noch einmal
      }
      const e = await versuchen(() => s.post.senden({ ...args, sendeId, wer: nameVon(wer), bestaetigt }));
      if (e.ok) { stats.gesendet += 1; if (e.wert.hinweis) { const h = e.wert.hinweis.replace(/Bei .*? konnte/, 'Bei … konnte'); stats.hinweise[h] = (stats.hinweise[h] || 0) + 1; } return 'gesendet'; }
      if (e.status === 409) {
        versuch.rueckfrage = true; stats.rueckfragen += 1;
        pruefeFrage(e, { wer, args, seit });
        if (!e.konflikt || r.ja(0.85)) { stats.verworfen += 1; return 'verworfen'; }
        stats.bestaetigt += 1; bestaetigt = e.konflikt; sendeId = kennung();
        continue;
      }
      if (/nicht gesendet/.test(e.text || '') && !/Versandvermerk/.test(e.text)) { stats.wiederholt += 1; s.weiter(MIN); continue; }
      if (/nicht sicher/.test(e.text || '')) { stats.unklar += 1; for (const z of zustellungen) if (z.versuch === versuch) z.unklar = true; return 'unklar'; }
      if (/liegt nicht mehr hier/.test(e.text || '')) return 'mail-weg';
      stats.abgelehnt.push(`${e.text} [${args.art} an "${args.an}", ${o_(args)}]`);
      return 'abgelehnt';
    }
    return 'aufgegeben';
  }
  const kopieAn = o => (o.mail.kopie || '').split(',').map(x => x.trim()).filter(x => x && !x.endsWith('@example.invalid')).join(', ');
  const antworte = (wer, o, betreff) => senden(wer, { art: parallel && kopieAn(o) ? 'allen' : 'antwort', id: o.mail.id, an: o.mail.antwortAn.join(', '), kopie: parallel ? kopieAn(o) : '', betreff: (betreff || betreffAw(o.mail.betreff)).slice(0, 250), text: 'Guten Tag, vielen Dank für Ihre Nachricht.', ...(parallel && r.ja(0.05) ? { dateien: [{ name: 'Angebot für Büro (1).pdf', typ: 'application/pdf', inhalt: Buffer.alloc(r.wahl([50_000, 2_000_000, 9_000_000]), 66).toString('base64') }] } : {}), gesehen: o.gesehen(), beantwortet: Boolean(o.mail.beantwortet), klick: o.kunde.vorgang?.klick ?? null, seit: o.kunde.stand }, o.kunde.stand);
  const neueMail = (wer, an, betreff, seit) => senden(wer, { art: 'neu', an, kopie: '', betreff, text: 'Guten Tag, wie besprochen.', seit }, seit);
  /** Nach dem Senden: unklar heisst anrufen und eintragen; die Mail ist laut Attrappe angekommen. */
  async function nachSenden(wer, o, ergebnis, adresse) {
    if (ergebnis === 'gesendet') { P.bearbeitet(adresse, { wer, bis: o.ladezeit, zustand: 'beantwortet' }); return true; }
    if (ergebnis === 'unklar') {
      try { o.kunde = await s.post.kunde({ id: o.mail.id }); } catch { return false; }
      await klick(wer, o, 'angerufen', { text: 'Gefragt, ob die Mail ankam: ja' });
      const w = await klick(wer, o, 'warten-kunde');
      if (w.ok) P.bearbeitet(adresse, { wer, bis: o.ladezeit, zustand: 'beantwortet' });
      return w.ok;
    }
    if (ergebnis === 'mail-weg') {
      // Outlook hat die Mail inzwischen verschoben: "Als neue Mail weiterschreiben" (post-schreiben.mjs), Stand des Bildschirms bleibt.
      stats.mailWeg += 1;
      const e = await senden(wer, { art: 'neu', an: o.mail.antwortAn.join(', '), kopie: '', betreff: betreffAw(o.mail.betreff).slice(0, 250), text: 'Guten Tag, vielen Dank für Ihre Nachricht.', gesehen: o.gesehen(), klick: o.kunde.vorgang?.klick ?? null, seit: o.kunde.stand }, o.kunde.stand);
      if (e === 'gesendet') { P.bearbeitet(adresse, { wer, bis: o.ladezeit, zustand: 'beantwortet' }); const v = (await s.uebersicht()).vorgaenge.find(x => x.adresse === adresse); if (v && ['neu', 'wir'].includes(v.stand.art) && neuesteVon(adresse)?.am <= o.ladezeit) P.offenTrotzAntwort.push({ adresse, fall: fallVon.get(adresse)?.nr, wer, am: s.uhr.toISOString(), stand: v.stand }); }
      return e === 'gesendet';
    }
    return false;
  }

  /** Manchmal steht bei "Ich bin" noch niemand (morgens, nach dem Abmelden). */
  const ohneNamen = () => parallel && r.ja(0.15);
  /** Ein Vorgang aus der Liste: oeffnen ist schon geschehen (`o`), hier wird gehandelt wie im Laden. */
  async function bearbeite(wer, v, o) {
    const da = anwesend(s.tag());
    const adresse = o.kunde.adresse || v.adresse;
    const m = s.mails.get(o.mail.id);
    const zust = o.kunde.vorgang?.wer;
    if (zust && zust !== nameVon(wer)) {
      if (da.has(zust) || !v.ohneVertretung) { stats.uebersprungen += 1; return; }
      const e = await klick(wer, o, 'abloesen');
      if (!e.ok) { stats.uebernahme409 += 1; return; }
    }
    // Papierkorb wie die Ansicht: mit Platz und gezeigtem Klick-Stand (LP-LUECKEN-6, dieselbe Pruefung wie "Erledigt").
    const art = m?.art || (parallel && o.art) || 'kunde';
    if (art === 'spam') {
      if (r.ja(0.6)) {
        const e = await versuchen(() => s.post.verschieben({ id: o.mail.id, ziel: s.ziel('Papierkorb'), wer: ohneNamen() ? null : nameVon(wer), platz: platzVon[wer], klick: o.kunde.vorgang?.klick ?? null }));
        if (e.ok) { stats.papierkorb += 1; taten.push({ adresse, am: s.uhr.toISOString(), platz: platzVon[wer], wer: nameVon(wer), art: 'papierkorb' }); }
      } else await klick(wer, o, 'erledigt');
      return;
    }
    if (art === 'auto') { await klick(wer, o, 'warten-kunde'); return; }
    if (art === 'bounce') {
      // Jede Meldung im Verlauf gehoert zu einem anderen Kunden: richtige Adresse heraussuchen, neu schreiben.
      const offene = [...P.nachrichten.values()].filter(n => n.adresse === BOUNCE && n.zustand === 'offen' && n.am <= o.ladezeit);
      for (const n of offene) {
        const fall = fallListe[n.fall - 1];
        const erg = await neueMail(wer, fall.adressen[0], `Ihre Anfrage: ${fall.thema}`, o.kunde.stand);
        if (erg === 'gesendet') Object.assign(n, { zustand: 'beantwortet', durch: { wer, am: s.uhr.toISOString() } });
      }
      const e = await klick(wer, o, 'erledigt');
      if (e.ok) P.bearbeitet(BOUNCE, { wer, bis: o.ladezeit, zustand: 'erledigt' });
      return;
    }
    if (parallel && !o.mail.antwortAn?.length) {
      // Portal ohne Antwortadresse: der Laden antwortet im Portal und hakt hier ab.
      const e = await klick(wer, o, 'erledigt');
      if (e.ok) P.bearbeitet(adresse, { wer, bis: o.ladezeit, zustand: 'erledigt' });
      return;
    }
    const fall = fallVon.get(adresse);
    if (parallel && fall?.weiterleiten && !fall.weiterDa && r.ja(0.7)) {
      // An einen Handwerker weiterleiten; der Kunde bleibt offen, bis er selbst Antwort hat.
      fall.weiterDa = true;
      const e = await senden(wer, { art: 'weiter', id: o.mail.id, an: `Handwerker <handwerker.${fall.nr % 9}@example.org>`, kopie: '', betreff: `WG: ${o.mail.betreff}`.slice(0, 250), text: 'Bitte ansehen.', original: o.mail.dateien.map(d => d.teil), gesehen: o.gesehen() }, o.kunde.stand);
      if (e === 'gesendet') stats.weitergeleitet += 1;
      return;
    }
    if (parallel && m && !m.vonUns && r.ja(0.04)) {
      // Angefangene Mail bleibt liegen und geht Stunden oder einen Tag spaeter raus, mit dem Bildschirmstand von jetzt.
      stats.entwuerfe += 1;
      const [spaeter] = [s.uhr.getTime() + r.wahl([1, 2, 3, 20, 26]) * STUNDE];
      plane(spaeter, 'entwurf', async () => { if (stundeVon(s.uhr) >= 8 && stundeVon(s.uhr) < 18 && geoeffnet(s.tag())) await nachSenden(wer, o, await antworte(wer, o), adresse); });
      return;
    }
    if (r.ja(0.006 + (parallel ? 0.01 : 0))) {
      // Aus Versehen in den Papierkorb (falscher Knopf).
      const e = await versuchen(() => s.post.verschieben({ id: o.mail.id, ziel: s.ziel('Papierkorb'), wer: ohneNamen() ? null : nameVon(wer), platz: platzVon[wer], klick: o.kunde.vorgang?.klick ?? null }));
      if (e.ok) { stats.papierkorbKunde = (stats.papierkorbKunde || 0) + 1; P.weggeworfen(s.umgezogen, wer); taten.push({ adresse, am: s.uhr.toISOString(), platz: platzVon[wer], wer: nameVon(wer), art: 'papierkorb' }); }
      return;
    }
    const x = r();
    const andere = [...da].filter(p => p !== wer);
    if (x < 0.07 && andere.length) {
      const an = r.wahl(andere);
      const e = await klick(wer, o, 'uebergeben', { an, text: 'Bitte du, Kunde kennt dich' });
      if (e.ok) stats.uebergeben += 1;
      return;
    }
    if (x < 0.15) {
      const e = await klick(wer, o, 'angerufen', { text: 'Telefonisch besprochen, Muster kommt' });
      if (!e.ok) return;
      if (r.ja(0.6)) { const f = await klick(wer, o, 'erledigt'); if (f.ok) P.bearbeitet(adresse, { wer, bis: o.ladezeit, zustand: 'erledigt' }); }
      return;
    }
    if (x < 0.2) {
      const tag = tagPlusN(s.tag(), r.int(1, 3));
      const e = await klick(wer, o, r.ja(0.5) ? 'rueckruf' : 'nachfassen', { nachfassenAm: tag });
      if (e.ok) P.bearbeitet(adresse, { wer, bis: o.ladezeit, zustand: 'wiedervorlage' });
      return;
    }
    if (x < 0.23) {
      const e = await klick(wer, o, 'erledigt');
      if (!e.ok) return;
      if (r.ja(0.7)) {
        const z = await versuchen(() => s.post.vorgang({ aktion: 'rueckgaengig', wer: nameVon(wer), platz: platzVon[wer], liste: [{ adresse, eintrag: e.wert.eintraege.at(-1).id }] }));
        if (z.ok) { stats.rueckgaengig += 1; return; }
      }
      P.bearbeitet(adresse, { wer, bis: o.ladezeit, zustand: 'erledigt' });
      return;
    }
    if (x < 0.29) { const e = await klick(wer, o, 'erledigt'); if (e.ok) P.bearbeitet(adresse, { wer, bis: o.ladezeit, zustand: 'erledigt' }); return; }
    if (r.ja(0.6)) {
      const e = await klick(wer, o, 'uebernehmen');
      if (!e.ok) { stats.uebernahme409 += 1; return; }
    }
    // Absturz beim Schreiben: der Dienst startet neu, der Text steht noch im Browser.
    if (r.ja(0.004)) { s.neustart(); stats.neustarts += 1; s.weiter(2 * MIN); }
    s.weiter(r.int(2, 6) * MIN);
    const betreff = fall?.anhangFehlt && !fall.anhangDa ? 'AW: Fotos – der Anhang fehlt' : undefined;
    await nachSenden(wer, o, await antworte(wer, o, betreff), adresse);
  }

  async function runde(tag, uhrzeit) {
    const da = [...anwesend(tag)];
    if (!da.length) return;
    const d = await s.uebersicht();
    // Jeder sieht dieselbe Liste und nimmt meist den aeltesten Vorgang: so greifen zwei auch mal zum selben.
    const picks = da.map(wer => {
      const ab = startAbschnitte(d.vorgaenge, { ich: nameVon(wer), jetzt: s.uhr });
      const frei = v => !(v.uebergabe?.an || v.wer || v.stand.wer) || (v.uebergabe?.an || v.wer || v.stand.wer) === nameVon(wer);
      const liste = [...ab.fuerMich, ...ab.ohneVertretung, ...ab.wartet.filter(frei), ...ab.faellig.filter(frei), ...(r.ja(0.25) ? ab.nebenbei.aelter.slice(0, 2) : [])];
      const wahl = [];
      const rest = [...liste];
      while (wahl.length < 7 && rest.length) wahl.push(rest.splice(r.ja(0.6) ? 0 : r.int(0, Math.min(4, rest.length - 1)), 1)[0]);
      return { wer, wahl };
    });
    for (let i = 0; i < 7; i += 1) {
      const offen = [];
      for (const { wer, wahl } of picks) {
        const v = wahl[i];
        if (!v) continue;
        if (!v.id) {
          const e = await versuchen(() => s.post.vorgang({ adresse: v.adresse, aktion: 'erledigt', wer: nameVon(wer), platz: platzVon[wer], gesehen: v.stand.am, klick: v.klick }));
          if (e.ok) P.bearbeitet(v.adresse, { wer, bis: v.stand.am, zustand: 'erledigt' });
          continue;
        }
        const neueste = neuesteVon(v.adresse);
        const e = await versuchen(() => oeffne(neueste?.id || v.id));
        if (e.ok) offen.push({ wer, v, o: e.wert });
      }
      s.weiter(MIN);
      if (parallel) { for (const { o } of offen) dazwischen(o); s.weiter(20_000); }
      for (const { wer, v, o } of offen) { await bearbeite(wer, v, o); await pruefen(`${tag} ${uhrzeit} ${wer}`); }
    }
  }

  async function aufgabenErledigen(tag) {
    const da = [...anwesend(tag)];
    if (!da.length) return;
    while (aufgaben.length) {
      const a = aufgaben.shift();
      const wer = r.wahl(da);
      if (a.art === 'anruf') {
        const m = neuesteVon(a.fall.adressen[0]);
        if (!m) continue;
        const e = await versuchen(() => oeffne(m.id));
        if (!e.ok) continue;
        const o = e.wert;
        const k = await klick(wer, o, r.ja(0.5) ? 'angerufen' : 'im-laden', { text: 'Kunde hat angerufen, alles geklärt' });
        if (k.ok && r.ja(0.6)) { const f = await klick(wer, o, 'erledigt'); if (f.ok) P.bearbeitet(o.kunde.adresse, { wer, bis: o.ladezeit, zustand: 'erledigt' }); }
      }
      if (a.art === 'telefonwunsch') {
        const d = await s.post.vorgaenge();
        await neueMail(wer, a.fall.adressen[1], `Ihr Anruf: ${a.fall.thema}`, d.stand);
      }
      await pruefen(`${tag} Aufgabe ${a.art}`);
    }
  }

  /** Einmal am Tag: Posteingang durchsehen (Weitergeleitetes, Portale, Lieferanten, Newsletter). Nicht jeden Tag. */
  async function posteingang(tag) {
    const da = [...anwesend(tag)];
    if (!da.length || r.ja(0.15)) return;
    const wer = r.wahl(da);
    const d = await s.post.vorgaenge();
    for (const m of [...s.mails.values()].filter(x => x.ordner === 'INBOX' && ['fwd', 'portal', 'lieferant', 'newsletter'].includes(x.art))) {
      const fall = fallListe[m.fall - 1];
      if (m.art === 'newsletter') { await versuchen(() => s.post.verschieben({ id: m.id, ziel: s.ziel('Papierkorb'), wer })); continue; }
      if (m.art === 'lieferant') {
        const k = neuesteVon(fall.adressen[0]);
        if (k) { const e = await versuchen(() => oeffne(k.id)); if (e.ok) await nachSenden(wer, e.wert, await antworte(wer, e.wert, 'AW: Neuer Liefertermin'), fall.adressen[0]); }
      } else {
        const erg = await neueMail(wer, fall.adressen[0], `Ihre Anfrage: ${fall.thema}`, d.stand);
        const n = P.nachrichten.get(m.id) || [...P.nachrichten.values()].find(x => x.mailId === m.id);
        if (erg === 'gesendet' && n) Object.assign(n, { zustand: 'beantwortet', durch: { wer, am: s.uhr.toISOString() } });
        // Ging die Mail an den Kunden nicht raus (Rueckfrage, verworfen), bleibt die Weiterleitung im Posteingang liegen.
        if (erg !== 'gesendet') continue;
      }
      await versuchen(() => s.post.verschieben({ id: m.id, ziel: s.ziel('Archiv'), wer }));
      await pruefen(`${tag} Posteingang`);
    }
  }

  /** Feierabend: eigene offene Vorgaenge meist zurueckgeben, manchmal uebergeben, manchmal liegen lassen. */
  async function feierabend(tag, morgenDa) {
    const d = await s.uebersicht();
    for (const wer of anwesend(tag)) {
      for (const v of d.vorgaenge.filter(x => x.wer === wer && x.stand.art !== 'erledigt' && x.id)) {
        const x = r();
        if (x > 0.85) continue;
        const e = await versuchen(() => oeffne(v.id));
        if (!e.ok) continue;
        const andere = [...morgenDa].filter(p => p !== wer);
        if (x < 0.1 && andere.length) await klick(wer, e.wert, 'uebergeben', { an: r.wahl(andere), text: 'Bitte morgen übernehmen' });
        else await klick(wer, e.wert, 'zurueckgeben');
      }
    }
  }

  /** Suche wie im Laden: nach der Adresse oder einem Wort aus dem Text; Papierkorb und Spam sind nie dabei. */
  async function suchen(tag) {
    if (![...anwesend(tag)].length) return;
    const da = [...s.mails.values()].filter(m => m.fall && !m.vonUns && ['INBOX', 'Archiv'].includes(m.ordner) && m.text.startsWith('Vorgang'));
    for (let i = 0; i < 3 && da.length; i += 1) {
      const m = r.wahl(da);
      const q = r.ja(0.5) ? m.adresse : `"Vorgang ${m.fall}:"`;
      stats.suchen += 1;
      const treffer = [];
      let nach = '';
      do { const l = await s.post.liste({ q, nach }); treffer.push(...l.mails); nach = l.weiter; } while (nach);
      if (!treffer.some(x => x.id === m.id)) stats.suchFehler.push({ q, fehlt: m.betreff });
      if (treffer.some(x => ORDNER_UNSICHTBAR.has(s.mails.get(x.id)?.ordner))) stats.suchFehler.push({ q, zuviel: true });
    }
  }

  async function abwesenheitEintragen(e) {
    eingetragen.push(e);
    if (!mitAbwesenheit) return;
    const r2 = await versuchen(() => s.post.abwesenheit({ aktion: 'setzen', person: e.person, von: e.von, bis: e.bis, wer: e.eintraeger }));
    if (!r2.ok) stats.fehler.push(`Abwesenheit: ${r2.text}`);
  }

  async function pruefen(schritt) {
    if (!pruefeJedenSchritt && !schritt.startsWith('!')) return;
    const tag = s.tag();
    if (!geoeffnet(tag)) return;
    const h = stundeVon(s.uhr);
    if (h < 8 || h >= 18) return;
    stats.pruefungen += 1;
    const d = await s.post.vorgaenge();
    P.pruefe(d.vorgaenge, { schritt, stand: d.stand, abwesendGemeldet: gemeldet(tag) });
  }

  // ---- Tagesplan
  for (const [i, tag] of tagListe.entries()) {
    if (!geoeffnet(tag)) continue;
    const da = [...anwesend(tag)];
    const morgen = tagListe.slice(i + 1).find(geoeffnet);
    plane(utc(tag, '08:00'), 'morgens', async () => {
      const wer = da[0];
      if (i === krank.von && krank.person) await abwesenheitEintragen({ ab: s.uhr.getTime(), person: krank.person, von: tag, bis: tagListe[krank.bis], eintraeger: wer });
      if (i === urlaub.von - 5 && urlaub.person) await abwesenheitEintragen({ ab: s.uhr.getTime(), person: urlaub.person, von: tagListe[urlaub.von], bis: tagListe[urlaub.bis], eintraeger: wer });
      if (teilzeit && wochentag(tag) === 1) for (const n of [1, 3, 5]) { const t = tagPlusN(tag, n); if (!vergessen.has(t)) await abwesenheitEintragen({ ab: s.uhr.getTime(), person: teilzeit, von: t, bis: t, eintraeger: wer }); }
      if (parallel) { tarnung.clear(); for (const p of da) { const andere = da.filter(x => x !== p); if (andere.length && r.ja(0.06)) { tarnung.set(p, r.wahl(andere)); stats.falscherName += 1; } } }
      await pruefen(`!${tag} morgens`);
    });
    if (parallel) {
      plane(utc(tag, '10:20'), 'suche', () => suchen(tag));
      if (r.ja(0.3)) plane(utc(tag, '13:10'), 'neustart', () => { s.neustart(); stats.neustarts += 1; });
    }
    for (const u of RUNDEN) plane(utc(tag, u), 'runde', async () => { await aufgabenErledigen(tag); await runde(tag, u); });
    plane(utc(tag, '16:00'), 'posteingang', () => posteingang(tag));
    plane(utc(tag, '17:40'), 'feierabend', () => feierabend(tag, morgen ? anwesend(morgen) : new Set()));
  }
  const ende = utc(tagListe.at(-1), '17:30');
  while (queue.length && queue[0].t <= ende) {
    const e = queue.shift();
    if (e.t > s.uhr.getTime()) s.uhr = new Date(e.t); else if (parallel) s.weiter(1000); // Mailserver kennen nur Sekunden
    await e.f();
    if (!['runde', 'feierabend', 'morgens', 'posteingang'].includes(e.name)) await pruefen(`${s.tag()} ${e.name}`);
  }
  await pruefen('!Monatsende');
  // ---- Bleibt etwas haengen? Alles beim Kunden ist bearbeitet, die Ladenpost zeigt ihn trotzdem als wartend.
  const haengt = [];
  const schluss = (await s.uebersicht()).vorgaenge;
  for (const v of schluss) {
    const meine = [...P.nachrichten.values()].filter(n => n.adresse === v.adresse);
    const letzte = neuesteVon(v.adresse);
    if (!meine.length || meine.some(n => ['offen', 'weggeworfen'].includes(n.zustand)) || letzte?.art === 'auto') continue;
    const bearbeitet = Object.fromEntries(meine.map(n => [n.durch?.wer, n.durch?.am]));
    // Hat danach jemand uebernommen oder uebergeben, steht er mit Absicht wieder da (grund fehlt).
    if (v.stand.art === 'neu' || v.stand.grund) haengt.push({ adresse: v.adresse, fall: fallVon.get(v.adresse)?.nr, stand: v.stand, bearbeitet, zustand: meine.at(-1).zustand, letzteEintraege: (s.gespeichert(v.adresse)?.eintraege || []).slice(-3).map(e => `${e.am} ${e.wer} ${e.art}`) });
  }

  // ---- Nichts Getipptes geht verloren: jede gespeicherte Notiz steht beim Kunden.
  const verloren = notizen.filter(n => !(s.gespeichert(n.adresse)?.eintraege || []).some(e => e.text.includes(n.text)));
  // Keine Mail ging mit derselben Sendekennung zweimal raus.
  const jeKennung = new Map();
  for (const z of zustellungen) if (z.versuch?.sendeId) jeKennung.set(z.versuch.sendeId, (jeKennung.get(z.versuch.sendeId) || 0) + 1);
  const zweimal = [...jeKennung].filter(([, n]) => n > 1);
  // ---- Urteil je Vorgang: jeder Vorgang ohne Eintrag lief von Anfang bis Ende richtig.
  const urteil = new Map();
  const falsch = (nr, was) => { if (nr) urteil.set(nr, (urteil.get(nr) || new Set()).add(was)); };
  for (const b of P.befunde) falsch(b.fall, `verloren:${b.weg}`);
  // Nur kontakt@ schrieb dazwischen: beim ersten Kontakt mit Absicht nicht gezeigt (Vertraulichkeit), getrennt zaehlen.
  for (const d of P.doppelt) falsch(d.fall, d.vorher.every(w => w === 'kontakt@') ? 'ohne-rueckfrage:kontakt' : d.nichtPruefbar ? 'ohne-rueckfrage:nicht-pruefbar' : d.ablageNah ? 'ohne-rueckfrage:ablage-nah' : 'ohne-rueckfrage:laden');
  for (const f of P.falscheFragen) falsch(f.fall, `falsche-rueckfrage:${f.art}`);
  for (const o of P.offenTrotzAntwort) falsch(o.fall, 'offen-trotz-antwort');
  for (const h of haengt) falsch(h.fall, 'haengt');
  for (const n of verloren) falsch(fallVon.get(n.adresse)?.nr, 'notiz-verloren');
  return { urteil, s, P, stats, haengt, notizen, verloren, zweimal, zustellungen, faelle: fallListe, offenAmEnde: [...P.nachrichten.values()].filter(n => n.zustand === 'offen').length, mitAbwesenheit };
}
