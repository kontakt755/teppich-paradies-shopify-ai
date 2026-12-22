/**
 * Ablage der Lieferantenbelege aus dem Firmenpostfach (AB, Lieferschein, Avis, Storno).
 *
 * Rein lokal unter $TP_PRIVAT_DIR/lieferbelege/belege.json - die Belege tragen Kundennamen
 * (Kommission) und gehoeren nie ins Repository. Zwei Schreiber: der Import des geplanten
 * Postfach-Laufs (operations/scripts/lieferbelege.mjs) und die Entscheidungen im Dashboard
 * (zuordnen, kein Shop-Auftrag, erledigt). Ein atomarer Rename allein verhindert keine
 * verlorenen Aenderungen zwischen zwei Prozessen - deshalb laeuft jedes Lesen-Aendern-Schreiben
 * unter einer Sperrdatei (mitSperre).
 *
 * Diese Ablage selbst schreibt nie in auftragsstatus.json. Seit 04.12.2026 gibt es dafuer genau einen
 * engen Weg (operations/lib/belegvermerke.mjs -> setzeBelegvermerke in auftragsstatus.mjs):
 *   DARF  bei SICHERER Zuordnung an der Position vermerken: "AB da" (Datum, Liefertermin laut AB als
 *         Vorschlag) und "Rechnung da" (Datum) - mit Quelle "beleg", Verweis auf den Beleg, Protokoll und
 *         Ruecknahme. Daraus entsteht bei einzeln geprueften Lieferanten der Hinweis "vermutlich versendet".
 *   NIE   (Stufe 1 und 2) einen Schritt setzen oder ueberspringen, eine AB als geprueft oder einen Liefertermin
 *         als bestaetigt eintragen, eine Mail schicken, einen Eintrag anlegen.
 *   STILL (Stufe 3, Benutzer 04.12.2026, eigener Schalter `still`): nur bestellte Ware mit VERMERKTEM Lieferziel
 *         Kunde und sicherer Versandmeldung oder Rechnung am Versandtag bucht der Dashboard-Dienst als "raus" -
 *         ueber den Weg des Versand-Dialogs, also mit Shopify-Versand und Kundenmail (stillBuchung).
 *   STOPP bei Vorschlag statt sicherer Zuordnung, Sammelbeleg, Storno, Teilmenge oder Widerspruch - dann
 *         bleibt es beim To-do und beim Klick wie bisher.
 * Versandmeldungen (Lieferschein/Avis) bekommen den Vermerk "Versandmeldung da", mit Sendungsnummer, wenn lesbar.
 *
 * Aufbau:
 *   belege   { <mailId>: { id, threadId, datum, von, domain, betreff, auszug, anhaenge, quelle,
 *              art, artGrund, refs, viewUrl, aufgenommenAm, entscheidung, erledigt, quittiert, lieferort, preise,
 *              liefertermin, lieferangaben, sendung, pdf, pdfFehlt } }
 *            liefertermin "JJJJ-MM-TT" - nur AB: Termin aus Mailtext oder PDF, ein Vorschlag (nie bestaetigt)
 *            lieferangaben { kw?, ungefaehr?, art?, wortlaut?, versandart?, hinweise?, offen? } - nur AB: was der Beleg sonst
 *              zur Lieferung sagt (Woche, Versand ab Werk oder Ankunft, Versandart) - Form: saubereAngaben in lib/ab-termin.mjs
 *            pdfFehlt  Zahl der Versuche, bei denen die Mail im Postfach nicht zu finden war (nach PDF_VERSUCHE ist Schluss)
 *            sendung { nummer, dienst } - nur Lieferschein/Avis: Sendungsnummer aus der Versandmeldung
 *            preise { positionen: [{ artikel, menge, einheit, netto }], am } - Einkaufspreise aus dem PDF (AB, Rechnung)
 *            quittiert { <orderId>: { am, von } } - erledigt nur fuer diese Bestellung (Sammelbeleg)
 *   absender { <domain>: { art: 'kein_shop'|'lieferant', lieferant?, von, am } }
 *   geprueft { <mailId>: { am, grund } }   Mails ohne Beleg - nicht jeden Lauf neu ansehen
 *   laeufe   [ { am, gelesen, neu, uebersprungen, bereiche, vollstaendig } ]  (die letzten 60)
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { klassifiziere, referenzen, domainVon, aktuellerTeil, istDienstleisterDomain, dienstleisterRegel, ARTEN } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';
import { sendungAusText, LIEFERORT_TAGE } from '../../docs/ai-dashboard/lib/belegvermerke.mjs';
import { abAngabenAusText, saubereAngaben } from '../../docs/ai-dashboard/lib/ab-termin.mjs';
import { adressKern } from '../../docs/ai-dashboard/lib/sammelbeleg.mjs';
import { saubereMasse } from '../../docs/ai-dashboard/lib/kettel-masspruefung.mjs';
import { saubereBloecke } from '../../docs/ai-dashboard/lib/sammelbeleg.mjs';
import { glsMeldung, istGlsMail, merkeMeldung } from '../../docs/ai-dashboard/lib/gls-meldung.mjs';

export const LAEUFE_MAX = 60;
export const GEPRUEFT_MAX = 5000;
const SPERRE_WARTEN_MS = 3000;
const SPERRE_ALT_MS = 30_000;

export class LieferbelegFehler extends Error {}

export function lieferbelegePfad(privatDir) {
  return path.join(privatDir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'lieferbelege', 'belege.json');
}

const leer = () => ({ version: 1, belege: {}, absender: {}, geprueft: {}, laeufe: [] });
const istObjekt = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Fehlende Datei = leer. Unlesbar oder beschaedigt = Fehler - nie still leer weiterschreiben. */
export function leseBelege(datei) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return leer();
    throw new LieferbelegFehler(`${path.basename(datei)} ist nicht lesbar (${e?.code || e?.message}) – bitte aus der Sicherung holen`);
  }
  // Nur eine FEHLENDE Datei ist leer. Eine leere oder unvollstaendige Datei ist ein Schaden -
  // sonst schriebe der naechste Import eine leere Ablage regulaer darueber (Codex-Review #1432).
  let d;
  try { d = JSON.parse(roh); } catch { throw new LieferbelegFehler(`${path.basename(datei)} ist beschädigt – bitte aus der Sicherung holen`); }
  const belegeOk = istObjekt(d?.belege) && Object.values(d.belege).every(b => istObjekt(b) && typeof b.id === 'string');
  if (!istObjekt(d) || d.version !== 1 || !belegeOk || !istObjekt(d.absender) || !istObjekt(d.geprueft) || !Array.isArray(d.laeufe)) {
    throw new LieferbelegFehler(`${path.basename(datei)} ist beschädigt (ungültiger Aufbau) – bitte aus der Sicherung holen`);
  }
  return { version: 1, belege: d.belege, absender: d.absender, geprueft: d.geprueft, laeufe: d.laeufe, ...(istObjekt(d.gls) ? { gls: d.gls } : {}) };
}

