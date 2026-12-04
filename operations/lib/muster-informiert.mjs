/**
 * Kunde ueber ein abgesagtes Muster informiert -> Packstation von selbst weiter (Benutzer 04.12.2026: "in unserem
 * dashboard auch immer bei musterpackstation so vermerken das die anderen muster dann abgeschickt werden koennen").
 *
 * Grundlage sind die Absagen aus muster-absagen.json (operations/lib/muster-absagen.mjs, Feld `auftraege`).
 * Je Auftrag gilt der Kunde als informiert, wenn im Ordner "Gesendet" (IMAP, nur lesend) eine Mail liegt
 *   - an die E-Mail-Adresse der Bestellung (To oder Cc),
 *   - gesendet nach der (letzten) Absage zu diesem Auftrag,
 *   - Betreff mit "Musterbestellung" (unsere Vorlage "Ihre Musterbestellung bei Teppich Paradies (#NNNN)",
 *     auch als Antwort im Kundenthread),
 *   - im neuen Teil des Textes "nicht verfuegbar".
 * Dann fuehrt operations/scripts/muster-informiert.mjs genau das aus, was die Knoepfe der Packstation tun
 * (dieselbe Serverlogik, kein zweiter Schreibweg). Was hier steht, ist nur Lesen und Entscheiden - ohne IMAP, ohne Schreiben.
 *
 * Merkliste: muster-absagen.json, Feld `informiert` (je Auftrag und Absagedatum ein Eintrag; jeder Fall nur einmal).
 */

import { zerlegeMail, kopfZerlegen } from './mime.mjs';
import { mailText, neuerTeil } from './muster-absagen.mjs';

/** Absagen, die aelter sind, fragt der Takt nicht mehr ab - dann ist es ein Fall fuer die Packstation von Hand. */
export const TAGE = 30;
export const VON = 'Postfach-Automatik';

/**
 * Offene Faelle aus der Ablage: je Auftrag einer, `seit` = juengste Absage zu diesem Auftrag (ISO).
 * Schon gemerkte (gleicher Auftrag, gleiches Absagedatum) und zu alte fallen weg.
 * @returns {{schluessel: string, auftrag: string, seit: string}[]}
 */
export function offeneFaelle(ablage = {}, jetzt = new Date()) {
  const seitJe = new Map();
  for (const e of Object.values(ablage.mails || {})) {
    if (!e?.absage || !Array.isArray(e.auftraege)) continue;
    const t = Date.parse(e.datum || e.am || '');
    if (!Number.isFinite(t)) continue;
    for (const a of e.auftraege) if (a && (!seitJe.has(a) || seitJe.get(a) < t)) seitJe.set(a, t);
  }
  const grenze = jetzt.getTime() - TAGE * 24 * 60 * 60 * 1000;
  const aus = [];
  for (const [auftrag, t] of seitJe) {
    if (t < grenze) continue;
    const seit = new Date(t).toISOString();
    const schluessel = `${auftrag}|${seit}`;
    if (ablage.informiert?.[schluessel]) continue;
    aus.push({ schluessel, auftrag, seit });
  }
  return aus.sort((a, b) => a.seit.localeCompare(b.seit) || a.auftrag.localeCompare(b.auftrag));
}

/** Nur schlichte ASCII-Adressen gehen in die Gmail-Suche (imapText kennt keine Literale, keine Klammern oder Leerzeichen). */
const ADRESSE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * Gmail-Suche im Ordner "Gesendet" fuer einen Fall; null, wenn die Adresse nicht taugt (dann von Hand).
 * after: in Sekunden ist eine Vorauswahl - entschieden wird an Datum, Empfaenger, Betreff und Text (belegMail).
 */
export function suche(email, seit) {
  const e = String(email || '').trim();
  if (!ADRESSE.test(e)) return null;
  const sek = Math.floor(Date.parse(seit) / 1000) - 24 * 60 * 60;
  // {…} ist in Gmail ODER: Empfaenger unter To oder Cc.
  return `in:sent {to:${e} cc:${e}} subject:Musterbestellung after:${sek}`;
}

