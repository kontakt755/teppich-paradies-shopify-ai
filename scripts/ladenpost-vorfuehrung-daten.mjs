/**
 * Vorfuehrsystem der Ladenpost: Laden-Postfach als Attrappe im Arbeitsspeicher und rund 30 erfundene Vorgaenge, die
 * jede Lage zeigen (neu, ich uebernehme, uebergeben, Vertretung, Telefon, Rueckruf, Wiedervorlage, Kunde wartet,
 * wir warten, erledigt und wieder geoeffnet, PDF, Rueckfrage vor Doppelantwort, unklarer Versand, kontakt@).
 *
 * Die Ladenpost selbst (scripts/ladenpost-api.mjs mit Vorgaengen, Rueckfragen, Sendekennungen) laeuft echt, nur
 * Postfach, Versand, kontakt@, Kundenakte und Claude sind ersetzt. Die Vorgaenge entstehen ueber dieselben Aufrufe
 * wie die Klicks im Laden, mit einer Uhr, die die letzten neun Tage nachspielt.
 *
 * Alles erfunden: Namen wie "Frieda Fusselfrei", Adressen unter example.com/.net (reservierte Domains, RFC 2606),
 * eigene Adressen unter vorfuehrung.invalid, Bestellnummern #99xx, Lieferant nur als "Lieferant A".
 * Nichts davon darf in den echten privaten Ordner: der Aufrufer gibt einen eigenen Wegwerfordner.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { createLadenpost } from './ladenpost-api.mjs';
import * as echt from '../operations/lib/ladenpost.mjs';
import * as schreib from '../operations/lib/ladenpost-schreiben.mjs';
import { ladenPostfachPfad } from '../operations/lib/laden-mails.mjs';
import { postfachPfad } from '../operations/lib/nachfass-versand.mjs';
import { stammdatenPfad } from '../operations/lib/lieferanten.mjs';
import { tagPlus, tagVon } from '../docs/ai-dashboard/lib/ladenpost.mjs';

export const LADEN = 'laden@vorfuehrung.invalid';
export const HAUPT = 'kontakt@vorfuehrung.invalid';
export const PERSONEN = Object.freeze(['Anna', 'Ben', 'Clara', 'Dora']);
const M = 60_000;
const H = 60 * M;
const D = 24 * H;
const ORDNER = ['INBOX', 'Gesendet', 'Archiv', 'Papierkorb', 'Spam'];
const UNSICHTBAR = new Set(['Papierkorb', 'Spam']);
const schluesselVon = name => Buffer.from(name).toString('base64url');
const ruhe = async () => { for (let i = 0; i < 30; i += 1) await new Promise(r => { setImmediate(r); }); };

/**
 * Reine Hilfen der echten Bibliotheken, die die Attrappe mitbenutzt. Alles andere (jede Funktion, die ein Postfach oder
 * einen Mailserver anspricht) ist in der Attrappe neu geschrieben; der Test prueft das gegen die Aufrufe in
 * ladenpost-api.mjs.
 */
export const REIN_LIB = Object.freeze(['ImapFehler', 'ladenpostFehlerText', 'kundenVerlauf', 'KEINE_ANTWORT', 'SHOP_ABSENDER', 'durchsuchbar']);
export const REIN_SCHREIBEN = Object.freeze(['adressListe', 'sendeEinmal', 'dateiName']);

/* ------------------------------------------------------------------ Dateien (erfunden, im Code erzeugt) */