function schreibe(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(daten, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

function warte(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

function lebt(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

function leseSperre(sperre) {
  try { return JSON.parse(fs.readFileSync(sperre, 'utf8')); } catch { return null; }
}

/**
 * Verwaiste Sperre entfernen - nur unter einer eigenen Raeum-Sperre, damit nicht zwei Prozesse
 * gleichzeitig pruefen und der langsamere die frische Sperre des schnelleren loescht
 * (Codex-Nachpruefung #1432). Gibt true zurueck, wenn ein neuer Versuch lohnt.
 */
function raeumeVerwaisteSperre(sperre) {
  const wache = `${sperre}.raeumen`;
  let fd;
  try { fd = fs.openSync(wache, 'wx'); } catch (e) {
    if (e?.code !== 'EEXIST') throw e;
    // Die Raeum-Sperre selbst bleibt nur nach einem Absturz mitten im Raeumen liegen.
    try { if (Date.now() - fs.statSync(wache).mtimeMs > SPERRE_ALT_MS) fs.unlinkSync(wache); } catch { /* schon weg */ }
    return false;
  }
  try {
    const st = fs.statSync(sperre);
    if (Date.now() - st.mtimeMs <= SPERRE_ALT_MS || lebt(leseSperre(sperre)?.pid)) return false;
    fs.unlinkSync(sperre);
    return true;
  } catch { return true; /* Sperre ist schon weg */ } finally {
    fs.closeSync(fd);
    try { fs.unlinkSync(wache); } catch { /* schon weg */ }
  }
}

/**
 * Lesen-Aendern-Schreiben unter einer Sperrdatei. Synchron und kurz: haelt die Sperre nur fuer
 * eine Aenderung. Die Sperre traegt Prozess und Kennung; uebernommen wird sie nur, wenn sie aelter
 * als 30 s ist UND ihr Prozess nicht mehr lebt, freigegeben nur die eigene (Codex-Review #1432).
 * @param {string} datei
 * @param {(daten: object) => any} aendern  aendert `daten` und gibt das Ergebnis zurueck
 */
export function mitSperre(datei, aendern) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const sperre = `${datei}.lock`;
  const kennung = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const bis = Date.now() + SPERRE_WARTEN_MS;
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(sperre, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, kennung, am: new Date().toISOString() }));
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      if (raeumeVerwaisteSperre(sperre)) continue;
      if (Date.now() > bis) throw new LieferbelegFehler('Die Belegablage ist gerade gesperrt (ein anderer Vorgang schreibt) – bitte gleich noch einmal versuchen.');
      warte(50);
    }
  }
  try {
    const daten = leseBelege(datei);
    const ergebnis = aendern(daten);
    schreibe(datei, daten);
    return ergebnis;
  } finally {
    fs.closeSync(fd);
    if (leseSperre(sperre)?.kennung === kennung) { try { fs.unlinkSync(sperre); } catch { /* schon weg */ } }
  }
}

/** Fuer den Postfach-Lauf: welche Mails kennen wir schon, nach welchen Absendern soll er suchen, seit wann? */
export function bekannt({ privatDir, domains = [], dienstleister = [] } = {}) {
  const d = leseBelege(lieferbelegePfad(privatDir));
  const letzter = d.laeufe.filter(l => l.vollstaendig).at(-1) || null;
  const bekannteDomains = new Set([...domains, ...Object.values(d.belege).map(b => b.domain).filter(Boolean)]);
  for (const [domain, e] of Object.entries(d.absender)) if (e?.art === 'kein_shop') bekannteDomains.delete(domain);
  // Ein Dienstleister schreibt fuer viele Firmen: seine Domain ist nie "bekannter Lieferant" (auch nicht gelernt aus Belegen).
  for (const dom of [...bekannteDomains]) if (istDienstleisterDomain(dom, dienstleister)) bekannteDomains.delete(dom);
  return {
    // Zurueckgestellte (unbekannter Absender) bietet der Lauf erneut an, solange sie im Suchzeitraum liegen.
    mailIds: [...new Set([...Object.keys(d.belege), ...Object.entries(d.geprueft).filter(([, g]) => g?.grund !== GRUND_UNBEKANNT).map(([id]) => id)])].sort(),
    domains: [...bekannteDomains].sort(),
    dienstleister,
    letzterLauf: letzter?.am || null,
  };
}

