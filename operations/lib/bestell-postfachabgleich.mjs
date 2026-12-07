/**
 * Postfach-Abgleich fuer den Bestell-Assistenten (06.12.2026): Bestellung #1243 wurde vorgeschlagen, obwohl sie
 * laengst per Mail beim Lieferanten bestellt war - im Control Center fehlte nur der Haken "bestellt".
 * Ein Sekretaer schaut vorher ins Postfach. Das tut dieser Abgleich:
 *
 *  - Suche nur lesend (imap-lesen.mjs `mitNurLesen`, BODY.PEEK, [READ-ONLY]) in "Alle Nachrichten" von kontakt@
 *    (enthaelt Gesendet): je offener Bestellnummer EINE Gmail-Suche
 *      subject:<nr> (to:(<Domains>) OR cc:(<Domains>) OR from:(<Domains>)) -in:drafts newer_than:60d
 *    Die Domains kommen aus den Lieferanten-Stammdaten (Bestell-/Musteradresse, postfachDomains); bei Freemail-
 *    Adressen wird genau die Adresse gesucht. Lieferanten ohne jedes Kennzeichen gelten nie als geprueft.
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
import { domainVon, FREEMAIL, klassifiziere, aktuellerTeil, normalisiere } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';
import { zerlegeMail } from './mime.mjs';

/** So alt darf das Suchergebnis beim Vorschlagen und Senden hoechstens sein. */
export const POSTFACH_MAX_MIN = 30;
/** So weit zurueck sucht der Abgleich (Bestellungen sind hoechstens 21 Tage alt, dazu Puffer). */
export const SUCHE_TAGE = 60;
const MIN = 60_000;
/** Mehr Treffer je Suche wertet der Abgleich nicht aus - die Nummer gilt dann als nicht geprueft (nie raten). */
export const MAX_TREFFER_JE_SUCHE = 200;

/** Absage-/Rueckfrage-Signale im neuen Mailteil (zusaetzlich zu den Storno-Mustern der Lieferbelege). */
const RUECKFRAGE_RE = /rueckfrage|rueckfragen|bitte um |bitten um |koennen sie |koennten sie |klaeren|unklar|\?/;

/**
 * Ist eine Mail des Lieferanten nachweislich eine Auftragsbestaetigung? Nur dann haengt der Dienst ab.
 * Betreff UND aktueller Mailtext (ohne zitierten Verlauf) muessen eine AB sein, ohne Absage- oder Rueckfrage-Signal;
 * Antworten ("Re:", "AW:", "Fwd:") zaehlen nie. Im Zweifel nicht "ab" - dann gibt es nur einen Hinweis.
 * @returns {'ab'|'antwort'|'storno'|'rueckfrage'|'unklar'}
 */
export function abKlasse({ von, betreff, text }) {
  if (/^\s*((re|aw|antw|fwd?|wg)\s*:\s*)+/i.test(String(betreff ?? ''))) return 'antwort';
  if (typeof text !== 'string' || !text.trim()) return 'unklar';
  if (klassifiziere({ von, betreff }).art !== 'ab') return klassifiziere({ von, betreff }).art === 'storno' ? 'storno' : 'unklar';
  const voll = klassifiziere({ von, betreff, text });
  if (voll.art === 'storno') return 'storno';
  if (voll.art !== 'ab') return 'unklar';
  if (RUECKFRAGE_RE.test(normalisiere(aktuellerTeil(text).slice(0, 2500)))) return 'rueckfrage';
  return 'ab';
}

export const postfachTrefferPfad = privat => path.join(privat, 'sekretaer', 'bestell-postfachtreffer.json');