/** Einseitiges PDF mit Text und einem gezeichneten Raum: genug, um die Vorschau im Browser zu zeigen. */
export function beispielPdf(titel, zeilen) {
  const latin = t => Buffer.from(String(t).replace(/[()\\]/g, m => `\\${m}`), 'latin1').toString('latin1');
  const text = [`BT /F1 18 Tf 60 770 Td (${latin(titel)}) Tj ET`, ...zeilen.map((z, i) => `BT /F1 11 Tf 60 ${740 - i * 16} Td (${latin(z)}) Tj ET`)].join('\n');
  const raum = '1.2 w 80 250 m 520 250 l 520 600 l 300 600 l 300 470 l 80 470 h S\n0.6 w 300 470 m 300 250 l S\nBT /F1 10 Tf 150 360 Td (Wohnzimmer 4,20 x 5,10 m) Tj ET\nBT /F1 10 Tf 360 420 Td (Flur 2,10 x 3,50 m) Tj ET';
  const strom = `${text}\n${raum}`;
  const obj = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(strom, 'latin1')} >>\nstream\n${strom}\nendstream`,
  ];
  let aus = '%PDF-1.4\n';
  const stellen = [];
  obj.forEach((o, i) => { stellen.push(Buffer.byteLength(aus, 'latin1')); aus += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(aus, 'latin1');
  aus += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${stellen.map(s => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}`;
  aus += `trailer\n<< /Size ${obj.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(aus, 'latin1');
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
/** Kleines PNG (Streifen wie ein Teppich): zeigt, dass Fotos in der Mail als Bild erscheinen. */
export function beispielPng(breite = 360, hoehe = 220) {
  const roh = Buffer.alloc((breite * 3 + 1) * hoehe);
  for (let y = 0; y < hoehe; y += 1) {
    const zeile = y * (breite * 3 + 1);
    for (let x = 0; x < breite; x += 1) {
      const streifen = Math.floor((x + y / 3) / 18) % 3;
      const [r, g, b] = [[176, 132, 96], [150, 110, 80], [205, 180, 150]][streifen];
      const p = zeile + 1 + x * 3;
      roh[p] = r; roh[p + 1] = g; roh[p + 2] = b;
    }
  }
  const stueck = (typ, daten) => { const l = Buffer.alloc(4); l.writeUInt32BE(daten.length); const td = Buffer.concat([Buffer.from(typ), daten]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); };
  const kopf = Buffer.alloc(13); kopf.writeUInt32BE(breite, 0); kopf.writeUInt32BE(hoehe, 4); kopf[8] = 8; kopf[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), stueck('IHDR', kopf), stueck('IDAT', zlib.deflateSync(roh)), stueck('IEND', Buffer.alloc(0))]);
}

/* ------------------------------------------------------------------ Postfach-Attrappe */

/**
 * Laden-Postfach im Arbeitsspeicher. `uhr()` ist die Zeit der Vorfuehrung: beim Aufbau eine nachgespielte, danach die
 * echte. Versand legt die Mail in "Gesendet" ab; `s.stoerung = 'unklar'` laesst den naechsten Versand unklar enden.
 */
export function attrappe({ dir, uhr }) {
  fs.writeFileSync(ladenPostfachPfad(dir), JSON.stringify({ host: 'imap.vorfuehrung.invalid', benutzer: LADEN, passwort: 'vorfuehrung-ohne-passwort' }), { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), JSON.stringify(PERSONEN));
  fs.writeFileSync(path.join(dir, 'ladenpost-signatur.txt'), 'Freundliche Grüße\nIhr Laden-Team\n\nVorführung – erfundene Adresse: Musterweg 1, 12345 Beispielstadt');
  fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
  fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: 'smtp.vorfuehrung.invalid', port: 465, benutzer: HAUPT, passwort: 'vorfuehrung-ohne-passwort' }), { mode: 0o600 });
  fs.mkdirSync(path.dirname(stammdatenPfad(dir)), { recursive: true });
  fs.writeFileSync(stammdatenPfad(dir), JSON.stringify({ lieferanten: { A: { name: 'Lieferant A', postfachDomains: ['lieferant-a.example'] } } }));
  fs.writeFileSync(path.join(dir, 'ladenpost-bausteine.json'), JSON.stringify({ version: 1, bausteine: [
    { titel: 'Danke für die Anfrage', text: 'vielen Dank für Ihre Anfrage. Wir melden uns bis morgen mit einem Angebot.' },
    { titel: 'Muster unterwegs', text: 'Ihre Muster sind heute rausgegangen und sollten in zwei bis drei Werktagen bei Ihnen sein.' },
    { titel: 'Termin Aufmaß', text: 'gerne kommen wir zum Aufmaß vorbei. Passt Ihnen der [Tag eintragen] um [Uhrzeit eintragen]?' },
  ] }));

  const s = { dir, uhr, mails: new Map(), kontakt: [], zugestellt: [], nr: 0, stoerung: null };
  const eigen = a => /@vorfuehrung\.invalid$/i.test(a);
  s.neueId = () => `v${(s.nr += 1)}`;
  s.empfange = ({ adresse, name = '', betreff, text, ordner = 'INBOX', dateien = [], gelesen = false }) => {
    const id = s.neueId();
    const m = { id, adresse: adresse.toLowerCase(), name, am: uhr().toISOString(), betreff, text, vonUns: false, intern: eigen(adresse), ordner, beantwortet: false, gelesen, messageId: `<${id}@example.com>`, dateien: dateien.map((d, i) => ({ teil: String(i + 2), ...d })) };
    s.mails.set(id, m);
    return m;
  };
  const sichtbar = (tage, jetzt = uhr()) => [...s.mails.values()].filter(m => !UNSICHTBAR.has(m.ordner) && new Date(m.am) <= jetzt && jetzt - new Date(m.am) <= tage * D);
  const kopf = m => ({ id: m.id, adresse: m.adresse, am: m.am, name: m.name, betreff: m.betreff, vonUns: m.vonUns, posteingang: m.ordner === 'INBOX', ...(m.ordner === 'Gesendet' ? { gesendet: true } : {}), intern: m.intern });
  const ordnerArt = n => (n === 'INBOX' ? 'eingang' : n === 'Gesendet' ? 'gesendet' : n === 'Papierkorb' ? 'papierkorb' : n === 'Spam' ? 'spam' : 'ordner');
  const ordnerAus = wert => { if (ORDNER.includes(wert)) return wert; try { const n = Buffer.from(String(wert), 'base64url').toString('utf8'); return ORDNER.includes(n) ? n : null; } catch { return null; } };
  const zeile = m => ({ id: m.id, ordner: m.ordner === 'INBOX' ? 'Posteingang' : m.ordner, art: ordnerArt(m.ordner), am: m.am, name: m.name || m.adresse, betreff: m.betreff, gelesen: m.gelesen, beantwortet: m.beantwortet, anhaenge: m.dateien.length });
  const holen = id => { const m = s.mails.get(id); if (!m) throw new echt.ImapFehler('Diese Mail liegt nicht mehr hier.'); return m; };

  const lib = {
    ...Object.fromEntries(REIN_LIB.map(n => [n, echt[n]])),
    ordnerListe: async () => ORDNER.map(n => {
      const drin = [...s.mails.values()].filter(m => m.ordner === n && new Date(m.am) <= uhr());
      return { schluessel: schluesselVon(n), name: n === 'INBOX' ? 'Posteingang' : n, art: ordnerArt(n), mails: drin.length, ungelesen: drin.filter(m => !m.gelesen).length };
    }),
    mailListe: async (_, { ordner = '', q = '', ungelesen = false } = {}) => {
      const woerter = String(q || '').toLowerCase().split(/\s+/).filter(w => w.length > 1);
      const wo = ordner ? [ordnerAus(ordner)] : woerter.length ? ORDNER.filter(n => !UNSICHTBAR.has(n)) : ['INBOX'];
      const treffer = [...s.mails.values()]
        .filter(m => wo.includes(m.ordner) && new Date(m.am) <= uhr() && (!ungelesen || !m.gelesen))
        .filter(m => woerter.every(w => `${m.name} ${m.adresse} ${m.betreff} ${m.text}`.toLowerCase().includes(w)))
        .sort((a, b) => b.am.localeCompare(a.am));
      return { gesamt: treffer.length, weiter: null, mails: treffer.slice(0, 80).map(zeile) };
    },
    juengsteMails: async (_, { tage = 30, jetzt = uhr() } = {}) => sichtbar(tage, jetzt).map(kopf),
    mailLesen: async (_, { id }) => {
      const m = holen(id);
      const g = { name: m.name, adresse: m.adresse };
      const wir = { name: 'Laden (Vorführung)', adresse: LADEN };
      return {
        id, art: m.ordner === 'INBOX' ? 'eingang' : ordnerArt(m.ordner), am: m.am, gegenueber: g, von: m.vonUns ? wir : g, an: m.vonUns ? m.adresse : LADEN, kopie: '',
        antwortAn: echt.KEINE_ANTWORT.test(m.adresse) ? [] : [m.adresse], betreff: m.betreff, text: m.text, messageId: m.messageId, referenzen: [],
        dateien: m.dateien.map(d => ({ teil: d.teil, name: d.name, typ: d.typ, klein: false, kb: Math.max(1, Math.ceil(d.inhalt.length / 1024)) })),
        beantwortet: m.beantwortet, vonUns: m.vonUns, gelesen: true,
      };
    },
    anhaengeLesen: async (_, { id, teile }) => {
      const m = holen(id);
      return teile.map(t => { const d = m.dateien.find(x => x.teil === String(t)); if (!d) throw new echt.ImapFehler('Diesen Anhang gibt es nicht.'); return { name: d.name, typ: d.typ, inhalt: d.inhalt }; });
    },
    anhangLesen: async (z, { id, teil }) => (await lib.anhaengeLesen(z, { id, teile: [teil] }))[0],
    mailsMit: async (_, adresse, { tage = 365, jetzt = uhr() } = {}) => sichtbar(tage, jetzt).filter(m => m.adresse === adresse).sort((a, b) => b.am.localeCompare(a.am))
      .map(m => ({ id: m.id, am: m.am, betreff: m.betreff, vonUns: m.vonUns, art: m.ordner === 'INBOX' ? 'eingang' : ordnerArt(m.ordner) })),
  };

  const schreiben = {
    ...Object.fromEntries(REIN_SCHREIBEN.map(n => [n, schreib[n]])),
    /** Versand in der Vorfuehrung: die Mail landet nur in "Gesendet" dieser Attrappe. Es gibt keinen Mailserver. */
    sendeLadenmail: async (_, x) => {
      const art = s.stoerung; s.stoerung = null;
      const empfaenger = [...x.an, ...(x.kopie || [])].map(a => a.toLowerCase());
      s.zugestellt.push({ am: uhr().toISOString(), an: empfaenger, betreff: x.betreff });
      if (art === 'unklar') throw Object.assign(new Error('Antwort fehlt'), { unklar: true });
      const ziel = empfaenger.find(a => !eigen(a)) || empfaenger[0];
      const id = s.neueId();
      s.mails.set(id, { id, adresse: ziel, name: s.namen.get(ziel) || '', am: uhr().toISOString(), betreff: x.betreff, text: x.text, vonUns: true, intern: false, ordner: 'Gesendet', beantwortet: false, gelesen: true, messageId: `<${id}@vorfuehrung.invalid>`, dateien: (x.anhaenge || []).map((a, i) => ({ teil: String(i + 2), name: a.name, typ: a.typ, inhalt: a.inhalt })) });
      if (x.antwortAuf && s.mails.has(x.antwortAuf)) s.mails.get(x.antwortAuf).beantwortet = true;
      // Tippfehler-Adresse (reservierte Domain .example): wie im echten Postfach kommt kurz darauf die Unzustellbar-Meldung.
      if (/@tippfehler\.example$/.test(ziel)) s.empfange({ adresse: 'mailer-daemon@mx.example.net', name: 'Mail Delivery System', betreff: `Unzustellbar: ${x.betreff}`, text: `Die Mail an ${ziel} konnte nicht zugestellt werden: Domain existiert nicht.` });
      return { hinweis: null };
    },
    verschiebe: async (_, { id, ziel, vorher }) => {
      const m = holen(id);
      const nach = ordnerAus(ziel);
      if (!nach) throw new echt.ImapFehler('Diesen Ordner gibt es nicht.');
      await vorher?.(ordnerArt(nach));
      s.mails.delete(id);
      const neu = { ...m, id: s.neueId(), ordner: nach };
      s.mails.set(neu.id, neu);
      return { nach: nach === 'INBOX' ? 'Posteingang' : nach, art: ordnerArt(nach), id: neu.id, von: schluesselVon(m.ordner) };
    },
    markiereGelesen: async (_, { id, gelesen }) => { holen(id).gelesen = gelesen !== false; },
  };
  s.namen = new Map();
  /** kontakt@ (Hauptpostfach): nur Zeitpunkt und Empfaenger, nie Betreff oder Text. */
  const hauptGesendet = async (adressen, { tage = 30 } = {}) => s.kontakt.filter(k => new Date(k.am) <= uhr() && uhr() - new Date(k.am) <= tage * D && k.an.some(a => adressen.includes(a))).map(k => ({ an: k.an, am: k.am, automatisch: false }));
  /** Kundenakte (sonst Shopify-Export): nur fuer die erfundenen Kunden mit Bestellungen. */
  s.akten = new Map();
  const api = {
    kundenDetail: ({ key }) => {
      const a = [...s.akten.values()].find(k => k.key === key || `email:${k.kunde.email}` === key);
      return a ? { verfuegbar: true, kunde: a } : { verfuegbar: false };
    },
    kundenSuche: ({ q }) => {
      const w = String(q || '').toLowerCase().replace(/^#/, '');
      return { treffer: [...s.akten.values()].filter(k => `${k.kunde.name} ${k.kunde.email} ${k.auftraege.map(b => b.name).join(' ')}`.toLowerCase().includes(w)).map(k => ({ key: k.key, name: k.kunde.name, email: k.kunde.email, bestellungen: k.auftraege.map(b => ({ name: b.name })) })) };
    },
  };
  // Claude schreibt in der Vorfuehrung nicht: ein fester Beispieltext mit Platzhalter zeigt, wie ein Entwurf aussieht.
  const claude = async () => JSON.stringify({ result: JSON.stringify({ kurz: 'Vorführung: Beispiel-Entwurf, keine KI.', entwurf: 'Guten Tag,\n\nvielen Dank für Ihre Nachricht. Gerne können Sie am [Tag eintragen] bei uns im Laden vorbeikommen.\n\n(Vorführung: In der echten Ladenpost schreibt hier Claude einen Vorschlag. Immer ganz lesen und anpassen.)', heikel: false }) });
  s.post = createLadenpost({ api, dir: () => dir, lib, schreiben, claude, hauptGesendet, now: uhr });
  s.lib = lib;
  s.schreiben = schreiben;
  return s;
}

/* ------------------------------------------------------------------ Beispielkunden */

const adr = (vor, nach) => `${vor}.${nach}@example.com`.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const K = Object.fromEntries([
  ['frieda', 'Frieda', 'Fusselfrei'], ['hugo', 'Hugo', 'Hochflor'], ['greta', 'Greta', 'Grundriss'], ['bruno', 'Bruno', 'Bodenständig'],
  ['lotte', 'Lotte', 'Langflor'], ['karl', 'Karl', 'Kettelkante'], ['vera', 'Vera', 'Velours'], ['sigrid', 'Sigrid', 'Sisal'],
  ['theo', 'Theo', 'Teppichtraum'], ['paula', 'Paula', 'Parkett'], ['willi', 'Willi', 'Wollweber'], ['lina', 'Lina', 'Laminat'],
  ['rudi', 'Rudi', 'Restrolle'], ['hanna', 'Hanna', 'Hohlkehle'], ['egon', 'Egon', 'Eckleiste'], ['ida', 'Ida', 'Isolierung'],
  ['moritz', 'Moritz', 'Musterteppich'], ['nora', 'Nora', 'Nadelvlies'], ['oskar', 'Oskar', 'Oberbelag'], ['ulla', 'Ulla', 'Untergrund'],
  ['zora', 'Zora', 'Zierkante'], ['fritz', 'Fritz', 'Fliesenfrei'], ['erna', 'Erna', 'Ersatzteil'], ['gustav', 'Gustav', 'Gegenlicht'],
  ['hilde', 'Hilde', 'Heizestrich'], ['jakob', 'Jakob', 'Jutegewebe'], ['quirin', 'Quirin', 'Quaste'], ['selma', 'Selma', 'Sockelleiste'],
].map(([k, vor, nach]) => [k, { name: `${vor} ${nach}`, adresse: adr(vor, nach) }]));
K.tilo = { name: 'Tilo Tippfehler', adresse: 'tilo.tippfehler@tippfehler.example' };
export const BEISPIELKUNDEN = K;
const LIEFERANT = { name: 'Lieferant A (Beispiel)', adresse: 'auftrag@lieferant-a.example' };
const NEWSLETTER = { name: 'Bodenmesse Beispiel', adresse: 'newsletter@messe-beispiel.example.net' };

/** Kundenakten mit Bestellungen (#99xx, erfunden). */
function akten(T) {
  const tag = ms => new Date(T + ms).toISOString();
  const auftrag = (name, vor, art, positionen, schritte, naechster = null) => ({ name, datum: tag(vor), auftragsart: art, storniert: false, positionen, naechsterSchritt: naechster ? { text: naechster } : null, zeitleisteAbgeschlossen: !naechster, verlauf: schritte.map(([label, ms]) => ({ zustand: 'erledigt', label, am: tag(ms) })) });
  const akte = (k, telefon, auftraege) => ({ key: `vorfuehrung:${k}`, kunde: { name: K[k].name, email: K[k].adresse, telefon }, lieferadresse: { telefon }, auftraege });
  return [
    akte('paula', '0123 456 78-01', [auftrag('#9901', -12 * D, 'muster', [{ menge: '3', titel: 'Muster Beispiel-Parkett „Eiche hell“' }], [['Bestellung eingegangen', -12 * D], ['Muster verschickt', -11 * D]])]),
    akte('selma', '0123 456 78-02', [auftrag('#9902', -6 * D, 'ware', [{ menge: '24 m', titel: 'Sockelleiste Beispiel 60 mm', farbe: 'Weiß' }, { menge: '2', titel: 'Montagekleber (Beispiel)' }], [['Bestellung eingegangen', -6 * D], ['Beim Lieferanten bestellt', -5 * D]], 'Ware kommt beim Lieferanten an')]),
    akte('theo', '0123 456 78-03', [auftrag('#9903', -20 * D, 'muster', [{ menge: '2', titel: 'Muster Beispiel-Velours', farbe: 'Anthrazit' }], [['Bestellung eingegangen', -20 * D], ['Muster verschickt', -19 * D]])]),
    akte('moritz', '0123 456 78-04', [auftrag('#9904', -4 * D, 'muster', [{ menge: '3', titel: 'Muster Beispiel-Schlinge', farbe: 'Beige' }], [['Bestellung eingegangen', -4 * D], ['Muster verschickt', -3 * D]])]),
  ];
}

/**
 * Baut die Vorfuehrung in `dir` auf: Postfach, Kundenakten und rund 30 Vorgaenge. Jeder Schritt laeuft ueber die
 * Ladenpost-API wie ein Klick im Laden, zu seiner nachgespielten Uhrzeit. Danach laeuft die Uhr echt weiter.
 * `jetzt`: Zeitpunkt, auf den sich alles bezieht (Standard: jetzt).
 */
export async function baueVorfuehrung({ dir, jetzt = Date.now(), kollegeMs = 20_000 } = {}) {
  const T = typeof jetzt === 'number' ? jetzt : jetzt.getTime();
  let gespielt = new Date(T - 10 * D);
  let echtZeit = false;
  const uhr = () => (echtZeit ? new Date() : new Date(gespielt));
  const s = attrappe({ dir, uhr });
  for (const a of akten(T)) s.akten.set(a.kunde.email, a);
  for (const k of [...Object.values(K), LIEFERANT, NEWSLETTER]) s.namen.set(k.adresse, k.name);
  const post = s.post;
  const heute = tagVon(new Date(T));

  const letzteVon = k => [...s.mails.values()].filter(m => m.adresse === k.adresse && !m.vonUns && m.ordner === 'INBOX').sort((a, b) => b.am.localeCompare(a.am))[0];
  const mail = (k, betreff, text, dateien = []) => () => s.empfange({ adresse: k.adresse, name: k.name, betreff, text, dateien });
  const klick = (wer, k, aktion, mehr = {}) => async () => {
    const m = letzteVon(k);
    const kd = await post.kunde({ id: m.id });
    await post.vorgang({ id: m.id, aktion, wer, gesehen: kd.gesehen, klick: kd.vorgang?.klick ?? null, text: '', ...mehr });
  };
  const sendeAn = async (wer, k, text, { art = 'antwort', betreff = null } = {}) => {
    const m = art === 'neu' ? null : letzteVon(k);
    const ml = m ? await post.mail({ id: m.id }) : null;
    const kd = m ? await post.kunde({ id: m.id }) : null;
    const auftrag = { sendeId: crypto.randomUUID(), art, id: m?.id || null, an: k.adresse, kopie: '', betreff: betreff || `AW: ${m.betreff}`, text, wer, gesehen: ml?.gesehen || null, beantwortet: Boolean(ml?.beantwortet), klick: kd?.vorgang?.klick ?? { am: null, wer: null }, seit: uhr().toISOString(), dateien: [] };
    try { return await post.senden(auftrag); } catch (e) {
      // Rueckfrage beim Nachspielen (z. B. kontakt@ war schneller): bewusst bestaetigen wie im Laden.
      if (e?.status === 409 && e.extra?.konflikt) return post.senden({ ...auftrag, sendeId: crypto.randomUUID(), bestaetigt: e.extra.konflikt });
      throw e;
    }
  };
  const antwort = (wer, k, text, o) => () => sendeAn(wer, k, text, o);
  const unklar = (wer, k, text) => async () => { s.stoerung = 'unklar'; try { await sendeAn(wer, k, text); } catch (e) { if (e?.status !== 503) throw e; } };
  const kontakt = k => () => { s.kontakt.push({ an: [k.adresse], am: uhr().toISOString() }); };
  const abwesend = (wer, person, von, bis) => () => post.abwesenheit({ aktion: 'setzen', person, von, bis, wer });

  const d = (tage, stunden = 0, minuten = 0) => -(tage * D + stunden * H + minuten * M);
  const pdf = beispielPdf('Grundriss Wohnung (Beispiel)', ['Vorführung – erfundener Grundriss', 'Familie Grundriss, Musterweg 7, 12345 Beispielstadt', 'Bitte Angebot für Vinyl in Wohnzimmer und Flur.']);
  const abPdf = beispielPdf('Auftragsbestätigung AB-0815 (Beispiel)', ['Vorführung – erfundener Beleg von Lieferant A', 'Position 1: Beispiel-Velours 4 m breit, 12 m²', 'Liefertermin: KW 3']);

  /** [Zeit relativ zu jetzt, Schritt]. Abstand zwischen zwei Schritten mindestens zwei Minuten (Stand der Uebersicht). */
  const plan = [
    // Wir warten auf den Kunden, Nachfassen ist faellig (7 Tage nach unserem Angebot)
    [d(9), mail(K.egon, 'Angebot Treppe mit 14 Stufen', 'Guten Tag, was kostet es, meine Treppe (14 Stufen) mit Teppich zu belegen? Gruß Egon Eckleiste')],
    [d(8, 2), antwort('Ben', K.egon, 'Guten Tag Herr Eckleiste,\n\nfür 14 Stufen mit Kettelkante rechnen wir mit etwa einem halben Tag. Das Angebot schicke ich Ihnen gerne nach dem Aufmaß.')],
    // Kunde wartet auf uns (aeltester)
    [d(6, 5), mail(K.jakob, 'Jute-Teppich Pflege', 'Hallo, wie reinige ich einen Jute-Teppich am besten? Viele Grüße, Jakob Jutegewebe')],
    [d(6, 3), mail(K.ida, 'Trittschalldämmung unter Vinyl', 'Guten Tag, welche Trittschalldämmung empfehlen Sie unter Klick-Vinyl? Ida Isolierung')],
    // Wiedervorlage heute faellig
    [d(6), mail(K.hanna, 'Sockelleisten passend zum Vinyl', 'Hallo, haben Sie Sockelleisten passend zu Vinyl „Eiche grau“? Hanna Hohlkehle')],
    [d(5, 23), klick('Anna', K.hanna, 'uebernehmen')],
    [d(5, 22), klick('Anna', K.hanna, 'nachfassen', { nachfassenAm: heute })],
    [d(5, 6), antwort('Clara', K.jakob, 'Guten Tag Herr Jutegewebe,\n\nJute am besten nur trocken absaugen und Flecken sofort abtupfen, nie nass reinigen.')],
    [d(5, 4), mail(K.erna, 'Ersatzteil für Teppichschiene', 'Guten Tag, ich brauche ein Endstück für meine Teppichschiene. Haben Sie so etwas? Erna Ersatzteil')],
    [d(5, 2), antwort('Ben', K.erna, 'Guten Tag Frau Ersatzteil,\n\nja, Endstücke haben wir im Laden. Sie können eins jederzeit abholen.')],
    [d(5, 1), klick('Ben', K.erna, 'erledigt')],
    [d(5, 0, 30), antwort('Clara', K.ida, 'Guten Tag Frau Isolierung,\n\nwir empfehlen eine 1,5-mm-Dämmung mit Feuchtigkeitssperre.')],
    // Vertretung: Dora ist ab heute nicht da, der Kunde wartet auf uns
    [d(5), mail(K.theo, 'Angebot Wohnzimmer 24 m²', 'Guten Tag, bitte ein Angebot für Teppichboden im Wohnzimmer, 24 m². Theo Teppichtraum')],
    [d(4, 22), antwort('Dora', K.theo, 'Guten Tag Herr Teppichtraum,\n\ngerne. Welche Farbe stellen Sie sich vor? Dann schicke ich Ihnen das Angebot.')],
    // Erledigt
    [d(4, 6), mail(K.zora, 'Öffnungszeiten zwischen den Feiertagen?', 'Hallo, haben Sie zwischen den Feiertagen geöffnet? Zora Zierkante')],
    [d(4, 5), antwort('Anna', K.zora, 'Guten Tag Frau Zierkante,\n\nja, vom 27. bis 30.12. sind wir wie gewohnt da.')],
    [d(4, 4), klick('Anna', K.zora, 'erledigt')],
    // Warten auf Lieferant
    [d(4), mail(K.ulla, 'Lieferzeit Designboden', 'Guten Tag, wie lange dauert die Lieferung des Designbodens „Beton hell“? Ulla Untergrund')],
    [d(3, 20), klick('Ben', K.ulla, 'warten-lieferant', { text: 'Lieferzeit bei Lieferant A angefragt.' })],
    [d(3, 8), mail(K.fritz, 'Beratung Fliesenoptik', 'Hallo, ich suche Vinyl in Fliesenoptik für das Bad. Fritz Fliesenfrei')],
    // Vertretung: Dora kuemmert sich, ist aber nicht da
    [d(3, 6), mail(K.sigrid, 'Sisal-Läufer nach Maß', 'Guten Tag, ich brauche einen Sisal-Läufer, 80 × 350 cm. Sigrid Sisal')],
    [d(3, 5, 30), mail(K.nora, 'Nadelvlies für den Keller', 'Hallo, was kostet Nadelvlies für einen Kellerraum mit 18 m²? Nora Nadelvlies')],
    [d(3, 5), klick('Dora', K.sigrid, 'uebernehmen')],
    [d(3, 4), klick('Dora', K.sigrid, 'notiz', { text: 'Maße am Telefon bestätigt. Angebot fehlt noch.' })],
    // Zugesagte Rueckmeldung mit Tag ("Wieder melden am")
    [d(3, 2), mail(K.rudi, 'Restrolle Velours 4 m breit noch da?', 'Guten Tag, ist die Velours-Restrolle in Grau noch da? Ich brauche 4 × 3,5 m. Rudi Restrolle')],
    [d(3, 1), klick('Clara', K.rudi, 'uebernehmen')],
    [d(3, 0, 30), klick('Clara', K.rudi, 'notiz', { text: 'Rolle liegt im Lager. Länge muss noch nachgemessen werden.' })],
    // Kunde wartet auf uns, Ben schreibt gerade (siehe starteLeben)
    [d(3), mail(K.moritz, 'Muster bestellt – wann kommen sie?', 'Hallo, ich habe drei Muster bestellt (#9904). Wann kommen sie? Moritz Musterteppich')],
    [d(2, 23), klick('Clara', K.rudi, 'nachfassen', { nachfassenAm: tagPlus(new Date(T), 2) })],
    [d(2, 21), antwort('Ben', K.moritz, 'Guten Tag Herr Musterteppich,\n\nIhre Muster gehen morgen raus.')],
    [d(2, 8), mail(K.oskar, 'Angebot Vinyl Küche', 'Guten Tag, ich hätte gerne ein Angebot für Vinyl in der Küche, 14 m². Oskar Oberbelag')],
    [d(2, 7), mail(K.lina, 'Laminat für Büro, 40 m²', 'Hallo, wir suchen Laminat für ein Büro mit 40 m². Wie schnell ist das lieferbar? Lina Laminat')],
    // Wir warten auf den Kunden (Angebot ist raus)
    [d(2, 6), antwort('Anna', K.nora, 'Guten Tag Frau Nadelvlies,\n\nfür 18 m² Nadelvlies inklusive Verlegung schicke ich Ihnen anbei unser Angebot. Bitte geben Sie kurz Bescheid.')],
    // Telefonvermerk: erreicht
    [d(2, 5), mail(K.paula, 'Termin zum Aufmaß', 'Guten Tag, die Muster (#9901) haben mir gefallen. Wann können Sie zum Aufmaß kommen? Paula Parkett')],
    [d(2, 4, 30), mail(K.ida, 'AW: Trittschalldämmung unter Vinyl', 'Danke! Und welche Dämmung brauche ich bei Fußbodenheizung? Ida Isolierung')],
    [d(2, 4), klick('Clara', K.fritz, 'im-laden', { text: 'Kunde war im Laden und hat direkt gekauft.' })],
    // Uebergeben an Clara
    [d(2, 3), mail(K.vera, 'Rückruf wegen Velours im Schlafzimmer', 'Guten Tag, bitte rufen Sie mich wegen Velours für das Schlafzimmer an. Vera Velours')],
    [d(2, 2, 30), klick('Clara', K.fritz, 'erledigt')],
    [d(2, 2), klick('Anna', K.vera, 'uebernehmen')],
    [d(2, 1), klick('Anna', K.vera, 'uebergeben', { an: 'Clara', text: 'Kundin möchte vormittags angerufen werden.' })],
    // Ben ist naechste Woche im Urlaub
    [d(1, 10), abwesend('Ben', 'Ben', tagPlus(new Date(T), 7), tagPlus(new Date(T), 11))],
    [d(1, 9), klick('Clara', K.oskar, 'angerufen', { text: 'Kunde ist bis 05.01. verreist und meldet sich danach.' })],
    [d(1, 8), mail(K.willi, 'Frage zur Lieferzeit', 'Hallo, wann wäre der Wollteppich lieferbar? Willi Wollweber')],
    [d(1, 7, 30), klick('Clara', K.oskar, 'meldet-sich')],
    [d(1, 6, 30), klick('Clara', K.paula, 'angerufen', { text: 'Aufmaß am Dienstag um 10 Uhr besprochen. Kundin schickt noch Fotos vom Flur.' })],
    // Kundenhistorie mit Bestellung
    [d(1, 6), mail(K.selma, 'Bestellung #9902 – wann wird geliefert?', 'Guten Tag, wann kommen meine Sockelleisten aus Bestellung #9902? Selma Sockelleiste')],
    [d(1, 5, 15), klick('Ben', K.selma, 'uebernehmen')],
    // Uebergeben an Anna (Anna sieht ihn oben unter "An dich übergeben")
    [d(1, 5), mail(K.karl, 'Restrolle ketteln lassen', 'Guten Tag, ich habe eine Restrolle 2 × 3 m. Können Sie die ketteln? Was kostet das? Karl Kettelkante')],
    [d(1, 4, 20), mail(K.hilde, 'Vinyl auf Fußbodenheizung?', 'Hallo, kann ich Klick-Vinyl auf Fußbodenheizung verlegen? Hilde Heizestrich')],
    [d(1, 4), klick('Ben', K.karl, 'uebernehmen')],
    [d(1, 3, 30), mail(K.jakob, 'AW: Jute-Teppich Pflege', 'Danke! Und was mache ich bei einem Rotweinfleck? Jakob Jutegewebe')],
    [d(1, 3), klick('Ben', K.karl, 'uebergeben', { an: 'Anna', text: 'Bitte Angebot Kettelservice schicken, die Maße stehen in der Mail. Ich bin morgen im Lager.' })],
    [d(1, 2), mail(K.lotte, 'Hochflor-Teppich rund, 2 m', 'Guten Tag, haben Sie runde Hochflor-Teppiche mit 2 m Durchmesser? Lotte Langflor')],
    [d(1, 1), mail(K.theo, 'AW: Angebot Wohnzimmer 24 m²', 'Farbe: Anthrazit. Wann bekomme ich das Angebot? Theo Teppichtraum')],
    [d(0, 23), klick('Anna', K.lotte, 'uebernehmen')],
    [d(0, 7), () => s.empfange({ adresse: NEWSLETTER.adresse, name: NEWSLETTER.name, betreff: 'Neuheiten 2027 (Beispiel-Newsletter)', text: 'Vorführung: ein erfundener Newsletter. Er steht nur im Posteingang, nicht unter „Was ist zu tun“.' })],
    // Unzustellbar: Adresse mit Tippfehler (Domain gibt es nicht)
    [d(0, 6, 10), antwort('Ben', K.tilo, 'Guten Tag Herr Tippfehler,\n\nanbei wie besprochen unser Angebot für den Flur.', { art: 'neu', betreff: 'Ihr Angebot Flur' })],
    // Rueckruf vereinbart (Rueckmeldung zugesagt, morgen)
    [d(0, 6), klick('Anna', K.lina, 'rueckruf', { nachfassenAm: tagPlus(new Date(T), 1), text: 'Rückruf zugesagt: Lieferzeit und Preis klären.' })],
    [d(0, 5, 40), mail(K.quirin, 'Quasten für Läufer anbringen?', 'Hallo, können Sie an meinen Läufer Quasten annähen? Quirin Quaste')],
    // Interne Notiz
    [d(0, 5, 30), klick('Anna', K.quirin, 'notiz', { text: 'Kunde möchte lieber angerufen werden, am besten nach 17 Uhr.' })],
    // Telefon: nicht erreicht
    [d(0, 5), klick('Ben', K.willi, 'nicht-erreicht', { text: 'Mailbox. Versuche es am Nachmittag noch einmal.' })],
    // Neue Anfrage mit Foto
    [d(0, 4, 20), mail(K.bruno, 'Fotos von der Treppe (12 Stufen)', 'Guten Tag, anbei ein Foto meiner Treppe. Was würde ein Teppich-Belag kosten? Bruno Bodenständig', [{ name: 'treppe.png', typ: 'image/png', inhalt: beispielPng() }])],
    // kontakt@ hat geantwortet (die Ladenpost zeigt nur den Zeitpunkt)
    [d(0, 3, 20), kontakt(K.jakob)],
    // Neue Anfrage mit PDF
    [d(0, 3, 10), mail(K.greta, 'Grundriss Wohnung – Angebot Vinyl', 'Guten Tag, anbei der Grundriss als PDF. Bitte ein Angebot für Vinyl in Wohnzimmer und Flur. Greta Grundriss', [{ name: 'Grundriss-Wohnung.pdf', typ: 'application/pdf', inhalt: pdf }])],
    // Erledigt, und die Kundin schreibt wieder: der Vorgang ist von selbst wieder offen
    [d(0, 2, 40), mail(K.erna, 'Noch eine Frage zur Teppichschiene', 'Hallo, doch noch eine Frage: passt das Endstück auch für 9 mm Teppich? Erna Ersatzteil')],
    // Lieferanten-Mail mit Beleg: nur im Posteingang
    [d(0, 2, 20), () => s.empfange({ adresse: LIEFERANT.adresse, name: LIEFERANT.name, betreff: 'Auftragsbestätigung AB-0815 (Beispiel)', text: 'Vorführung: erfundene Auftragsbestätigung von Lieferant A. Lieferanten-Mails stehen im Posteingang, nicht unter „Was ist zu tun“.', dateien: [{ name: 'AB-0815.pdf', typ: 'application/pdf', inhalt: abPdf }] })],
    [d(0, 2, 5), mail(K.hugo, 'Läufer für den Flur – gibt es 80 cm Breite?', 'Hallo, gibt es Ihre Läufer auch 80 cm breit und 4 m lang? Hugo Hochflor')],
    // Dora ist krank (heute bis uebermorgen)
    [d(0, 1, 50), abwesend('Anna', 'Dora', heute, tagPlus(new Date(T), 2))],
    // Unklarer Versand: die Verbindung riss beim Senden ab
    [d(0, 1, 30), unklar('Anna', K.hilde, 'Guten Tag Frau Heizestrich,\n\nja, Klick-Vinyl geht auf Fußbodenheizung, wenn die Vorlauftemperatur höchstens 27 °C beträgt.')],
    [d(0, 1, 10), mail(K.moritz, 'AW: Muster bestellt – wann kommen sie?', 'Die Muster sind da, danke! Ich nehme den beigen. Wie geht es jetzt weiter? Moritz Musterteppich')],
    // Rueckfrage vor Doppelantwort: Ben antwortet, sobald jemand anderes an Gustav schreibt (starteLeben)
    [d(0, 0, 50), mail(K.gustav, 'Kann ich Muster am Samstag abholen?', 'Guten Tag, kann ich die Muster am Samstag im Laden abholen? Gustav Gegenlicht')],
    [d(0, 0, 40), mail(K.frieda, 'Angebot Teppichboden Kinderzimmer', 'Guten Tag, ich suche einen strapazierfähigen Teppichboden für das Kinderzimmer (12 m²). Was können Sie empfehlen? Frieda Fusselfrei')],
  ];
  plan.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < plan.length; i += 1) if (plan[i][0] - plan[i - 1][0] < 2 * M) throw new Error(`Vorführung: Schritte ${i - 1} und ${i} liegen weniger als zwei Minuten auseinander.`);
  for (const [ab, schritt] of plan) {
    gespielt = new Date(T + ab);
    // Die Uebersicht ist hoechstens 90 Sekunden frisch: vor jedem Schritt neu holen wie die Ansicht.
    await post.vorgaenge(); await ruhe();
    await schritt();
  }
  echtZeit = true;
  // Der letzte Stand der Uebersicht stammt von vor dem letzten Schritt: einmal mit echter Uhr nachziehen.
  await post.vorgaenge(); await ruhe();
  s.leben = starteLeben(s, { kollegeMs, sendeAn });
  s.gustav = K.gustav.adresse;
  return s;
}

/**
 * Was in der Vorfuehrung von selbst passiert: Ben "schreibt gerade" an Moritz (jede Minute erneuert). Sobald jemand
 * Gustavs Mail oeffnet oder ihm zu schreiben beginnt, schreibt auch Ben an Gustav und schickt nach `kollegeMs` seine
 * Antwort - so erscheinen erst der gelbe Hinweis und beim Senden die Rueckfrage vor einer Doppelantwort. Ist Gustav bis
 * dahin schon beantwortet, schreibt Ben nichts. Einmal je Aufbau; alles nur in der Attrappe.
 */
function starteLeben(s, { kollegeMs, sendeAn }) {
  const post = s.post;
  const schreibtEcht = post.schreibt.bind(post);
  const kundeEcht = post.kunde.bind(post);
  const mailEcht = post.mail;
  const bens = () => schreibtEcht({ an: K.moritz.adresse, wer: 'Ben' }).catch(() => {});
  bens();
  const takt = setInterval(bens, 60_000);
  takt.unref?.();
  let geplant = null;
  const anGustav = () => [...s.mails.values()].filter(m => m.ordner === 'Gesendet' && m.adresse === K.gustav.adresse);
  function benLegtLos() {
    if (geplant) return;
    const schon = anGustav().length;
    schreibtEcht({ an: K.gustav.adresse, wer: 'Ben' }).catch(() => {});
    geplant = setTimeout(async () => {
      try { if (anGustav().length === schon) await sendeAn('Ben', K.gustav, 'Guten Tag Herr Gegenlicht,\n\nja, Samstag von 10 bis 14 Uhr liegen die Muster für Sie bereit.'); } catch { /* Vorfuehrung: dann eben ohne Ben */ }
      schreibtEcht({ an: K.gustav.adresse, wer: 'Ben', fertig: true }).catch(() => {});
    }, kollegeMs);
    geplant.unref?.();
  }
  // Die Ansicht holt erst die Mail, dann den Kunden: so zeigt schon die rechte Spalte "Ben schreibt gerade".
  post.mail = async a => {
    const r = await mailEcht(a);
    if (r?.gegenueber?.adresse === K.gustav.adresse && !r.vonUns) benLegtLos();
    return r;
  };
  post.kunde = async a => {
    const r = await kundeEcht(a);
    if (r?.adresse === K.gustav.adresse) benLegtLos();
    return r;
  };
  post.schreibt = async a => {
    const r = await schreibtEcht(a);
    const gustav = String(a?.an || '').toLowerCase().includes(K.gustav.adresse) || s.mails.get(a?.id)?.adresse === K.gustav.adresse;
    if (gustav && a.wer !== 'Ben' && !a.fertig) benLegtLos();
    return r;
  };
  return () => { clearInterval(takt); if (geplant) clearTimeout(geplant); };
}