const QUELLEN = ['label', 'lieferant', 'stichwort'];
/** Grund fuer Mails aus der Stichwortsuche von (noch) unbekannten Absendern - sie werden erneut geprueft. */
export const GRUND_UNBEKANNT = 'Absender ist kein bekannter Lieferant';
/** Mail eines Rechnungs-Dienstleisters ohne Kennzeichen eines unserer Lieferanten (z. B. fuer eine andere Firma). */
export const GRUND_DIENSTLEISTER = 'Dienstleister-Mail ohne Merkmal eines Lieferanten';

/** Gehoert die Domain (oder eine Oberdomain) zu den bekannten? "versand.lieferant-a.example" -> ja. */
function domainBekannt(domain, bekannte) {
  if (!domain) return false;
  for (const d of bekannte) if (domain === d || domain.endsWith(`.${d}`)) return true;
  return false;
}
const kurz = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Mails des Postfach-Laufs uebernehmen. Jede Mail einmal (mailId); was kein Beleg ist, merkt
 * sich `geprueft`. Eine Mail aus der Stichwortsuche (z. B. "storniert" im Posteingang) wird nur
 * uebernommen, wenn ihr Absender schon als Lieferant bekannt ist - sonst koennte die Stornomail
 * eines Kunden als Lieferantenstorno erscheinen.
 *
 * @param {object[]} mails  [{ id, threadId, von, datum, betreff, text, anhaenge, quelle, viewUrl }]
 * @param {object} opt
 * @param {string[]} [opt.lieferantenDomains]  Domains aus den Stammdaten
 * @param {{domain: string, lieferant: string, kennzeichen: string[]}[]} [opt.dienstleister]  Rechnungs-Dienstleister (dienstleisterRegeln):
 *   Mails dieser Domains zaehlen nur mit Kennzeichen, die Domain wird nie als Lieferant gelernt
 * @param {object} [opt.lauf]  { bereiche: string[], vollstaendig: boolean } - was der Lauf gelesen hat
 */
export function uebernehmen(mails, { privatDir, jetzt = new Date(), lieferantenDomains = [], dienstleister = [], lauf = {} } = {}) {
  const datei = lieferbelegePfad(privatDir);
  return mitSperre(datei, (d) => {
    const ergebnis = { neu: [], uebersprungen: [] };
    const bekannteDomains = new Set([...lieferantenDomains, ...Object.values(d.belege).map(b => b.domain).filter(Boolean)]);
    for (const dom of [...bekannteDomains]) if (istDienstleisterDomain(dom, dienstleister)) bekannteDomains.delete(dom);
    const merke = (id, grund) => { d.geprueft[id] = { am: jetzt.toISOString(), grund }; ergebnis.uebersprungen.push({ mailId: id, grund }); };
    const liste = Array.isArray(mails) ? mails : [];
    for (const m of liste) {
      const id = kurz(m?.id, 100);
      if (!id) { ergebnis.uebersprungen.push({ mailId: null, grund: 'Mail ohne ID' }); continue; }
      // Zurueckgestellt (unbekannter Absender): erneut pruefen - vielleicht kennen wir ihn inzwischen.
      if (d.belege[id] || (d.geprueft[id] && d.geprueft[id].grund !== GRUND_UNBEKANNT)) continue;
      const domain = domainVon(m.von);
      const quelle = QUELLEN.includes(m.quelle) ? m.quelle : 'stichwort';
      const anhaenge = (Array.isArray(m.anhaenge) ? m.anhaenge : []).map(a => kurz(a, 160)).filter(Boolean).slice(0, 10);
      const mail = { von: m.von, betreff: m.betreff, text: m.text, anhaenge };
      // GLS-Meldungen sind kein Beleg eines Lieferanten: eigene Ablage je Sendungsnummer (lib/gls-meldung.mjs).
      if (istGlsMail(m.von)) {
        const g = glsMeldung(mail);
        if (g) { d.gls = d.gls || {}; merkeMeldung(d.gls, g, { id, datum: Number.isFinite(Date.parse(m.datum)) ? new Date(m.datum).toISOString() : jetzt.toISOString() }); }
        merke(id, g ? `GLS-Meldung: ${g.status}` : 'GLS-Mail ohne Sendungsstand');
        continue;
      }
      const { art, grund } = klassifiziere(mail);
      if (!ARTEN.includes(art)) { merke(id, grund); continue; }
      // Rechnungs-Dienstleister: nur mit Kennzeichen eines Lieferanten (Kundennummer, Markenname), sonst fremde Firma.
      const dlDomain = istDienstleisterDomain(domain, dienstleister);
      const dlRegel = dlDomain ? dienstleisterRegel(mail, dienstleister) : null;
      if (dlDomain && !dlRegel) { merke(id, GRUND_DIENSTLEISTER); continue; }
      if (!dlRegel && quelle === 'stichwort' && !domainBekannt(domain, bekannteDomains)) { merke(id, GRUND_UNBEKANNT); continue; }
      delete d.geprueft[id];
      const datum = Number.isFinite(Date.parse(m.datum)) ? new Date(m.datum).toISOString() : jetzt.toISOString();
      d.belege[id] = {
        id, threadId: kurz(m.threadId, 100) || null, datum, von: kurz(m.von, 200), domain,
        betreff: kurz(m.betreff, 300), auszug: kurz(aktuellerTeil(m.text), 400), anhaenge, quelle,
        art, artGrund: grund, refs: referenzen(mail),
        viewUrl: /^https:\/\/mail\.google\.com\//.test(String(m.viewUrl || '')) ? String(m.viewUrl).slice(0, 500) : null,
        aufgenommenAm: jetzt.toISOString(), entscheidung: null, erledigt: null,
        ...(dlRegel ? { dienstleisterLieferant: dlRegel.lieferant } : {}),
      };
      // Nur der neue Teil der Mail, nie ein zitierter Verlauf. Beides sind Hinweise (lib/belegvermerke.mjs):
      // der Liefertermin laut AB wird im Dialog "AB pruefen" vorgeschlagen, die Sendungsnummer vorerst nur gezaehlt.
      const neuerText = aktuellerTeil(m.text);
      const lieferung = art === 'ab' ? abAngabenAusText(neuerText, datum) : null;
      if (lieferung?.liefertermin) d.belege[id].liefertermin = lieferung.liefertermin;
      if (lieferung?.angaben) d.belege[id].lieferangaben = lieferung.angaben;
      const sendung = ['lieferschein', 'avis'].includes(art) ? sendungAusText(`${kurz(m.betreff, 300)}\n${neuerText}`) : null;
      if (sendung) d.belege[id].sendung = sendung;
      if (domain && !dlDomain) bekannteDomains.add(domain);
      ergebnis.neu.push({ mailId: id, art });
    }
    // Aelteste Pruefvermerke zuerst weg - die Mails sind dann ohnehin aus dem Suchzeitraum.
    const geprueft = Object.entries(d.geprueft);
    if (geprueft.length > GEPRUEFT_MAX) d.geprueft = Object.fromEntries(geprueft.sort((a, b) => String(a[1].am).localeCompare(String(b[1].am))).slice(-GEPRUEFT_MAX));
    d.laeufe.push({
      am: jetzt.toISOString(), gelesen: liste.length, neu: ergebnis.neu.length, uebersprungen: ergebnis.uebersprungen.length,
      bereiche: (Array.isArray(lauf.bereiche) ? lauf.bereiche : []).map(b => kurz(b, 40)).slice(0, 10),
      vollstaendig: lauf.vollstaendig !== false,
    });
    d.laeufe = d.laeufe.slice(-LAEUFE_MAX);
    return ergebnis;
  });
}

