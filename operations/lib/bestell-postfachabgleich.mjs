/**
 * Postfach-Abgleich fuer den Bestell-Assistenten (06.12.2026): Bestellung #1243 wurde vorgeschlagen, obwohl sie
 * laengst per Mail beim Lieferanten bestellt war - im Control Center fehlte nur der Haken "bestellt".
 * Ein Sekretaer schaut vorher ins Postfach. Das tut dieser Abgleich:
 *
 *  - Suche nur lesend (imap-lesen.mjs `mitNurLesen`, BODY.PEEK, [READ-ONLY]) in "Alle Nachrichten" von kontakt@
 *    (enthaelt Gesendet): je offener Bestellnummer EINE Gmail-Suche
 *      subject:<nr> (to:(<Domains>) OR from:(<Domains>)) newer_than:60d
 *    Die Domains kommen aus den Lieferanten-Stammdaten (Bestell-/Musteradresse, postfachDomains).
 *  - Jeder Treffer wird am Mailkopf geprueft: im Betreff muss "#<nr>" stehen (auch "KOM:#<nr>"), nicht als Teil
 *    einer laengeren Zahl. Absender in einer Lieferanten-Domain = Auftragsbestaetigung ("ab"), sonst Mail an den
 *    Lieferanten = "gesendet". Mails des Bestell-Assistenten selbst (Message-ID im Journal) zaehlen nicht.
 *  - Ergebnis: sekretaer/bestell-postfachtreffer.json (Rechte 600). Der Vorschlag liest nur diese Datei.
 *    Ist sie aelter als POSTFACH_MAX_MIN oder fehlt die Nummer darin, gilt "noch nicht geprueft" - nie raten.
 *
 * Im Ergebnis stehen nur Art, Datum und Lieferant, nie Betreff, Absender oder Kundennamen.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mitNurLesen } from './imap-lesen.mjs';
import { lesePostfach, postfachPfad } from './nachfass-versand.mjs';
import { domainVon, FREEMAIL } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';

/** So alt darf das Suchergebnis beim Vorschlagen und Senden hoechstens sein. */
export const POSTFACH_MAX_MIN = 30;
/** So weit zurueck sucht der Abgleich (Bestellungen sind hoechstens 21 Tage alt, dazu Puffer). */
export const SUCHE_TAGE = 60;
const MIN = 60_000;

export const postfachTrefferPfad = privat => path.join(privat, 'sekretaer', 'bestell-postfachtreffer.json');

/** Gespeichertes Ergebnis oder null (fehlt oder unlesbar - dann gilt es als nicht geprueft). */
export function leseTreffer(privat) {
  try {
    const d = JSON.parse(fs.readFileSync(postfachTrefferPfad(privat), 'utf8'));
    if (d && typeof d === 'object' && typeof d.geprueftAm === 'string' && d.treffer && typeof d.treffer === 'object' && !Array.isArray(d.treffer)) {
      return { geprueftAm: d.geprueftAm, geprueft: Array.isArray(d.geprueft) ? d.geprueft.map(String) : [], treffer: d.treffer };
    }
  } catch { /* fehlt oder kaputt */ }
  return null;
}