/** Gespeichertes Ergebnis oder null (fehlt oder unlesbar - dann gilt es als nicht geprueft). */
export function leseTreffer(privat) {
  try {
    const d = JSON.parse(fs.readFileSync(postfachTrefferPfad(privat), 'utf8'));
    if (d && typeof d === 'object' && typeof d.geprueftAm === 'string' && d.treffer && typeof d.treffer === 'object' && !Array.isArray(d.treffer)) {
      return { geprueftAm: d.geprueftAm, geprueft: Array.isArray(d.geprueft) ? d.geprueft.map(String) : [], treffer: d.treffer,
        abgedeckt: Array.isArray(d.abgedeckt) ? d.abgedeckt.map(String) : null };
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
  // Lieferant ohne durchsuchbare Adresse (oder Ergebnis aus der Zeit vor der Abdeckungsliste): nicht geprueft.
  if (lieferant && !(Array.isArray(daten.abgedeckt) && daten.abgedeckt.includes(String(lieferant)))) return { geprueft: false, treffer: [] };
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

/** Adressen in einem Adressfeld (klein geschrieben); Anzeigenamen in Anfuehrungszeichen zaehlen nie. */
export function adressenAus(feld) {
  const ohneNamen = String(feld ?? '').replace(/"(?:[^"\\]|\\.)*"/g, ' ');
  const spitz = [...ohneNamen.matchAll(/<([^<>\s]+@[^<>\s]+)>/g)].map(m => m[1]);
  const rest = ohneNamen.replace(/<[^<>]*>/g, ' ');
  const nackt = [...rest.matchAll(/[^\s<>,;()]+@[^\s<>,;()]+/g)].map(m => m[0]);
  return [...new Set([...spitz, ...nackt].map(a => a.toLowerCase()))];
}

/** Domains der Adressen in einem Adressfeld; Anzeigenamen in Anfuehrungszeichen zaehlen nie. */
export function domainsAusAdressen(feld) {
  return [...new Set(adressenAus(feld).map(a => a.slice(a.lastIndexOf('@') + 1)))];
}

/** Betreff nennt genau diese Bestellnummer (#1243, auch "KOM:#1243"), nicht Teil einer laengeren Zahl. */
export function betreffNenntNummer(betreff, nummer) {
  const ziffern = String(nummer).replace(/^#/, '');
  return new RegExp(`#${ziffern}(?!\\d)`).test(betreff);
}

// ---------------------------------------------------------------- Lieferanten-Domains

const mehrfach = (map, schluessel, wert) => { if (!map.has(schluessel)) map.set(schluessel, new Set()); map.get(schluessel).add(wert); };

/**
 * Suchbare Kennzeichen je Lieferant aus den Stammdaten (Bestell-/Musteradresse, postfachDomains):
 *  - domains:   Firmendomain -> Lieferanten (mehrere moeglich, wenn sie sich eine Domain teilen)
 *  - adressen:  genaue Adresse -> Lieferanten, nur fuer Freemail-Adressen (die Domain wuerde jeden treffen)
 *  - abgedeckt: Lieferanten mit mindestens einem Kennzeichen. Nur deren Bestellungen gelten als geprueft.
 */
export function domainKarte(stammdaten) {
  const domains = new Map();
  const adressen = new Map();
  const abgedeckt = new Set();
  for (const [kennung, l] of Object.entries(stammdaten?.lieferanten || {})) {
    for (const d of l.postfachDomains || []) {
      const dom = String(d || '').trim().toLowerCase();
      if (dom && !FREEMAIL.includes(dom)) { mehrfach(domains, dom, kennung); abgedeckt.add(kennung); }
    }
    for (const mail of [l.ware?.mail, l.muster?.mail]) {
      const d = domainVon(mail);
      if (!d) continue;
      if (FREEMAIL.includes(d)) mehrfach(adressen, String(mail).trim().toLowerCase(), kennung);
      else mehrfach(domains, d, kennung);
      abgedeckt.add(kennung);
    }
  }
  return { domains, adressen, abgedeckt };
}

const lieferantenFuer = (karte, adresse) => {
  const gefunden = new Set(karte.adressen.get(adresse) || []);
  const domain = adresse.slice(adresse.lastIndexOf('@') + 1);
  for (const [d, k] of karte.domains) if (domain === d || domain.endsWith(`.${d}`)) for (const x of k) gefunden.add(x);
  return gefunden;
};

/**
 * Ordnet eine Mail zu: Liste [{ art, lieferant }] - je beteiligtem Lieferanten ein Eintrag (Absender = "ab",
 * Empfaenger = "gesendet") - oder null (kein Lieferant beteiligt, Betreff passt nicht, oder eine Mail des
 * Bestell-Assistenten selbst).
 */
export function ordneMailZu(kopf, { nummer, karte, eigeneIds = new Set() }) {
  if (!betreffNenntNummer(kopf.subject, nummer)) return null;
  if (kopf.messageId && eigeneIds.has(kopf.messageId)) return null;
  const ergebnis = new Map();
  for (const a of adressenAus(kopf.from)) for (const l of lieferantenFuer(karte, a)) ergebnis.set(l, 'ab');
  for (const a of adressenAus(`${kopf.to}, ${kopf.cc}`)) for (const l of lieferantenFuer(karte, a)) if (!ergebnis.has(l)) ergebnis.set(l, 'gesendet');
  return ergebnis.size ? [...ergebnis].map(([lieferant, art]) => ({ art, lieferant })) : null;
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
  const unvollstaendig = new Set();
  if (liste.length && !karte.abgedeckt.size) throw new Error('Keine Lieferanten-Domains in den Stammdaten – Postfach nicht prüfbar');
  if (liste.length) {
    const zug = zugangLesen();
    if (!zug.zugang) throw new Error(`Kein Postfach-Zugang (${zug.hinweis || 'nachfassen/postfach.json'})`);
    const begriffe = [...karte.domains.keys(), ...karte.adressen.keys()];
    await sitzung(zug.zugang, async s => {
      for (const nummer of liste) {
        const ziffern = nummer.replace(/^#/, '');
        const gefunden = [];
        const gesehen = new Set();
        for (let i = 0; i < begriffe.length; i += 20) {
          const d = begriffe.slice(i, i + 20).join(' OR ');
          // Entwuerfe zaehlen nie (nicht gesendet); Lieferant auch im Cc.
          const uids = await s.suche(`subject:${ziffern} (to:(${d}) OR cc:(${d}) OR from:(${d})) -in:drafts newer_than:${SUCHE_TAGE}d`);
          // Zu viele Treffer: nicht nur einen Teil ansehen und "nichts gefunden" melden - die Nummer bleibt ungeprueft.
          if (uids.length > MAX_TREFFER_JE_SUCHE) { unvollstaendig.add(nummer); break; }
          for (const uid of uids) {
            if (gesehen.has(uid)) continue;
            gesehen.add(uid);
            const kopf = kopfAuswerten(await s.kopf(uid));
            const z = ordneMailZu(kopf, { nummer, karte, eigeneIds: eigene });
            if (!z) continue;
            const t = Date.parse(kopf.date);
            const am = new Date(Number.isFinite(t) ? t : jetzt).toISOString();
            // Gmail-ID und Message-ID nur fuer das spaetere Label (kein Betreff, keine Namen); Attrappen ohne daten() liefern keine.
            let id = null;
            if (typeof s.daten === 'function') { try { id = (await s.daten([uid]))[0]?.id ?? null; } catch { id = null; } }
            // Eingehende Mail: nur die Belegart (gleiche Erkennung wie die Lieferbelege, Betreff UND neuer Text), nie der Text selbst.
            // "ab" im Treffer heisst nur "Mail vom Lieferanten"; `klasse` sagt, ob es nachweislich eine AB ist.
            let klasse = 'unklar';
            if (z.some(x => x.art === 'ab')) {
              let text = null;
              if (typeof s.nachricht === 'function') { try { text = zerlegeMail(await s.nachricht(uid)).text; } catch { text = null; } }
              klasse = abKlasse({ von: kopf.from, betreff: kopf.subject, text });
            }
            for (const x of z) gefunden.push({ art: x.art, am, lieferant: x.lieferant ?? null, ...(x.art === 'ab' ? { klasse } : {}), ...(id ? { id } : {}), ...(kopf.messageId ? { mid: kopf.messageId } : {}) });
          }
        }
        if (gefunden.length && !unvollstaendig.has(nummer)) treffer[nummer] = gefunden;
      }
    });
  }
  const ergebnis = { version: 2, geprueftAm: jetzt.toISOString(), geprueft: liste.filter(n => !unvollstaendig.has(n)),
    abgedeckt: [...karte.abgedeckt].sort(), treffer };
  schreibeTreffer(privat, ergebnis);
  return { geprueft: ergebnis.geprueft.length, unvollstaendig: unvollstaendig.size, mitTreffer: Object.keys(treffer).length };
}