export const AKTIONEN = Object.freeze(['zuordnen', 'ablehnen', 'kein_shop', 'loesen', 'erledigt', 'wieder_offen', 'absender_kein_shop', 'absender_zuruecksetzen']);

/**
 * Entscheidung aus dem Dashboard. Person kommt aus der Sitzung, nie aus dem Koerper.
 * @param {{aktion: string, mailId?: string, orderIds?: string[], domain?: string, notiz?: string}} p
 * @param {{person: string, jetzt?: Date, gueltigeOrderIds?: Set<string>, gueltigeLieferanten?: Set<string>,
 *   lieferantenJeAuftrag?: Map<string, string[]>, absenderLieferant?: (beleg: object) => string|null}} opt
 *   lieferantenJeAuftrag/absenderLieferant: ein gewaehlter Lieferant muss in jeder Bestellung
 *   Ware haben; ist der Absender unbekannt und hat eine Bestellung mehrere, muss einer gewaehlt sein.
 */
export function entscheide(datei, p = {}, { person, jetzt = new Date(), gueltigeOrderIds = null, gueltigeLieferanten = null, lieferantenJeAuftrag = null, absenderLieferant = null } = {}) {
  if (!person) throw new LieferbelegFehler('Person fehlt');
  const aktion = String(p.aktion || '');
  if (!AKTIONEN.includes(aktion)) throw new LieferbelegFehler(`Unbekannte Aktion „${kurz(aktion, 40)}“`);
  const am = jetzt.toISOString();
  return mitSperre(datei, (d) => {
    if (aktion.startsWith('absender_')) {
      const domain = String(p.domain || '').trim().toLowerCase();
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new LieferbelegFehler('Absender-Domain fehlt oder ist ungültig');
      if (aktion === 'absender_kein_shop') d.absender[domain] = { art: 'kein_shop', von: person, am };
      else delete d.absender[domain];
      return { domain, absender: d.absender[domain] || null };
    }
    const b = d.belege[String(p.mailId || '')];
    if (!b) throw new LieferbelegFehler('Beleg nicht gefunden');
    const notiz = kurz(p.notiz, 300) || null;
    if (aktion === 'zuordnen') {
      const ids = [...new Set((Array.isArray(p.orderIds) ? p.orderIds : []).map(String).filter(Boolean))].slice(0, 10);
      if (!ids.length) throw new LieferbelegFehler('Keine Bestellung gewählt');
      if (gueltigeOrderIds && ids.some(id => !gueltigeOrderIds.has(id))) throw new LieferbelegFehler('Bestellung nicht gefunden');
      // Von welchem Lieferanten? Nur noetig, wenn der Absender unbekannt ist und die Bestellung mehrere hat.
      const lieferant = p.lieferant ? String(p.lieferant).slice(0, 40) : null;
      if (lieferant && gueltigeLieferanten && !gueltigeLieferanten.has(lieferant)) throw new LieferbelegFehler('Lieferant nicht gefunden');
      if (lieferantenJeAuftrag) {
        // Sonst haengt der Beleg an keiner Zeile im Abgleich - ein Storno waere unsichtbar (Codex-Nachpruefung #1432).
        if (lieferant && ids.some(id => !(lieferantenJeAuftrag.get(id) || []).includes(lieferant))) throw new LieferbelegFehler('Dieser Lieferant liefert für die gewählte Bestellung nichts – bitte den richtigen wählen.');
        if (!lieferant && absenderLieferant && !absenderLieferant(b) && ids.some(id => (lieferantenJeAuftrag.get(id) || []).length > 1)) throw new LieferbelegFehler('Bitte wählen, von welchem Lieferanten der Beleg ist – die Bestellung hat Ware von mehreren.');
      }
      b.entscheidung = { art: 'zugeordnet', orderIds: ids, ...(lieferant ? { lieferant } : {}), von: person, am, vorher: b.entscheidung || null };
    } else if (aktion === 'ablehnen') {
      // "Passt nicht": diese Vorschlaege nicht wieder anbieten, die Mail bleibt offen.
      const ids = [...new Set((Array.isArray(p.orderIds) ? p.orderIds : []).map(String).filter(Boolean))].slice(0, 10);
      const schon = b.entscheidung?.art === 'abgelehnt' ? b.entscheidung.orderIds || [] : [];
      b.entscheidung = { art: 'abgelehnt', orderIds: [...new Set([...schon, ...ids])], von: person, am };
    } else if (aktion === 'kein_shop') b.entscheidung = { art: 'kein_shop', von: person, am, notiz };
    else if (aktion === 'loesen') b.entscheidung = null;
    // Mit orderId: nur fuer diese Bestellung quittiert (Sammelbeleg ueber mehrere Auftraege).
    else if (aktion === 'erledigt' && p.orderId) b.quittiert = { ...(b.quittiert || {}), [String(p.orderId).slice(0, 100)]: { am, von: person, notiz } };
    else if (aktion === 'erledigt') b.erledigt = { am, von: person, notiz };
    else if (aktion === 'wieder_offen') { b.erledigt = null; b.quittiert = null; }
    return { beleg: b };
  });
}