function schreibeTreffer(privat, wert) {
  const file = postfachTrefferPfad(privat);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(wert, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const tagDe = iso => new Date(iso).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * Was das Postfach zu einer Bestellnummer und einem Lieferanten sagt.
 * @returns {{ geprueft: boolean, treffer: {art:string, am:string, lieferant:string|null}[] }}
 *   geprueft=false: Ergebnis fehlt, ist zu alt oder kennt die Nummer nicht.
 */
export function postfachBefund(daten, nummer, lieferant, jetzt = new Date()) {
  if (!daten) return { geprueft: false, treffer: [] };
  const alter = jetzt.getTime() - Date.parse(daten.geprueftAm);
  if (!Number.isFinite(alter) || alter > POSTFACH_MAX_MIN * MIN || alter < -MIN) return { geprueft: false, treffer: [] };
  if (!daten.geprueft.includes(String(nummer))) return { geprueft: false, treffer: [] };
  // Treffer ohne erkennbaren Lieferanten blockieren sicherheitshalber jeden Lieferanten dieser Bestellung.
  const treffer = (daten.treffer[nummer] || []).filter(t => !t.lieferant || !lieferant || t.lieferant === lieferant);
  return { geprueft: true, treffer };
}

/** Grund fuer den Hinweis - ohne Betreff und ohne Namen: nur Art und Datum. */
export function grundAusTreffern(treffer) {
  const t = [...treffer].sort((a, b) => Date.parse(a.am) - Date.parse(b.am));
  const mail = t.find(x => x.art === 'gesendet');
  const ab = t.find(x => x.art === 'ab');
  const teile = [];
  if (mail) teile.push(`Bestellmail am ${tagDe(mail.am)} gesendet`);
  if (ab) teile.push(`Auftragsbestätigung am ${tagDe(ab.am)} erhalten`);
  return `Schon per Mail bestellt (${teile.join(', ')}) – bitte im Einkauf als bestellt markieren`;
}

// ---------------------------------------------------------------- Mailkopf

/** RFC-2047-Woerter ("=?utf-8?B?...?=", "=?utf-8?Q?...?=") in einem Kopffeld lesen. */
export function dekodiereKopf(text) {
  return String(text ?? '').replace(/=\?([\w-]+)\?([bq])\?([^?]*)\?=(\s+(?==\?))?/gi, (_, cs, art, wert) => {
    try {
      const bytes = art.toLowerCase() === 'b'
        ? Buffer.from(wert, 'base64')
        : Buffer.from(wert.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
      return new TextDecoder(/^utf-?8$/i.test(cs) ? 'utf-8' : /^iso-8859-1$|^latin1$/i.test(cs) ? 'latin1' : 'utf-8').decode(bytes);
    } catch { return ''; }
  });
}

/** Kopfzeilen (Bytes) als { subject, from, to, cc, date, messageId }; gefaltete Zeilen werden zusammengezogen. */
export function kopfAuswerten(kopf) {
  const text = Buffer.isBuffer(kopf) ? kopf.toString('utf8') : String(kopf ?? '');
  const felder = {};
  for (const z of text.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const m = /^([A-Za-z-]+):\s*(.*)$/.exec(z);
    if (m && felder[m[1].toLowerCase()] === undefined) felder[m[1].toLowerCase()] = m[2];
  }
  return {
    subject: dekodiereKopf(felder.subject ?? ''), from: felder.from ?? '', to: felder.to ?? '', cc: felder.cc ?? '',
    date: felder.date ?? '', messageId: (felder['message-id'] ?? '').trim().toLowerCase(),
  };
}

/** Domains der Adressen in einem Adressfeld; Anzeigenamen in Anfuehrungszeichen zaehlen nie. */
export function domainsAusAdressen(feld) {
  const ohneNamen = String(feld ?? '').replace(/"(?:[^"\\]|\\.)*"/g, ' ');
  const spitz = [...ohneNamen.matchAll(/<([^<>\s]+@([^<>\s]+))>/g)].map(m => m[2]);
  const rest = ohneNamen.replace(/<[^<>]*>/g, ' ');
  const nackt = [...rest.matchAll(/[^\s<>,;()]+@([^\s<>,;()]+)/g)].map(m => m[1]);
  return [...new Set([...spitz, ...nackt].map(d => d.toLowerCase()))];
}

/** Betreff nennt genau diese Bestellnummer (#1243, auch "KOM:#1243"), nicht Teil einer laengeren Zahl. */
export function betreffNenntNummer(betreff, nummer) {
  const ziffern = String(nummer).replace(/^#/, '');
  return new RegExp(`#${ziffern}(?!\\d)`).test(betreff);
}

// ---------------------------------------------------------------- Lieferanten-Domains

/** Domain -> Lieferantenkennung aus den Stammdaten (Bestell-/Musteradresse, postfachDomains). Freemail nie. */
export function domainKarte(stammdaten) {
  const karte = new Map();
  for (const [kennung, l] of Object.entries(stammdaten?.lieferanten || {})) {
    for (const d of [...(l.postfachDomains || []), domainVon(l.ware?.mail), domainVon(l.muster?.mail)]) {
      if (d && !FREEMAIL.includes(d) && !karte.has(d)) karte.set(d, kennung);
    }
  }
  return karte;
}

const lieferantZuDomain = (karte, domain) => {
  for (const [d, k] of karte) if (domain === d || domain.endsWith(`.${d}`)) return k;
  return undefined;
};

/**
 * Ordnet eine Mail zu: { art, lieferant } oder null (gehoert nicht zu einem Lieferanten, Betreff passt nicht,
 * oder es ist eine Mail des Bestell-Assistenten selbst).
 */
export function ordneMailZu(kopf, { nummer, karte, eigeneIds = new Set() }) {
  if (!betreffNenntNummer(kopf.subject, nummer)) return null;
  if (kopf.messageId && eigeneIds.has(kopf.messageId)) return null;
  const von = domainsAusAdressen(kopf.from);
  const anLieferant = domainsAusAdressen(`${kopf.to}, ${kopf.cc}`);
  for (const d of von) { const l = lieferantZuDomain(karte, d); if (l !== undefined) return { art: 'ab', lieferant: l }; }
  for (const d of anLieferant) { const l = lieferantZuDomain(karte, d); if (l !== undefined) return { art: 'gesendet', lieferant: l }; }
  return null;
}

// ---------------------------------------------------------------- Abgleich

/**
 * Sucht je Bestellnummer im Postfach und schreibt das Ergebnis. Wirft bei Fehlern (kein Zugang, IMAP) und
 * ueberschreibt dann nichts - das alte Ergebnis altert aus, die Vorschlaege werden zu Hinweisen.
 * @param {object} p
 * @param {string} p.privat
 * @param {string[]} p.nummern       Bestellnummern wie "#1243"
 * @param {object} p.stammdaten      Lieferanten-Stammdaten (fuer die Domains)
 * @param {string[]} [p.eigeneIds]   Message-IDs des Bestell-Assistenten (Journal)
 * @param {Function} [p.sitzung]     mitNurLesen(zugang, arbeit) - nur fuer Tests ersetzen
 * @param {Function} [p.zugangLesen] () => { zugang } | { hinweis }
 */
export async function pruefePostfach({ privat, nummern, stammdaten, eigeneIds = [], jetzt = new Date(), sitzung = mitNurLesen, zugangLesen = () => lesePostfach(postfachPfad(privat)) } = {}) {
  const karte = domainKarte(stammdaten);
  const liste = [...new Set((nummern || []).map(String))];
  const eigene = new Set(eigeneIds.map(x => String(x).trim().toLowerCase()));
  const treffer = {};
  if (liste.length && !karte.size) throw new Error('Keine Lieferanten-Domains in den Stammdaten – Postfach nicht prüfbar');
  if (liste.length) {
    const zug = zugangLesen();
    if (!zug.zugang) throw new Error(`Kein Postfach-Zugang (${zug.hinweis || 'nachfassen/postfach.json'})`);
    const domains = [...karte.keys()];
    await sitzung(zug.zugang, async s => {
      for (const nummer of liste) {
        const ziffern = nummer.replace(/^#/, '');
        const gefunden = [];
        const gesehen = new Set();
        for (let i = 0; i < domains.length; i += 20) {
          const d = domains.slice(i, i + 20).join(' OR ');
          const uids = await s.suche(`subject:${ziffern} (to:(${d}) OR from:(${d})) newer_than:${SUCHE_TAGE}d`);
          for (const uid of uids.slice(0, 50)) {
            if (gesehen.has(uid)) continue;
            gesehen.add(uid);
            const kopf = kopfAuswerten(await s.kopf(uid));
            const z = ordneMailZu(kopf, { nummer, karte, eigeneIds: eigene });
            if (!z) continue;
            const t = Date.parse(kopf.date);
            gefunden.push({ art: z.art, am: new Date(Number.isFinite(t) ? t : jetzt).toISOString(), lieferant: z.lieferant ?? null });
          }
        }
        if (gefunden.length) treffer[nummer] = gefunden;
      }
    });
  }
  const ergebnis = { version: 1, geprueftAm: jetzt.toISOString(), geprueft: liste, treffer };
  schreibeTreffer(privat, ergebnis);
  return { geprueft: liste.length, mitTreffer: Object.keys(treffer).length };
}