/** Empfaenger (To, Cc) einer rohen Mail, klein geschrieben. Anzeigenamen zaehlen nicht. */
export function empfaenger(roh) {
  const s = Buffer.isBuffer(roh) ? roh.toString('latin1') : String(roh || '');
  const ende = s.search(/\r?\n\r?\n/);
  const kopf = kopfZerlegen(ende < 0 ? s : s.slice(0, ende));
  const werte = [...(kopf.get('to') || []), ...(kopf.get('cc') || [])].join(',');
  // Anzeigenamen in Anfuehrungszeichen weg, dann nur die Adressen.
  return [...new Set([...werte.replace(/"(?:[^"\\]|\\.)*"/g, ' ').matchAll(/[^\s<>",;:()]+@[^\s<>",;:()]+/g)].map(m => m[0].toLowerCase()))];
}

const NICHT_VERFUEGBAR = /nicht (mehr )?verf(ü|ue|u)gbar/i;

/** Alle Bestellnummern (#NNNN, auch #T801) im Text, ohne "#", gross geschrieben. */
export function bestellnummern(text) {
  return [...String(text || '').matchAll(/#\s?([A-Za-z]{0,3}\d{3,})(?![0-9A-Za-z])/g)].map(m => m[1].toUpperCase());
}

/**
 * Nennt der Text jede Farbe? Je Farbe genuegt der Name ("Grau" aus "Grau (033)") oder die Farbnummer (033 oder 33,
 * mindestens zweistellig im Original - eine einzelne Ziffer steht in jedem Text). Ohne Farbe kein Beleg.
 */
export function nenntFarben(text, farben = []) {
  const t = String(text || '').toLowerCase();
  if (!farben.length) return false;
  return farben.every(f => {
    const roh = String(f || '').trim();
    if (!roh) return false;
    const name = roh.replace(/\([^)]*\)/g, ' ').replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const nummern = [...roh.matchAll(/\d{2,}/g)].flatMap(m => [m[0], String(Number(m[0]))]).filter(n => n.length >= 2);
    const wort = w => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(t);
    return (name.length >= 3 && wort(name)) || nummern.some(n => wort(n));
  });
}

/** Der Teil unserer Vorlage, der lieferbare Ersatzfarben anbietet ("… sofort da …"), nennt keine Absage. */
const ohneErsatzfarben = text => String(text || '').split('\n').filter(z => !/sofort da|musterlager/i.test(z)).join('\n');

/**
 * Die Mail, die belegt, dass der Kunde ueber DIESEN Auftrag und ALLE seine abgesagten Muster informiert ist
 * (Codex-Review #2596, Runden 1 und 2). Grundbedingungen: an die Adresse (To/Cc), nach `seit`, Betreff mit
 * "Musterbestellung", im neuen Teil "nicht verfuegbar". Dann:
 *   1. Bezug zum Auftrag: Nennt die Mail (Betreff oder neuer Teil) irgendeine Bestellnummer, zaehlt sie nur fuer genau
 *      diese - steht die des Auftrags nicht darunter, kein Bezug. Nennt sie keine, gilt sie nur, wenn `einzig` (genau ein
 *      offener Absage-Auftrag dieser Adresse).
 *   2. Der neue Teil nennt alle `farben` (Farben der gesperrten Positionen) mit Name oder Farbnummer - auch bei
 *      passender Bestellnummer. Sonst wird nichts geteilt erledigt.
 * @returns {{id: string, datum: string}|{ohneBezug: true, datum: string}|{farbenFehlen: true, datum: string}|null}
 *   Beleg (frueheste passende Mail); farbenFehlen: Mail zum Auftrag, aber nicht alle abgesagten Muster genannt;
 *   ohneBezug: Mail an die Adresse, aber nicht sicher zu diesem Auftrag; null: keine Mail. Die beiden mittleren
 *   sind Faelle von Hand.
 */
export function belegMail(nachrichten = [], { email, seit, auftrag, farben = [], einzig = false } = {}) {
  const an = String(email || '').trim().toLowerCase();
  const ab = Date.parse(seit || '');
  if (!an || !Number.isFinite(ab)) return null;
  const eigene = String(auftrag || '').trim().replace(/^#/, '').toUpperCase();
  let bester = null;
  let farbenFehlen = null;
  let ohneBezug = null;
  const frueher = (alt, datum, art) => (!alt || datum < alt.datum ? { [art]: true, datum } : alt);
  for (const n of nachrichten) {
    let mail;
    try { mail = zerlegeMail(n.roh); } catch { continue; }
    const t = Date.parse(mail.datum || '');
    if (!Number.isFinite(t) || t <= ab) continue;
    if (!empfaenger(n.roh).includes(an)) continue;
    if (!/musterbestellung/i.test(mail.betreff || '')) continue;
    // Nur der neue Teil: ein zitierter Text des Kunden oder Lieferanten belegt nichts.
    const neu = neuerTeil(mailText(mail));
    if (!NICHT_VERFUEGBAR.test(neu)) continue;
    const datum = new Date(t).toISOString();
    const nummern = bestellnummern(`${mail.betreff}\n${neu}`);
    const bezug = nummern.length ? !!eigene && nummern.includes(eigene) : einzig;
    if (!bezug) { ohneBezug = frueher(ohneBezug, datum, 'ohneBezug'); continue; }
    if (!nenntFarben(ohneErsatzfarben(neu), farben)) { farbenFehlen = frueher(farbenFehlen, datum, 'farbenFehlen'); continue; }
    if (!bester || t < Date.parse(bester.datum)) bester = { id: n.id, datum };
  }
  return bester || farbenFehlen || ohneBezug;
}

/** TT.MM. in Berliner Zeit. */
export const tagMonat = iso => new Date(iso).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit' });

/** Notiz am Schritt "Muster nicht verfuegbar". */
export const notizText = datum => `Kunde am ${tagMonat(datum)} per Mail informiert`;

/**
 * Gesperrte Muster eines Auftrags in der Packliste (kundenMusterPacken().kunden), je Umschlag.
 * Bereits erledigte Positionen stehen dort nicht mehr; nicht mehr gesperrte haben kein `gesperrt`.
 * @returns {{k: object, b: object, m: object}[]}
 */
export function gesperrteZiele(kunden = [], auftrag) {
  return kunden.flatMap(k => {
    const b = (k.bestellungen || []).find(x => x.orderName === auftrag);
    return b ? (k.muster || []).filter(m => m.gesperrt && m.orderId === b.orderId).map(m => ({ k, b, m })) : [];
  });
}

/** E-Mail-Adresse des Auftrags aus der Packliste (steht dort nur bei gesperrten Mustern). */
export function emailVon(kunden = [], auftrag) {
  const z = gesperrteZiele(kunden, auftrag).find(x => x.k.email);
  return z ? z.k.email : null;
}