// ---------------------------------------------------------------- Lieferort aus dem Lieferschein-PDF

/** So lange zurueck wird der Lieferort nachgetragen - aelter zeigt die Ansicht Laden ohnehin nicht. */
export { LIEFERORT_TAGE };
export const LIEFERORTE = Object.freeze(['laden', 'kettler', 'kunde', 'abholung', 'unklar']);

/** Der Laden steht im Impressum; die Stammdaten gehen vor, wenn dort eine Lieferanschrift hinterlegt ist. */
const LADEN_ANSCHRIFT = Object.freeze({ plz: '16515', strasse: 'Saarlandstraße' });
const nurBuchstaben = s => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-zäöü0-9]/g, '');
/** Steht diese Anschrift im Kopf? Postleitzahl plus Anfang der Strasse ("Musterstr." = "Musterstraße"). */
function anschriftImKopf(kopf, a) {
  const plz = String(a?.plz ?? '').trim();
  const strasse = nurBuchstaben(a?.strasse).slice(0, 8);
  return Boolean(plz && strasse.length >= 5 && new RegExp(`(?<!\\d)${plz}(?!\\d)`).test(kopf) && nurBuchstaben(kopf).includes(strasse));
}

/**
 * Wohin ging die Ware laut digitalem Lieferschein (Format von Lieferant A, an 31 echten Belegen geprueft)?
 * Der Anschriftblock oben ist die Lieferadresse; "Kundenadresse:" weiter unten ist immer unsere eigene und
 * zaehlt nicht. Bei "Lieferung: Abholung" steht oben eine beliebige Druckadresse (auch die des Endkunden) -
 * deshalb geht Abholung vor. Der Schein wird bei der Uebergabe mit Unterschrift erzeugt: die Ware ist dann da.
 * Raten gibt es nicht: was nicht eindeutig ist, ist "unklar"; ein anderes Format ist null (kein solcher Schein).
 * @param {string} text  Text des PDF
 * @param {{ laden?: {plz, strasse}, kettler?: {plz, strasse} }} anschriften  aus den privaten Stammdaten
 * @returns {'laden'|'kettler'|'kunde'|'abholung'|'unklar'|null}
 */
export function lieferortAusText(text, { laden: ladenRoh, kettler } = {}) {
  const laden = ladenRoh?.plz ? ladenRoh : LADEN_ANSCHRIFT;
  const t = String(text ?? '');
  if (!/L\s?I\s?E\s?F\s?E\s?R\s?S\s?C\s?H\s?E\s?I\s?N/.test(t) || !/Tour\s*:/.test(t)) return null;
  if (/Lieferung\s*:\s*Abholung/i.test(t)) return 'abholung';
  const kopf = t.split(/Ihre Auftragsnummer|Versandliste|^\s*-{10,}|Lieferung\s*:|Kundenadresse/m)[0];
  const imLaden = anschriftImKopf(kopf, laden);
  const beimKettler = anschriftImKopf(kopf, kettler);
  if (imLaden !== beimKettler) return imLaden ? 'laden' : 'kettler';
  // Ohne hinterlegten Kettler laesst sich "Kunde" nicht von "Kettler" trennen.
  if (imLaden || !kettler?.plz) return 'unklar';
  return /(?<!\d)\d{5}(?!\d)\s+\p{Lu}/u.test(kopf) ? 'kunde' : 'unklar';
}

/**
 * PLZ und Strasse mit Hausnummer aus dem Anschriftblock des Lieferscheins (linke Spalte), in Vergleichsform - fuer den
 * Vergleich mit der Lieferadresse der Bestellung (w-568). Nur eindeutig: genau eine PLZ-Zeile, die Strasse direkt darueber;
 * eine Telefonzeile an dieser Stelle ist keine Strasse. Was fehlt, ist null.
 * @returns {{plz: string|null, strasse: string|null}}
 */
export function lieferanschriftAusText(text) {
  const links = String(text ?? '').split(/Ihre Auftragsnummer|Versandliste|^\s*-{10,}|Lieferung\s*:|Kundenadresse/m)[0].split('\n').map(z => z.trim().split(/\s{2,}/)[0]).filter(Boolean);
  const treffer = links.map((z, i) => ({ i, plz: /^(?:DE?[ -]\s?)?(\d{5})\s+\p{Lu}/u.exec(z)?.[1] })).filter(x => x.plz);
  if (treffer.length !== 1) return { plz: null, strasse: null };
  const zeile = links[treffer[0].i - 1] || '';
  const istStrasse = /^\D{3,}\d{1,4}\s?[a-z]?(?:\s?[-/+]\s?\d{1,4}\s?[a-z]?)?$/i.test(zeile) && !/^(?:tel|fax|mobil|handy)\b/i.test(zeile);
  return { plz: treffer[0].plz, strasse: istStrasse ? adressKern(zeile) : null };
}

/** Lieferscheine mit PDF aus den letzten LIEFERORT_TAGE Tagen, deren Lieferort noch niemand gelesen hat. */
export function lieferorteOffen({ privatDir, jetzt = new Date() } = {}) {
  const ab = jetzt.getTime() - LIEFERORT_TAGE * 86400000;
  return Object.values(leseBelege(lieferbelegePfad(privatDir)).belege)
    .filter(b => b.art === 'lieferschein' && b.lieferort === undefined && Date.parse(b.datum) >= ab && (b.anhaenge || []).some(a => /\.pdf$/i.test(a)))
    .map(b => ({ id: b.id, von: b.von }));
}

/** Gelesene Lieferorte ablegen: { <mailId>: 'kunde' | { ort: 'kunde', plz, strasse } | … | null } - nie Name oder Belegtext. null = anderes Format, wird nicht erneut geholt. */
export function lieferorteSetzen(orte, { privatDir, jetzt = new Date() } = {}) {
  return mitSperre(lieferbelegePfad(privatDir), (d) => {
    let n = 0;
    for (const [id, roh] of Object.entries(orte || {})) {
      const ort = roh?.ort ?? (typeof roh === 'object' ? null : roh);
      if (!d.belege[id] || (ort !== null && !LIEFERORTE.includes(ort))) continue;
      d.belege[id].lieferort = ort === null ? null : { ort, am: jetzt.toISOString(),
        ...(ort === 'kunde' && /^\d{5}$/.test(String(roh.plz)) ? { plz: String(roh.plz) } : {}),
        ...(ort === 'kunde' && /^[a-z0-9]{4,60}$/.test(String(roh.strasse ?? '')) ? { strasse: roh.strasse } : {}) };
      n += 1;
    }
    return n;
  });
}

// ---------------------------------------------------------------- Einkaufspreise aus AB und Rechnung

/** Wie beim Lieferort: so weit reicht die Postfachsuche des Laufs zurueck (newer_than:10d). */
export const PREISE_TAGE = 7;
const PREISE_MAX = 60;
const ZAHL = String.raw`\d{1,3}(?:\.\d{3})*,\d+`;
const zahl = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
// Pos. Material-Nr. [Geb.fakt.] Menge ME = Menge VPME E-Preis Gesamtwert
const PREISZEILE = new RegExp(String.raw`^\d+ (\d{4}-\d{6}) (?:${ZAHL} )?(\d+(?:,\d+)?) ([A-Z]{2,4}) = ${ZAHL} [A-Z]{2,4} ${ZAHL} (${ZAHL})\*?$`);

/**
 * Positionen mit Einkaufspreis aus Auftragsbestaetigung oder Rechnung (Format von Lieferant C, an 12
 * echten Zeilen aus 9 Belegen geprueft). Der Einzelpreis gilt dort je Verpackungseinheit (kg, m²) -
 * verglichen wird deshalb der Gesamtwert der Zeile gegen die Menge in der Verkaufseinheit.
 * shortcut: nur dieses eine Beleglayout; andere Lieferanten liefern null, bis ihr Format hier steht.
 * @returns {null | Array<{artikel: string, menge: number, einheit: string, netto: number}>}  null = anderes Format
 */
export function preiseAusText(text) {
  const zeilen = String(text ?? '').split('\n').map(l => l.replace(/\s+/g, ' ').trim());
  if (!zeilen.some(l => /^Pos\. Material-Nr\./.test(l))) return null;
  return zeilen.map(l => PREISZEILE.exec(l)).filter(Boolean).slice(0, PREISE_MAX)
    .map(m => ({ artikel: m[1], menge: zahl(m[2]), einheit: m[3], netto: zahl(m[4]) }));
}

/** AB und Rechnungen mit PDF aus den letzten PREISE_TAGE Tagen, deren Preise noch niemand gelesen hat - neueste zuerst. */
export function preiseOffen({ privatDir, jetzt = new Date() } = {}) {
  const ab = jetzt.getTime() - PREISE_TAGE * 86400000;
  return Object.values(leseBelege(lieferbelegePfad(privatDir)).belege)
    .filter(b => ['ab', 'rechnung'].includes(b.art) && b.preise === undefined && Date.parse(b.datum) >= ab && (b.anhaenge || []).some(a => /\.pdf$/i.test(a)))
    .sort((a, b) => String(b.datum).localeCompare(String(a.datum)))
    .map(b => ({ id: b.id, von: b.von }));
}

/** Gelesene Preise ablegen: { <mailId>: [Positionen] }. Leer = kein lesbares Format, wird nicht erneut geholt. */
export function preiseSetzen(preise, { privatDir, jetzt = new Date() } = {}) {
  return mitSperre(lieferbelegePfad(privatDir), (d) => {
    let n = 0;
    for (const [id, positionen] of Object.entries(preise || {})) {
      if (!d.belege[id] || !Array.isArray(positionen)) continue;
      d.belege[id].preise = positionen.length ? { positionen, am: jetzt.toISOString() } : null;
      n += 1;
    }
    return n;
  });
}

// ---------------------------------------------------------------- Bestellnummer und Liefertermin aus dem Beleg-PDF

/**
 * Stand des PDF-Auslesens: 2 = auch Lieferziel, Sendungsnummer und Herstellerfelder fuer unsere Nummer (04.12.2026);
 * 3 = Kalenderwoche, Versand ab Werk oder Ankunft, Versandart und "Komm.: 1159" (05.12.2026).
 * Aeltere Eintraege werden im Zeitfenster einmal neu gelesen.
 */
export const PDF_VERSION = 3;
/**
 * So lange zurueck wird das PDF einer Auftragsbestaetigung noch gelesen. Laenger als bei Rechnung und Lieferschein
 * (PREISE_TAGE): die AB nennt den Termin fuer Ware, die oft erst Wochen spaeter kommt - eine AB, die beim ersten
 * Anlauf nicht gelesen wurde (Dienst stand, Postfach nicht erreichbar), darf nicht fuer immer ohne Termin bleiben
 * (05.12.2026: so blieb eine Bestellung 16 Tage ohne Liefertermin).
 */
export const AB_PDF_TAGE = 30;
/** Nach so vielen Versuchen ohne Fund im Postfach wird eine Mail nicht mehr geholt (geloescht, verschoben). */
export const PDF_VERSUCHE = 3;
/** So weit zurueck werden Sammelbelege noch fuer ihre Lieferschein-Bloecke nachgelesen. */
export const SAMMEL_TAGE = 30;

/**
 * AB, Rechnungen, Lieferscheine und Avis mit PDF, deren PDF noch nicht (oder nach altem Stand) gelesen ist - neueste zuerst.
 * @param {{tage?: number}} [opt]  tage: weiteres Fenster fuer Auftragsbestaetigungen (Nachhol-Lauf von Hand) statt
 *   AB_PDF_TAGE; alle anderen Arten bleiben bei PREISE_TAGE
 */
export function pdfAngabenOffen({ privatDir, jetzt = new Date(), tage = null } = {}) {
  const abTage = Number.isFinite(tage) && tage > 0 ? tage : AB_PDF_TAGE;
  const fenster = art => jetzt.getTime() - (art === 'ab' ? abTage : PREISE_TAGE) * 86400000;
  // Sammelbelege (mehrere Bestellnummern im PDF) werden bis SAMMEL_TAGE zurueck einmal fuer die Lieferschein-Bloecke gelesen.
  const sammelAb = jetzt.getTime() - SAMMEL_TAGE * 86400000;
  const sammelOffen = b => ['rechnung', 'lieferschein'].includes(b.art) && (b.refs?.pdfNummern?.length || 0) > 1 && b.pdf && b.pdf.bloecke === undefined && Date.parse(b.datum) >= sammelAb;
  return Object.values(leseBelege(lieferbelegePfad(privatDir)).belege)
    .filter(b => ['ab', 'rechnung', 'lieferschein', 'avis'].includes(b.art) && (b.pdf === undefined || (b.pdf.v || 1) < PDF_VERSION || sammelOffen(b))
      && (b.pdfFehlt || 0) < PDF_VERSUCHE && (Date.parse(b.datum) >= fenster(b.art) || sammelOffen(b)) && (b.anhaenge || []).some(a => /\.pdf$/i.test(a)))
    .sort((a, b) => String(b.datum).localeCompare(String(a.datum)))
    .map(b => ({ id: b.id, von: b.von, art: b.art, datum: b.datum }));
}

/**
 * Gelesene Angaben ablegen: { <mailId>: { nummern: ['#1041'], liefertermin: 'JJJJ-MM-TT'|null, angaben: {…}|null } }.
 * Gespeichert werden nur die Bestellnummern (refs.pdfNummern), bei einer AB Termin und Lieferangaben und der Vermerk
 * "gelesen" (pdf.am) - nie der PDF-Text. Jede Mail wird so nur einmal geholt.
 * Der Termin aus dem Mailtext geht vor; ein Termin, der schon aus dem PDF kam (pdf.termin), wird beim erneuten Lesen ersetzt.
 * `{ nichtGefunden: true }` zaehlt nur den Fehlversuch (pdfFehlt) - die Mail bleibt bis PDF_VERSUCHE offen.
 */
export function pdfAngabenSetzen(angaben, { privatDir, jetzt = new Date() } = {}) {
  return mitSperre(lieferbelegePfad(privatDir), (d) => {
    const n = { gelesen: 0, mitNummer: 0, mitTermin: 0 };
    for (const [id, a] of Object.entries(angaben || {})) {
      const b = d.belege[id];
      if (!b || !a || typeof a !== 'object') continue;
      if (a.nichtGefunden === true) { b.pdfFehlt = (b.pdfFehlt || 0) + 1; n.nichtGefunden = (n.nichtGefunden || 0) + 1; continue; }
      const nummern = (Array.isArray(a.nummern) ? a.nummern : []).filter(x => /^#\d{4,6}$/.test(String(x))).slice(0, 20);
      // teil: das PDF nennt eine Teilrechnung/Teillieferung - stoppt die Automatik (lib/belegvermerke.mjs, teilHinweis).
      // unlesbar: kein Text im PDF (Scan, Lesefehler) - "keine Teilmenge" ist dann nicht belegt, das stille Abhaken wartet.
      // anKunde: Lieferziel laut Versand-/Lieferanschrift im PDF (true = Kunde, false = wir; fehlt = nicht erkennbar).
      const sendung = typeof a.sendung?.nummer === 'string' && /^[A-Z0-9]{10,30}$/i.test(a.sendung.nummer) ? { nummer: a.sendung.nummer, dienst: typeof a.sendung.dienst === 'string' ? a.sendung.dienst.slice(0, 20) : null } : null;
      const terminWarAusPdf = b.pdf?.termin === true;
      // Was der Mailtext selbst zur Lieferung sagte, bleibt erhalten und wird fuer ein spaeteres Neulesen gemerkt;
      // Angaben aus einem frueheren PDF-Lesen (ab Version 3) gelten dagegen nicht weiter.
      const ausMail = b.art === 'ab' ? saubereAngaben((b.pdf?.v || 0) >= 3 ? b.pdf.mail : b.lieferangaben) : null;
      b.pdf = { am: jetzt.toISOString(), v: PDF_VERSION, ...(a.teil === true ? { teil: true } : {}), ...(a.unlesbar === true ? { unlesbar: true } : {}),
        ...(typeof a.anKunde === 'boolean' ? { anKunde: a.anKunde } : {}), ...(sendung ? { sendung } : {}),
        // Postleitzahlen des Anschriftfelds: die Direktbuchung vergleicht sie mit der Lieferadresse der Bestellung.
        ...(Array.isArray(a.lieferPlz) && a.lieferPlz.length ? { lieferPlz: a.lieferPlz.filter(x => /^\d{5}$/.test(String(x))).slice(0, 4) } : {}),
        ...(ausMail ? { mail: ausMail } : {}),
        // Lieferschein-Bloecke einer Sammelrechnung (22.12.2026, lib/sammelbeleg.mjs): [] = gelesen, aber kein erkanntes Layout.
        ...(Array.isArray(a.bloecke) ? { bloecke: saubereBloecke(a.bloecke) } : {}),
        // Seitenmasse aus AB/Lieferschein fuer die Pruefung auf dem Kettler-Weg (Issue #2927): nur Zahlen und Referenz.
        ...(saubereMasse(a.masse).length ? { masse: saubereMasse(a.masse) } : {}) };
      delete b.pdfFehlt;
      n.gelesen += 1;
      if (nummern.length) { b.refs = { ...(b.refs || {}), pdfNummern: nummern }; n.mitNummer += 1; }
      if (b.pdf.anKunde === true) n.anKunde = (n.anKunde || 0) + 1;
      if (b.art !== 'ab') continue;
      const tag = /^\d{4}-\d{2}-\d{2}$/.test(String(a.liefertermin || '')) ? a.liefertermin : null;
      if (terminWarAusPdf && !tag) delete b.liefertermin;
      if (tag && (!b.liefertermin || terminWarAusPdf)) { b.liefertermin = tag; b.pdf.termin = true; n.mitTermin += 1; }
      // Woche, Art und Wortlaut gehoeren zu dem Tag, zu dem sie gelesen wurden; nennt die Mail einen anderen, bleibt nur der Rest.
      const roh = saubereAngaben(a.angaben);
      const vomPdf = roh && !(tag && b.liefertermin === tag) ? saubereAngaben({ versandart: roh.versandart, hinweise: roh.hinweise, offen: roh.offen }) : roh;
      // Wessen Termin gilt, dessen Angaben gehen vor; die andere Quelle ergaenzt nur, was dort fehlt.
      const [vorn, hinten] = b.pdf.termin === true ? [vomPdf, ausMail] : [ausMail, vomPdf];
      const zusammen = saubereAngaben({ ...hinten, ...vorn, hinweise: [...(vorn?.hinweise || []), ...(hinten?.hinweise || [])] });
      if (zusammen) b.lieferangaben = zusammen;
      else delete b.lieferangaben;
    }
    return n;
  });
}
