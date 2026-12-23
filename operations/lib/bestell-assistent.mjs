/**
 * Bestell-Assistent des KI-Sekretaers (Inhaber 2026-12-06: "Es sind Bestellungen angekommen. Der Sekretaer
 * soll das sehen, mich fragen, wie er es bestellen soll, Vorschlaege geben und dann bestellen").
 *
 * Ablauf:
 *   1. Der Dashboard-Dienst ermittelt alle 5 Minuten je bezahlter, noch nicht bestellter Warenposition einen
 *      Vorschlag (`vorschlaege` mit `kontext`): empfohlener Weg mit Begruendung, bis zu 2 Alternativen, fertige
 *      Bestellmail aus der vorhandenen `bestellmail()` (keine zweite Mail-Logik).
 *   2. Der Sekretaer fragt per Telegram (`telegramText`); der Inhaber antwortet "B3 ja", "B3 2", "B3 selbst" ...
 *      (`erkenneBefehl`). Der Telegram-Prozess schreibt NUR die Entscheidung (`merkeEntscheidung`).
 *   3. Der Dashboard-Dienst (einziger Schreiber von auftragsstatus.json) sendet im Minutentakt (`bestellLauf`)
 *      genau das, was der Inhaber mit "ja" bestaetigt hat - und nur, wenn der Vorschlag sich seitdem nicht
 *      geaendert hat. Danach meldet er das Ergebnis (`rueckmeldungen`).
 *
 * Sicherheit (Vorbild: muster-bestellautomatik.mjs):
 *   - Ohne $TP_PRIVAT_DIR/sekretaer/bestell-assistent.json mit aktiv:true wird NIE gesendet.
 *   - Ohne ausdrueckliches "ja" zu genau diesem Vorschlag (Fingerabdruck wie bestellvorbereitung) wird NIE gesendet.
 *   - Vor SMTP wird der Versuch im Journal reserviert (Position gesperrt); eine Prozesssperre schuetzt parallele
 *     Laeufe; "unklar" wird nie erneut gesendet; Bestelldaten muessen hoechstens 20 Minuten alt sein.
 *   - Nicht automatisierbare Faelle (Portal/Telefon, Stammdaten fehlen, Einkauf ungeklaert) sind `nurHinweis`.
 *   - Telegram bekommt nie Kundennamen, Anschriften, Telefonnummern oder Preise.
 *
 * Dateien (alle $TP_PRIVAT_DIR/sekretaer/, Modus 600, atomar, kaputt = Fehler, nie still leer):
 *   bestell-assistent.json      { aktiv, bccBis, bccAn?, ab?, maxAlterTage? }  Schalter, von Hand
 *   bestellvorschlaege.json     Vorschlaege samt stabiler Kurznummer B<n>     (Schreiber: Dashboard-Dienst)
 *   bestell-entscheidungen.json Entscheidungen des Inhabers                    (Schreiber: Telegram-Prozess)
 *   bestell-journal.json        Sendungen, verarbeitete Entscheidungen, "ruht" (Schreiber: Dashboard-Dienst)
 *   bestell-rueckmeldungen.json Ergebnistexte fuer den Sekretaer-Bericht       (Schreiber: Dashboard-Dienst)
 *   bestell-gemeldet.json       welche Vorschlaege der Sekretaer schon gemeldet hat (Schreiber: Sekretaer)
 */

import crypto, { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bestellmail, stammdatenFuer, wegVorschlag, LieferantenFehler } from './lieferanten.mjs';
import { wirdGekettelt } from './kettelpuffer.mjs';
import { vorbereitungStand } from './bestellvorbereitung.mjs';
import { positionKey, auftragsstatusPfad, leseAlle, schreibeAlle, setzeStatusPositionen } from './auftragsstatus.mjs';
import { istBezahlt } from './einkauf-offen.mjs';
import { istLagerware } from '../../docs/ai-dashboard/lib/lieferweg.mjs';
import { lesePostfach, postfachPfad } from './nachfass-versand.mjs';
import { leseTreffer, postfachBefund, grundAusTreffern, pruefePostfach } from './bestell-postfachabgleich.mjs';
import { sendeMail, adresse } from './smtp.mjs';
import { verlaufVerschieben, MAX_VERLAEUFE_JE_AUFRUF } from './imap-label.mjs';

/**
 * Inhaber 07.12.2026 („Mail in den passenden Ordner verschieben“): der ganze Verlauf der gesendeten Bestellmail
 * bekommt die Ablage und verlaesst den Posteingang (umkehrbar). Liefert { gesetzt } wie frueher labelSetzen.
 */
export async function bestellVerlaufAblegen(zugang, ids, label, { verschieben = verlaufVerschieben } = {}) {
  // Je Nachricht ein Aufruf: ein Fehler bei einer haelt die anderen nicht auf und verwirft keinen Teilerfolg (Codex #2726).
  const gesetzt = [];
  for (const id of ids.slice(0, MAX_VERLAEUFE_JE_AUFRUF)) {
    try {
      const r = await verschieben(zugang, { nachrichten: [id] }, label);
      if (r.verschoben.length) gesetzt.push(id);
    } catch { /* beim naechsten Abgleich erneut */ }
  }
  return { gesetzt };
}
import { mitNurLesen } from './imap-lesen.mjs';
import { UNGEKLAERT } from './umrechnung.mjs';
import { GEGENPRUEFEN, leseLexikon, gegenstueck, gegenstueckText } from './gegenstueck.mjs';

export class BestellAssistentFehler extends Error {}

const ACTOR = 'Bestell-Assistent';
const UEBERNAHME = 'bestellassistent';
const NUMMER_RE = /^#?\d{3,8}$/;
/** So alt darf der Bestellexport beim Senden hoechstens sein (wie die Musterautomatik). */
export const FRISCHE_MIN = 20;
/** So alt darf die Vorschlagsdatei sein, damit Antworten per Telegram noch angenommen werden. */
export const VORSCHLAG_MAX_MIN = 30;
/** Eine Entscheidung gilt hoechstens so lange; danach muss der Inhaber neu bestaetigen. */
export const ENTSCHEIDUNG_MAX_STUNDEN = 48;
export const MAX_ALTER_TAGE_STANDARD = 21;
const MIN = 60_000;
const STUNDE = 3_600_000;
const TAG = 86_400_000;

export const bestellPfade = privat => {
  const d = path.join(privat, 'sekretaer');
  return {
    konfig: path.join(d, 'bestell-assistent.json'),
    vorschlaege: path.join(d, 'bestellvorschlaege.json'),
    entscheidungen: path.join(d, 'bestell-entscheidungen.json'),
    journal: path.join(d, 'bestell-journal.json'),
    rueckmeldungen: path.join(d, 'bestell-rueckmeldungen.json'),
    gemeldet: path.join(d, 'bestell-gemeldet.json'),
    lauf: path.join(d, 'bestell-lauf.lock'),
  };
};

// ---------------------------------------------------------------- Ablage

function lesen(file, leer, pruefe = null) {
  let roh;
  try { roh = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return leer;
    throw new BestellAssistentFehler(`${path.basename(file)} nicht lesbar: ${e?.code || e?.message}`);
  }
  let wert;
  try { wert = JSON.parse(roh); } catch {
    throw new BestellAssistentFehler(`${path.basename(file)} ist beschädigt (kein gültiges JSON) – bitte prüfen, nichts überschrieben.`);
  }
  if (!wert || typeof wert !== 'object' || Array.isArray(wert) || (pruefe && !pruefe(wert))) {
    throw new BestellAssistentFehler(`${path.basename(file)} hat einen ungültigen Aufbau – bitte prüfen, nichts überschrieben.`);
  }
  return wert;
}

function schreiben(file, wert) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(wert, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const iso = v => (Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
const istObjekt = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const klar = v => (v === undefined || v === null || v === UNGEKLAERT || String(v).trim() === '' || v === '–' ? null : v);

/**
 * Schalter. Fehlt die Datei oder steht aktiv nicht auf true: nur vorschlagen. Ist sie defekt, gilt der Assistent
 * als aus (`fehler` nennt den Grund) - nie als an.
 */
export function leseKonfig(privat) {
  try {
    const k = lesen(bestellPfade(privat).konfig, { aktiv: false });
    if (k.aktiv !== true) return { aktiv: false, bccBis: null, bccAn: null, ab: null, maxAlterTage: MAX_ALTER_TAGE_STANDARD };
    const bccBis = k.bccBis == null ? null : (Number.isFinite(Date.parse(k.bccBis)) ? (/^\d{4}-\d{2}-\d{2}$/.test(k.bccBis) ? Date.parse(`${k.bccBis}T23:59:59Z`) : Date.parse(k.bccBis)) : NaN);
    if (Number.isNaN(bccBis)) throw new BestellAssistentFehler('bestell-assistent.json: bccBis ist kein Datum.');
    if (k.bccAn != null && !adresse(k.bccAn)) throw new BestellAssistentFehler('bestell-assistent.json: bccAn ist keine Mailadresse.');
    if (k.ab != null && !Number.isFinite(Date.parse(k.ab))) throw new BestellAssistentFehler('bestell-assistent.json: ab ist kein Datum.');
    const tage = k.maxAlterTage == null ? MAX_ALTER_TAGE_STANDARD : Number(k.maxAlterTage);
    if (!(tage >= 1 && tage <= 365)) throw new BestellAssistentFehler('bestell-assistent.json: maxAlterTage muss zwischen 1 und 365 liegen.');
    return { aktiv: true, bccBis, bccAn: k.bccAn ? adresse(k.bccAn) : null, ab: k.ab ? Date.parse(k.ab) : null, maxAlterTage: tage };
  } catch (e) {
    if (e instanceof BestellAssistentFehler) return { aktiv: false, fehler: e.message, bccBis: null, bccAn: null, ab: null, maxAlterTage: MAX_ALTER_TAGE_STANDARD };
    throw e;
  }
}

/** Vorschlagsdatei oder null (fehlt). */
export function leseVorschlagsDatei(privat) {
  const d = lesen(bestellPfade(privat).vorschlaege, null, v => Array.isArray(v.vorschlaege) && istObjekt(v.nummern));
  return d;
}

export const leseJournal = privat => lesen(bestellPfade(privat).journal, { version: 1, sendungen: [], verarbeitet: {}, ruht: {} }, v =>
  Array.isArray(v.sendungen) && istObjekt(v.verarbeitet) && istObjekt(v.ruht)
  && v.sendungen.every(s => s && typeof s.id === 'string' && Array.isArray(s.positionen) && ['sendet', 'gesendet', 'vermerkt', 'unklar'].includes(s.status)));
const leseEntscheidungen = privat => lesen(bestellPfade(privat).entscheidungen, { version: 1, entscheidungen: [] }, v =>
  Array.isArray(v.entscheidungen) && v.entscheidungen.every(e => e && typeof e.id === 'string' && typeof e.schluessel === 'string'));
const leseRueckDatei = privat => lesen(bestellPfade(privat).rueckmeldungen, { version: 1, eintraege: [] }, v => Array.isArray(v.eintraege));
const leseGemeldetDatei = privat => lesen(bestellPfade(privat).gemeldet, { version: 1, gemeldet: {} }, v => istObjekt(v.gemeldet));

// ---------------------------------------------------------------- Vorschlaege berechnen

const sortiere = ids => [...ids].map(String).sort();
const hash = text => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
/** Fingerabdruck der noch offenen Positionen: aendert sie sich, gilt "ruht" nicht mehr. */
const positionenStand = positionen => hash(JSON.stringify(sortiere(positionen.map(p => `${p.orderId}::${p.lineItemId}`))));

function massVon(ausfuehrung) {
  const z = (Array.isArray(ausfuehrung) ? ausfuehrung : []).find(t => /^(Fertig|Zuschnitt)maß:/.test(t));
  return z ? z.replace(/^[^:]+:\s*/, '').slice(0, 40) : null;
}
function einfassungVon(ausfuehrung) {
  const z = (Array.isArray(ausfuehrung) ? ausfuehrung : []).find(t => /^(Einfassung|Kante|Ketteln):/i.test(t));
  return z ? z.replace(/^[^:]+:\s*/, '').slice(0, 60) : null;
}
const herstellerKurz = h => { const t = klar(h); return t ? String(t).split(',')[0].trim().slice(0, 40) : null; };
const slimRoh = p => ({
  orderId: p.orderId ?? null, lineItemId: p.lineItemId ?? null, titel: klar(p.titel), farbe: klar(p.farbe),
  menge: klar(p.bestellmenge?.menge), einheit: klar(p.bestellmenge?.einheit), artikelnummer: klar(p.grosshaendlerId), mass: massVon(p.ausfuehrung),
  // Nur fuer die Anzeige (Sekretaer/Telegram), nie Teil eines Fingerabdrucks.
  sku: klar(p.sku), hersteller: herstellerKurz(p.einkauf?.hersteller), einfassung: einfassungVon(p.ausfuehrung),
});
const slimMail = p => ({
  orderId: p.orderId ?? null, lineItemId: p.lineItemId ?? null, titel: klar(p.titel), farbe: klar(p.farbe),
  menge: klar(p.menge), einheit: klar(p.einheit), artikelnummer: klar(p.artikelnummer), mass: massVon(p.ausfuehrung),
});

const WEG_LABEL = Object.freeze({
  kunde: 'direkt an den Kunden', baustelle: 'direkt auf die Baustelle', laden: 'an den Laden',
  kettler: 'an den Kettler', abholung: 'Abholung beim Lieferanten (für den Kettler)',
});
const mailWeg = m => (m.lieferziel === 'kettler' && m.abholort ? 'abholung' : m.lieferziel);
const ZIELE = Object.freeze(['laden', 'kunde', 'kettler']);

function grundHinweisFuer(mails, fragen) {
  const g = [];
  if (fragen.length) g.push('Wer kettelt (Lieferant oder Kettler), ist noch zu entscheiden');
  for (const m of mails) {
    for (const f of m.fehlt) g.push(`${f.titel || 'Position'}: ${f.gruende.join(', ')}`);
    if (m.stammdatenFehlt?.length) g.push(`Stammdaten fehlen (${m.stammdatenFehlt.join(', ')})`);
    if (m.positionen.length && m.weg && m.weg !== 'mail') g.push(`Bestellweg ${m.weg === 'portal' ? 'Portal' : 'Telefon'}: bitte selbst bestellen`);
    if (m.positionen.length && !adresse(m.an)) g.push('Mailadresse des Lieferanten fehlt');
  }
  return [...new Set(g)];
}

function mailsGueltig(mails) {
  return mails.length > 0 && mails.every(m => m.positionen.length && !m.fehlt.length && !m.stammdatenFehlt?.length && m.weg === 'mail' && adresse(m.an) && m.text && m.betreff);
}

const standVon = (mails, lieferant, ziel, orderId) => vorbereitungStand({ mails }, { lieferant, art: 'ware', ziel: ziel || '', auftrag: String(orderId) });

function bauOption(nr, ziel, mails, lieferant, orderId, grund) {
  const wege = mails.map(mailWeg);
  const weg = wege.length === 1 ? wege[0] : 'gemischt';
  return {
    nr, ziel: ziel || null, weg,
    label: [...new Set(wege)].map(w => WEG_LABEL[w] || w).join(' + ') + (wege.length > 1 ? ' (gekettelte Maßteppiche zum Kettler, Rest wie üblich)' : ''),
    grund,
    stand: standVon(mails, lieferant, ziel, orderId),
    mails: mails.map(m => ({
      an: m.an, betreff: m.betreff, text: m.text, lieferziel: m.lieferziel, abholort: m.abholort ?? null, weg: mailWeg(m),
      stand: vorbereitungStand({ mails: [m] }, { lieferant, art: 'ware', ziel: ziel || '', auftrag: String(orderId) }),
      positionen: m.positionen.map(slimMail),
      // Kettler-Weg: Bestellmass je Position fuer den Vermerk nach dem Versand (Issue #2927).
      ...(m.bestellmasse && Object.keys(m.bestellmasse).length ? { bestellmasse: m.bestellmasse } : {}),
    })),
  };
}

const GRUND_WV = Object.freeze({
  kettler: 'Maßteppich mit Einfassung: Regel „zum Kettler“',
  hersteller: 'Standardweg: Lieferant liefert direkt an den Kunden',
  uns: 'Standardweg: Ware kommt zu uns in den Laden',
});

/**
 * Vorschlaege einer Bestellung, je Lieferant einer. Nur lesend; ohne Nummer (die vergibt `vorschlaege`).
 * @returns {object[]}
 */
function vorschlaegeFuerAuftrag(a, k, { jetzt, journal, konfig, postfach = null }) {
  const statusAlle = k.statusAlle || {};
  const gruppen = (k.modell.gruppen || [])
    .map(g => ({ ...g, positionen: (g.positionen || []).filter(p => String(p.orderId) === String(a.id) && p.restposten !== true && !p.istMuster && !p.eigenleistung && !p.wartetAufAntwort) }))
    .filter(g => g.positionen.length);
  if (!gruppen.length) return [];
  const eingeschraenkt = { ...k.modell, auftraege: [a], testauftraege: [], gruppen, musterGruppen: [] };
  const versucht = new Map();
  for (const s of journal.sendungen) for (const p of s.positionen) versucht.set(positionKey(s.orderId, p.lineItemId), s.status);
  const aus = [];
  for (const lieferant of [...new Set(gruppen.map(g => g.lieferant))].sort()) {
    const roh = gruppen.filter(g => g.lieferant === lieferant).flatMap(g => g.positionen);
    const offen = roh.filter(p => !statusAlle[positionKey(p.orderId, p.lineItemId)]?.status);
    const lager = offen.filter(p => istLagerware(p, statusAlle[positionKey(p.orderId, p.lineItemId)]));
    const zuBestellen = offen.filter(p => !lager.includes(p));
    if (!zuBestellen.length) continue;
    const st = stammdatenFuer(k.stammdaten, lieferant);
    const basis = {
      schluessel: `${a.name}|${lieferant}`, bestellnummer: a.name, orderId: a.id, lieferant, lieferantName: st.name || `Lieferant ${lieferant}`,
      datum: iso(a.datum), positionen: zuBestellen.map(slimRoh), lagerAusgenommen: lager.length,
      positionenStand: positionenStand(zuBestellen), hinweise: [],
    };
    const nurHinweis = grund => aus.push({ ...basis, nurHinweis: true, grundHinweis: grund, optionen: [] });
    // Schon per Mail versucht: nie erneut vorschlagen (gesendet wird vermerkt, unklar braucht einen Menschen).
    const stati = zuBestellen.map(p => versucht.get(positionKey(p.orderId, p.lineItemId))).filter(Boolean);
    if (stati.length) {
      if (stati.every(s => s === 'gesendet' || s === 'vermerkt')) continue;
      nurHinweis('Mailversand schon versucht, Ausgang unklar – bitte im Postfach prüfen. Ich sende nicht erneut.');
      continue;
    }
    if (a.bezahlt !== 'PAID') { nurHinweis('Zahlung teilweise erstattet – bitte selbst prüfen, was noch zu bestellen ist'); continue; }
    const inArbeit = zuBestellen.find(p => { const e = statusAlle[positionKey(p.orderId, p.lineItemId)]; return e && (e.uebernahme || e.beschaffung || e.zurueckGesetztAm); });
    if (inArbeit) { nurHinweis('Wird schon bearbeitet (übernommen oder beim Lieferanten angefragt) – bitte im Einkauf nachsehen'); continue; }
    const rufe = ziel => bestellmail({ modell: eingeschraenkt, lieferant, art: 'ware', ziel, statusAlle, stammdaten: k.stammdaten, jetzt });
    let standard;
    try { standard = rufe(null); } catch (e) {
      if (e instanceof LieferantenFehler) { nurHinweis(`Bestellung nicht vorbereitbar: ${e.message}`); continue; }
      throw e;
    }
    const mails = standard.mails.filter(m => m.positionen.length || m.fehlt.length);
    if (!mails.length && !standard.kettelwege.length) continue;
    const gruende = grundHinweisFuer(mails, standard.kettelwege);
    if (gruende.length || !mailsGueltig(mails)) { nurHinweis(gruende.join('; ') || 'Bestellung nicht automatisch vorbereitbar'); continue; }
    // Sekretaer-Regel: vor jedem Vorschlag ins Postfach. Schon eine Bestellmail an den Lieferanten oder seine
    // Auftragsbestaetigung zu dieser Nummer? Dann nur Hinweis. Ohne frisches Ergebnis: nicht raten, nichts bestellbar.
    const pf = postfachBefund(postfach, a.name, lieferant, jetzt);
    if (!pf.geprueft) { nurHinweis('Postfach noch nicht auf schon gesendete Bestellungen geprüft – bitte kurz warten (nächste Prüfung in wenigen Minuten)'); continue; }
    if (pf.treffer.length) { nurHinweis(grundAusTreffern(pf.treffer)); continue; }
    const wv = wegVorschlag(zuBestellen[0], k.stammdaten);
    const route = mails[0].route;
    const grund1 = mails.length > 1 ? 'gekettelte Maßteppiche gehen zum Kettler, der Rest wie üblich'
      : GRUND_WV[wv] || (mails[0].lieferziel === 'baustelle' ? 'Stammroute: Lieferung auf die Baustelle' : route === 'SUPPLIER_DIRECT' ? 'Stammroute: Lieferant liefert direkt an den Kunden' : 'Standardweg dieses Lieferanten');
    const optionen = [bauOption(1, null, mails, lieferant, a.id, grund1)];
    // Alternativen: nur ein einheitliches Ziel fuer die ganze Bestellung, nur wo es Direktversand nicht festlegt.
    if (mails.some(m => m.zielWaehlbar)) {
      const sollIds = sortiere(mails.flatMap(m => m.positionen.map(p => p.lineItemId))).join(',');
      for (const ziel of ZIELE) {
        if (optionen.length >= 3) break;
        let alt;
        try { alt = rufe(ziel).mails.filter(m => m.positionen.length || m.fehlt.length); } catch (e) { if (e instanceof LieferantenFehler) continue; throw e; }
        if (!mailsGueltig(alt)) continue;
        // Kettelt der Lieferant nicht selbst (Stammdaten ware.kettelnMoeglich, Inhaber 06.12.: bei A und C immer ueber
        // unseren Kettler), gibt es fuer gekettelte Ware keine Alternative, in der er sie gekettelt liefern soll.
        if (!st.ware.kettelnMoeglich && alt.some(m => m.lieferziel !== 'kettler' && m.positionen.some(p => wirdGekettelt(p.ausfuehrung)))) continue;
        if (sortiere(alt.flatMap(m => m.positionen.map(p => p.lineItemId))).join(',') !== sollIds) continue;
        const o = bauOption(optionen.length + 1, ziel, alt, lieferant, a.id, `Alternative: Ziel „${WEG_LABEL[mailWeg(alt[0])]}“ statt Standardweg`);
        const inhalt = ms => ms.map(m => [m.an, m.betreff, m.text].join('\u0001')).join('\u0002');
        if (optionen.some(x => x.weg === o.weg || inhalt(x.mails) === inhalt(o.mails))) continue;
        optionen.push(o);
      }
    }
    const hinweise = [...new Set(mails.flatMap(m => m.hinweise || []))];
    aus.push({ ...basis, nurHinweis: false, grundHinweis: null, hinweise, optionen });
  }
  return aus;
}

/** Bezahlt, offen, echt und nicht zu alt: nur solche Bestellungen werden vorgeschlagen (und im Postfach gesucht). */
function kommtInFrage(a, jetzt, konfig) {
  if (!a.offen || a.storniert || a.testbestellung || !NUMMER_RE.test(String(a.name ?? ''))) return false;
  if (!istBezahlt(a)) return false;
  const t = Date.parse(a.datum);
  return Number.isFinite(t) && !(jetzt.getTime() - t > (konfig.maxAlterTage ?? MAX_ALTER_TAGE_STANDARD) * TAG || (konfig.ab && t < konfig.ab));
}

/**
 * Postfach-Abgleich fuer alle Bestellungen, die gerade als Vorschlag in Frage kommen (Takt im Dashboard-Dienst,
 * alle 10 Minuten): sucht nur lesend im Postfach und schreibt sekretaer/bestell-postfachtreffer.json.
 * Eigene Mails des Assistenten (Message-IDs im Journal) zaehlen nicht als Fremdbestellung.
 */
export async function postfachAbgleich({ privat, kontext, jetzt = new Date(), ...optionen } = {}) {
  const k = typeof kontext === 'function' ? kontext() : kontext;
  if (!k?.modell || !k.exportGueltig) throw new BestellAssistentFehler('Bestelldaten nicht auswertbar – Postfach nicht abgeglichen.');
  const konfig = leseKonfig(privat);
  const nummern = (k.modell.auftraege || []).filter(a => kommtInFrage(a, jetzt, konfig)).map(a => String(a.name));
  const eigeneIds = leseJournal(privat).sendungen.map(s => s.messageId).filter(Boolean);
  const { etikett, idSuchen, ...rest } = optionen;
  const r = await pruefePostfach({ privat, nummern, stammdaten: k.stammdaten, eigeneIds, jetzt, ...rest });
  // Inhaber 07.12.: Wer „B3 selbst“ sagt, dessen Bestellung hakt der Dienst ab, sobald die Mail im Postfach steht.
  const selbst = await selbstBestelltAbhaken({ privat, jetzt, etikett, idSuchen, zugangLesen: rest.zugangLesen });
  return { ...r, selbstAbgehakt: selbst.abgehakt };
}

/** Gmail-Label (wie in list_labels) fuer die von uns gesendete Bestellmail. Eingehende Mails werden nie gelabelt. */
export const LABEL_BESTELLUNG = '04 Bestellungen';

/**
 * „selbst“-Vorschlaege (ruhen) weiter beobachten: steht im frischen Postfach-Ergebnis eine von uns GESENDETE Bestellmail
 * an den Lieferanten zur Nummer, werden die noch ohne Status gebliebenen Positionen als „bestellt“ vermerkt
 * (genau einmal je Vorschlag, `abgehaktAm` im Journal) und die gesendete Mail bekommt das Label „04 Bestellungen“
 * (eingehende Mails des Lieferanten haken nie ab und werden nie gelabelt, nur ein Hinweis)
 * (nur Label setzen, nie verschieben oder loeschen; Gmail-Label-Weg wie bei den Muster-Absagen). Schlaegt das
 * Label fehl, bleibt es als `etikettOffen` im Journal und wird beim naechsten Abgleich erneut versucht.
 * Nur im Dashboard-Dienst (einziger Schreiber von auftragsstatus.json).
 */
export async function selbstBestelltAbhaken({ privat, jetzt = new Date(), etikett = bestellVerlaufAblegen, idSuchen = gmailIdsSuchen, zugangLesen = () => lesePostfach(postfachPfad(privat)) } = {}) {
  const pf = bestellPfade(privat);
  const ergebnis = await mitSperre(pf.lauf, async () => {
    const journal = leseJournal(privat);
    const statusFile = auftragsstatusPfad(privat);
    const daten = leseTreffer(privat);
    const liste = leseVorschlagsDatei(privat)?.vorschlaege ?? [];
    let abgehakt = 0;
    for (const v of liste) {
      const r = journal.ruht[v.schluessel];
      if (r?.art !== 'selbst' || r.abgehaktAm || r.positionenStand !== positionenStand(v.positionen || [])) continue;
      const befund = postfachBefund(daten, v.bestellnummer, v.lieferant, jetzt);
      if (!befund.geprueft || !befund.treffer.length) continue;
      // Nur eine von UNS gesendete Bestellmail an den Lieferanten hakt ab. Eingehende Mails des Lieferanten (AB, Absage,
      // Rueckfrage - die Texterkennung ist nie sicher genug) erzeugen nur einen Hinweis (einmal), nichts wird abgehakt.
      const gueltig = befund.treffer.filter(t => t.art === 'gesendet');
      if (!gueltig.length) {
        if (!r.hinweisAm) {
          fuegeRueckmeldung(privat, { nr: v.nr ?? null, bestellnummer: v.bestellnummer ?? null, art: 'selbst-hinweis',
            text: `${v.kennung} ${v.bestellnummer} selbst: Mail vom Lieferanten gefunden – bitte prüfen und im Control Center abhaken` }, jetzt);
          r.hinweisAm = jetzt.toISOString();
          schreiben(pf.journal, journal);
        }
        continue;
      }
      const alle = leseAlle(statusFile);
      const frei = (v.positionen || []).filter(p => !alle[positionKey(v.orderId, p.lineItemId)]?.status);
      const erste = [...gueltig].sort((a, b) => Date.parse(a.am) - Date.parse(b.am))[0];
      if (frei.length) {
        const tag = new Date(erste.am).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
        setzeStatusPositionen(statusFile, frei.map(p => ({
          orderId: v.orderId, lineItemId: p.lineItemId, status: 'bestellt', actor: ACTOR, jetzt, ueber: null, abholort: null,
          notiz: `Selbst bestellt, im Postfach gefunden (Mail vom ${tag}) – ${v.kennung}`,
        })));
        fuegeRueckmeldung(privat, { nr: v.nr ?? null, bestellnummer: v.bestellnummer ?? null, art: 'selbst-abgehakt',
          text: `${v.kennung} ${v.bestellnummer} selbst bestellt – im Postfach gefunden, abgehakt` }, jetzt);
        abgehakt += 1;
      }
      r.abgehaktAm = jetzt.toISOString();
      // Auch ohne Gmail-ID vormerken (ID-Abruf kann einmal scheitern): dann ueber die Message-ID nachholen.
      r.etikettOffen = gueltig.filter(t => t.id || t.mid).map(t => ({ id: t.id ?? null, mid: t.mid ?? null, label: LABEL_BESTELLUNG }));
      schreiben(pf.journal, journal);
    }
    return { abgehakt };
  });
  if (ergebnis.status === 'laeuft') return { abgehakt: 0 };
  await etikettenNachholen({ privat, etikett, idSuchen, zugangLesen });
  return ergebnis;
}

/** Gmail-IDs zu Message-IDs (nur lesend): { <message-id>: <gmail-id> }. */
async function gmailIdsSuchen(zugang, mids) {
  const aus = {};
  await mitNurLesen(zugang, async s => {
    for (const mid of mids) {
      const uids = await s.suche(`rfc822msgid:${String(mid).replace(/^<|>$/g, '')}`);
      if (uids.length === 1) { const d = await s.daten(uids); if (d[0]?.id) aus[mid] = d[0].id; }
    }
  });
  return aus;
}

/**
 * Offene Labels (Journal `etikettOffen`) setzen. Fehlt die Gmail-ID, wird sie ueber die Message-ID nachgeholt.
 * Nur wirklich gesetzte Labels verlassen die Warteschlange; alles andere wird beim naechsten Abgleich erneut versucht.
 */
async function etikettenNachholen({ privat, etikett, idSuchen, zugangLesen }) {
  const pf = bestellPfade(privat);
  const j0 = leseJournal(privat);
  const offen = [
    ...Object.values(j0.ruht).flatMap(r => r?.etikettOffen || []),
    // Vom Assistenten selbst gesendete Bestellmails: Verlauf ablegen (die Bcc-Kopie landet sonst im Posteingang).
    ...j0.sendungen.filter(x => x.ablageOffen && x.messageId).map(x => ({ id: null, mid: x.messageId, label: LABEL_BESTELLUNG })),
  ];
  if (!offen.length) return;
  const zug = zugangLesen();
  if (!zug?.zugang) return;
  const schluessel = e => e.mid || e.id;
  const idVon = {};
  const ohneId = [...new Set(offen.filter(e => !e.id && e.mid).map(e => e.mid))];
  if (ohneId.length) { try { Object.assign(idVon, await idSuchen(zug.zugang, ohneId)); } catch { /* spaeter erneut */ } }
  const erledigt = new Set();
  for (const label of new Set(offen.map(e => e.label))) {
    const gruppe = offen.filter(e => e.label === label).map(e => ({ k: schluessel(e), id: e.id || idVon[e.mid] })).filter(x => x.id);
    if (!gruppe.length) continue;
    // Nur was wirklich gesetzt wurde, verlaesst die Warteschlange; `fehlt` (nicht gefunden) wird erneut versucht.
    try { const r = await etikett(zug.zugang, [...new Set(gruppe.map(x => x.id))], label); const ok = new Set(r?.gesetzt || []); for (const x of gruppe) if (ok.has(x.id)) erledigt.add(`${label}|${x.k}`); } catch { /* spaeter erneut */ }
  }
  await mitSperre(pf.lauf, async () => {
    const journal = leseJournal(privat);
    for (const x of journal.sendungen) if (x.ablageOffen && erledigt.has(`${LABEL_BESTELLUNG}|${x.messageId}`)) delete x.ablageOffen;
    for (const r of Object.values(journal.ruht)) {
      if (!r?.etikettOffen) continue;
      r.etikettOffen = r.etikettOffen.filter(e => !erledigt.has(`${e.label}|${schluessel(e)}`)).map(e => (!e.id && idVon[e.mid] ? { ...e, id: idVon[e.mid] } : e));
    }
    schreiben(pf.journal, journal);
  });
}

/** Alle Vorschlaege der aktuellen Bestelldaten (ohne Kurznummer). Nur bezahlte, offene, echte Warenbestellungen. */
export function berechneVorschlaege({ kontext, jetzt = new Date(), konfig = { maxAlterTage: MAX_ALTER_TAGE_STANDARD, ab: null }, journal = { sendungen: [] }, postfach = null } = {}) {
  const k = typeof kontext === 'function' ? kontext() : kontext;
  if (!k?.modell || !k.exportGueltig) throw new BestellAssistentFehler('Bestelldaten nicht auswertbar – keine neuen Vorschläge.');
  const vorschlaege = [];
  let zuAlt = 0;
  for (const a of k.modell.auftraege || []) {
    if (!kommtInFrage(a, jetzt, konfig)) { if (a.offen && !a.storniert && !a.testbestellung && NUMMER_RE.test(String(a.name ?? '')) && istBezahlt(a)) zuAlt += 1; continue; }
    vorschlaege.push(...vorschlaegeFuerAuftrag(a, k, { jetzt, journal, konfig, postfach }));
  }
  return { vorschlaege, zuAlt };
}

/**
 * Vorschlaege.
 *  - MIT `kontext` (nur der Dashboard-Dienst): rechnet neu, vergibt stabile Kurznummern B<n> (je Bestellung und
 *    Lieferant, nicht je Lauf), schreibt bestellvorschlaege.json und liefert die Liste.
 *  - OHNE `kontext` (Telegram-Prozess, Sekretaer, Freigabe-Liste): liest nur die gespeicherte Datei; [] wenn es sie nicht gibt.
 * Jeder Vorschlag: { nr, kennung:'B3', schluessel, bestellnummer, orderId, lieferant, lieferantName, datum, positionen[],
 *   nurHinweis, grundHinweis, optionen[{nr, ziel, weg, label, grund, stand, mails[]}], hinweise[], lagerAusgenommen,
 *   ruht: null|{art:'selbst'|'spaeter', seit, bis?} }
 * @returns {object[]}
 */
export function vorschlaege({ privat, jetzt = new Date(), kontext = null } = {}) {
  if (!privat) throw new BestellAssistentFehler('privat (Privatordner) ist Pflicht');
  const p = bestellPfade(privat);
  if (!kontext) return leseVorschlagsDatei(privat)?.vorschlaege ?? [];
  const alt = leseVorschlagsDatei(privat) ?? { naechsteNr: 1, nummern: {} };
  const journal = leseJournal(privat);
  const konfig = leseKonfig(privat);
  const { vorschlaege: roh, zuAlt } = berechneVorschlaege({ kontext, jetzt, konfig, journal, postfach: leseTreffer(privat) });
  const nummern = { ...alt.nummern };
  let naechste = Number.isInteger(alt.naechsteNr) && alt.naechsteNr > 0 ? alt.naechsteNr : 1;
  // Inhaber 06.12.: Ware von Lieferant C ist meist teurer als bei A - vor dem Bestellen dort gegenpruefen.
  let lexikon;
  const abgleichFuer = v => {
    const ziel = GEGENPRUEFEN[v.lieferant];
    if (!ziel) return {};
    if (lexikon === undefined) lexikon = leseLexikon(privat);
    const zielName = stammdatenFuer(kontext.stammdaten, ziel)?.name || `Lieferant ${ziel}`;
    return { abgleich: (v.positionen || []).slice(0, 3).map(p => gegenstueckText(gegenstueck(p, lexikon, ziel), zielName)) };
  };
  const liste = roh.map(v => {
    if (!nummern[v.schluessel]) nummern[v.schluessel] = { n: naechste++, am: jetzt.toISOString() };
    nummern[v.schluessel].zuletzt = jetzt.toISOString();
    const n = nummern[v.schluessel].n;
    const r = journal.ruht[v.schluessel];
    let ruht = null;
    if (r?.art === 'selbst' && r.positionenStand === v.positionenStand) ruht = { art: 'selbst', seit: r.seit };
    else if (r?.art === 'spaeter' && Date.parse(r.bis) > jetzt.getTime()) ruht = { art: 'spaeter', seit: r.seit, bis: r.bis };
    return { nr: n, kennung: `B${n}`, ...v, ruht, ...abgleichFuer(v) };
  });
  // Nummern vergessener Vorgaenge nach 120 Tagen aufraeumen; die fortlaufende Zahl kehrt nie zurueck.
  for (const [key, e] of Object.entries(nummern)) if (!liste.some(v => v.schluessel === key) && jetzt.getTime() - Date.parse(e.zuletzt || e.am) > 120 * TAG) delete nummern[key];
  schreiben(p.vorschlaege, { version: 1, erzeugtAm: jetzt.toISOString(), naechsteNr: naechste, nummern, zuAlt, vorschlaege: liste });
  return liste;
}

// ---------------------------------------------------------------- Telegram-Text

const kurz = (t, n) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
function positionsText(positionen) {
  const teile = positionen.slice(0, 2).map(p => kurz([p.menge != null ? `${p.menge}${p.einheit ? ` ${p.einheit}` : ''}` : null, p.titel, p.farbe, p.mass].filter(Boolean).join(' '), 70));
  return teile.join(' + ') + (positionen.length > 2 ? ` + ${positionen.length - 2} weitere` : '');
}

/**
 * Kompakter Text fuer Telegram, je Bestellung 2 bis 4 Zeilen. Nie Kundennamen, Anschriften, Telefonnummern oder Preise.
 * @param {object[]} liste Vorschlaege (Ergebnis von `vorschlaege`)
 * @param {{aktiv?: boolean}} [opt] aktiv:false haengt den Hinweis an, dass noch nichts automatisch bestellt wird
 * @returns {string} leer, wenn nichts zu melden ist
 */
export function telegramText(liste, { aktiv = true } = {}) {
  const sichtbar = (liste || []).filter(v => !v.ruht);
  if (!sichtbar.length) return '';
  const zeilen = [`Bestellungen warten (${sichtbar.length}):`];
  for (const v of sichtbar) {
    zeilen.push(`${v.kennung} · ${v.bestellnummer} · ${v.positionen.length} Pos.: ${positionsText(v.positionen)}`);
    if (v.nurHinweis) { zeilen.push(`→ Bitte selbst bestellen (${v.lieferantName}): ${kurz(v.grundHinweis, 160)}`); continue; }
    const [o1, ...alt] = v.optionen;
    zeilen.push(`→ Vorschlag: ${v.lieferantName} ${o1.label} (${kurz(o1.grund, 90)}).`);
    if (alt.length) zeilen.push(`Alternativen: ${alt.map(o => `${o.nr}) ${o.label}`).join(' ')}`);
    if (v.lagerAusgenommen) zeilen.push(`Hinweis: ${v.lagerAusgenommen} Position(en) aus eigenem Lager, nicht dabei.`);
    if (v.hinweise?.length) zeilen.push(`Hinweis: ${kurz(v.hinweise[0], 110)}`);
  }
  zeilen.push('Antwort je Bestellung: „B3 ja“ (Vorschlag), „B3 2“ (Alternative), „B3 selbst“ (mache ich selbst), „B3 später“.');
  if (!aktiv) zeilen.push('Hinweis: Automatisches Bestellen ist noch ausgeschaltet. Ich merke mir nur „selbst“ und „später“.');
  return zeilen.join('\n');
}

// ---------------------------------------------------------------- Befehle erkennen

const ZAHLWOERTER = Object.freeze({
  eins: 1, zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwoelf: 12,
  dreizehn: 13, vierzehn: 14, fuenfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20,
});
const WOERTER_RE = Object.keys(ZAHLWOERTER).sort((a, b) => b.length - a.length).join('|');
// Kurznummern zaehlen fortlaufend und kehren nie zurueck: auch B1000 und mehr muessen erkannt werden.
const TOKEN_RE = new RegExp(`(?:^|\\s)(?:b|be|bee)\\s*(\\d{1,6}|${WOERTER_RE})(?=\\s|$)`, 'g');
const JA = new Set(['ja', 'jo', 'jawohl', 'ok', 'okay', 'passt', 'bestellen', 'gerne', 'gern', 'einverstanden', 'freigeben', 'freigabe', 'klar', 'yes', 'genau', 'mach', 'machs', 'los']);
const NEIN = new Set(['nein', 'selbst', 'nicht', 'abbrechen', 'stopp', 'stop']);
const SPAETER = new Set(['spaeter', 'morgen', 'warte', 'warten', 'nachher']);
/** „B3 raus“ (08.12.2026): der Inhaber hat im Postfach gesehen, dass eine unklare Bestellmail doch rausging. Nie ein Senden. */
const RAUS = new Set(['raus', 'rausgegangen', 'gesendet', 'verschickt']);
/** Woerter, die eine Frage, Bedingung oder Unsicherheit anzeigen: dann nie bestellen (Codex-Review #2690). */
const UNSICHER = new Set(['vielleicht', 'eventuell', 'evtl', 'kann', 'kannst', 'koennen', 'koennte', 'koenntest', 'soll', 'sollen', 'sollte', 'wenn', 'falls', 'ob', 'oder', 'wie', 'was', 'warum', 'wieso', 'wann', 'welche', 'welcher', 'welches', 'moeglich', 'unsicher', 'mal', 'erst']);
/** Fuellwoerter, die in einem Befehl stehen duerfen. Jedes andere Wort macht den Befehl unklar (Whitelist, Codex-Review #2690). */
const FUELL = new Set(['bitte', 'danke', 'dann', 'und', 'an', 'den', 'die', 'der', 'dem', 'zum', 'zur', 'in', 'bei', 'nach', 'ins', 'ich', 'wir', 'das', 'es', 'so', 'gleich', 'sofort', 'option', 'alternative', 'weg', 'variante', 'nr', 'nummer']);
/** Vorschau-Woerter: „B2 mail“ zeigt nur die Mail an und ist nie eine Freigabe. */
const MAIL = new Set(['mail', 'email', 'vorschau', 'zeig', 'zeige', 'zeigen', 'anzeigen']);
const WEGE = Object.freeze({ kunde: 'kunde', kunden: 'kunde', direkt: 'kunde', direktlieferung: 'kunde', laden: 'laden', uns: 'laden', filiale: 'laden', abholen: 'abholung', abholung: 'abholung', abhol: 'abholung', holen: 'abholung', kettler: 'kettler', kettelservice: 'kettler', kettel: 'kettler' });

const normalisiere = t => String(t ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Versteht Antworten wie „B3 ja“, „B3 2“, „B3 laden“, „B3 abholen“, „B3 kunde“, „B3 nein“/„B3 selbst“, „B3 später“,
 * auch mehrere in einer Nachricht („B3 ja B4 laden“) und gesprochen („B drei ja“).
 * @param {string} text
 * @param {{bekannt?: Iterable<number>|null}} [opt] bekannte Kurznummern; eine unbekannte Nummer mit Antwort wird `unklar`,
 *   eine unbekannte Nummer ohne erkennbare Antwort wird ignoriert (war vermutlich kein Befehl)
 * @returns {{erkannt: boolean, befehle: {nr:number, kennung:string, aktion:'ja'|'option'|'weg'|'selbst'|'spaeter'|'raus'|'mail', option?:number, weg?:string, text:string}[],
 *   unklar: {nr:number, kennung:string, text:string, grund:string}[]}}
 */
export function erkenneBefehl(text, { bekannt = null } = {}) {
  const roh = String(text ?? '');
  const t = normalisiere(text);
  const treffer = [...t.matchAll(TOKEN_RE)].map(m => ({ nr: /^\d/.test(m[1]) ? Number(m[1]) : ZAHLWOERTER[m[1]], von: m.index, bis: m.index + m[0].length }));
  const kenne = bekannt ? new Set([...bekannt].map(Number)) : null;
  const befehle = [], unklar = [];
  // Text vor der ersten Kurznummer („Nicht B3 bestellen“, „Falls lieferbar B3 …“) macht alle Befehle unklar.
  const vorspann = treffer.length ? t.slice(0, treffer[0].von).trim() : '';
  const vorspannUnklar = vorspann && vorspann.split(' ').some(w => !FUELL.has(w));
  treffer.forEach((m, i) => {
    const segment = t.slice(m.bis, i + 1 < treffer.length ? treffer[i + 1].von : t.length).trim();
    const woerter = segment ? segment.split(' ') : [];
    const kennung = `B${m.nr}`;
    const deutungen = new Map();
    const setze = (schluessel, wert) => deutungen.set(schluessel, wert);
    for (const w of woerter) {
      if (MAIL.has(w)) continue;
      if (NEIN.has(w)) setze('selbst', { aktion: 'selbst' });
      else if (SPAETER.has(w)) setze('spaeter', { aktion: 'spaeter' });
      else if (RAUS.has(w)) setze('raus', { aktion: 'raus' });
      else if (WEGE[w]) setze(`weg:${WEGE[w]}`, { aktion: 'weg', weg: WEGE[w] });
      else if (/^\d{1,2}$/.test(w)) setze(`option:${Number(w)}`, Number(w) === 1 ? { aktion: 'ja' } : { aktion: 'option', option: Number(w) });
      else if (ZAHLWOERTER[w] && ZAHLWOERTER[w] <= 9) setze(`option:${ZAHLWOERTER[w]}`, ZAHLWOERTER[w] === 1 ? { aktion: 'ja' } : { aktion: 'option', option: ZAHLWOERTER[w] });
      else if (JA.has(w)) setze('ja', { aktion: 'ja' });
    }
    // „mach ich selbst“: das schwache „mach“ zaehlt dann nicht als Ja.
    if (deutungen.has('selbst') && (woerter.includes('mach') || woerter.includes('machs') || woerter.includes('los')) && !woerter.some(w => ['ja', 'jo', 'jawohl', 'ok', 'okay', 'bestellen', 'yes'].includes(w))) deutungen.delete('ja');
    // „ja“ und „1“ sind dieselbe Antwort (Vorschlag).
    const eindeutig = new Map([...deutungen].map(([k, v]) => [v.aktion === 'ja' ? 'ja' : k, v]));
    const bekanntOk = !kenne || kenne.has(m.nr);
    // Frage oder Unsicherheit: nie als Freigabe werten, auch nicht „selbst“/„später“.
    const erlaubt = w => MAIL.has(w) || JA.has(w) || NEIN.has(w) || SPAETER.has(w) || RAUS.has(w) || WEGE[w] || FUELL.has(w) || /^\d{1,2}$/.test(w) || (ZAHLWOERTER[w] && ZAHLWOERTER[w] <= 9);
    if (bekanntOk && (vorspannUnklar || /\?/.test(roh) || woerter.some(w => UNSICHER.has(w) || !erlaubt(w)))) {
      unklar.push({ nr: m.nr, kennung, text: segment, grund: `Zu ${kennung} klingt das nach einer Frage oder Bedingung – ich bestelle nur auf ein klares „${kennung} ja“.` });
      return;
    }
    // Mail-Vorschau: nur Ziffern daneben erlaubt; jede Freigabe-/Weg-/Ruhe-Antwort in derselben Zeile macht es unklar.
    if (bekanntOk && woerter.some(w => MAIL.has(w))) {
      const zahlen = [...new Set(woerter.filter(w => /^\d{1,2}$/.test(w) || (ZAHLWOERTER[w] && ZAHLWOERTER[w] <= 9)).map(w => (ZAHLWOERTER[w] || Number(w))))];
      const fremd = woerter.some(w => JA.has(w) || NEIN.has(w) || SPAETER.has(w) || RAUS.has(w) || WEGE[w]);
      if (fremd || zahlen.length > 1) { unklar.push({ nr: m.nr, kennung, text: segment, grund: `Zu ${kennung} widersprechen sich die Wörter („${segment}“) – „${kennung} mail“ zeigt nur die Mail, bestellt wird nichts.` }); return; }
      befehle.push({ nr: m.nr, kennung, aktion: 'mail', option: zahlen[0] || 1, text: segment });
      return;
    }
    if (!bekanntOk) { if (eindeutig.size || woerter.some(w => MAIL.has(w))) unklar.push({ nr: m.nr, kennung, text: segment, grund: `Die Nummer ${kennung} kenne ich nicht.` }); return; }
    if (!eindeutig.size) { unklar.push({ nr: m.nr, kennung, text: segment, grund: `Zu ${kennung} habe ich keine Antwort verstanden.` }); return; }
    if (eindeutig.size > 1) { unklar.push({ nr: m.nr, kennung, text: segment, grund: `Zu ${kennung} widersprechen sich die Wörter („${segment}“).` }); return; }
    befehle.push({ nr: m.nr, kennung, ...[...eindeutig.values()][0], text: segment });
  });
  return { erkannt: treffer.length > 0, befehle, unklar };
}

// ---------------------------------------------------------------- Mail-Vorschau (nur lesen)

const VORSCHAU_MAX = 3500;
const ANSCHRIFT_PLATZHALTER = '   [Kundenanschrift – steht in der echten Mail]';
/** Kundendaten schwaerzen, weil die Vorschau per Telegram geht: Name hinter der Kommission, Anschriftsbloecke, Telefon. */
const ANSCHRIFT_KOPF = /Lieferanschrift|\ban (?:die Baustelle|unseren Kunden|unsere Kunden)\s*:\s*$/i;
export function schwaerzeMailText(text) {
  const zeilen = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const aus = [];
  for (let i = 0; i < zeilen.length; i++) {
    let z = zeilen[i];
    if (ANSCHRIFT_KOPF.test(z)) {
      // Kopfzeile bleibt (ohne Inhalt hinter dem Doppelpunkt), der Block bis zur naechsten Leerzeile entfaellt - eingerueckt oder nicht.
      aus.push(z.replace(/(Lieferanschrift\s*:)\s*\S.*$/i, '$1').replace(/\s+$/, ''));
      let n = 0;
      while (i + 1 < zeilen.length && zeilen[i + 1].trim() !== '') { i++; n++; }
      if (n || /Lieferanschrift\s*:\s*$/i.test(z)) aus.push(ANSCHRIFT_PLATZHALTER);
      continue;
    }
    if (/\bTel\./i.test(z)) continue;
    z = z.replace(/^(\s*Kommission:?\s*#?\w+)\b.*$/, '$1');
    aus.push(z);
  }
  return aus.join('\n');
}

/**
 * „B2 mail“: zeigt die vorbereitete Bestellmail (An, Betreff, Text) mit geschwaerzten Kundendaten.
 * Nur lesend: sendet nichts, schreibt weder Entscheidung noch Journal. Ist keine Freigabe.
 * @returns {{ok:boolean, text:string}}
 */
export function mailVorschau(privat, { nr, option = 1 } = {}) {
  const kennung = `B${nr}`;
  const datei = leseVorschlagsDatei(privat);
  const v = (datei?.vorschlaege || []).find(x => x.nr === Number(nr));
  if (!v) return { ok: false, text: `${kennung}: Diese Nummer kenne ich nicht (mehr). Es wurde nichts gesendet.` };
  if (v.ruht) return { ok: false, text: `${kennung}: Dieser Vorschlag ruht („${v.ruht.art === 'selbst' ? 'selbst' : 'später'}“), keine Mail vorbereitet.` };
  if (v.nurHinweis || !Array.isArray(v.optionen) || !v.optionen.length) return { ok: false, text: `${kennung}: Hier gibt es keine Mail vorzuschauen${v.grundHinweis ? ` (${String(v.grundHinweis).slice(0, 160)})` : ''}.` };
  const o = v.optionen.find(x => x.nr === Number(option));
  // „B2 ja“ wählt immer Option 1; jede andere Option wird mit ihrer Nummer bestellt („B2 2“).
  const antwort = o && o.nr === 1 ? `${kennung} ja` : `${kennung} ${o?.nr}`;
  if (!o) return { ok: false, text: `${kennung}: Option ${option} gibt es nicht (vorhanden: ${v.optionen.map(x => x.nr).join(', ')}).` };
  const mails = Array.isArray(o.mails) ? o.mails : [];
  if (!mails.length) return { ok: false, text: `${kennung}: Zu Option ${option} ist keine Mail vorbereitet.` };
  const teile = mails.map((m, i) => [
    mails.length > 1 ? `Mail ${i + 1} von ${mails.length}` : null,
    `An: ${m.an ?? ''}`, `Betreff: ${schwaerzeMailText(m.betreff)}`, '', schwaerzeMailText(m.text),
  ].filter(x => x !== null).join('\n'));
  let text = `${kennung} · Option ${o.nr} – so würde die Mail aussehen (Kundendaten ausgeblendet, es wurde nichts gesendet):\n\n${teile.join('\n\n———\n\n')}\n\nZum Bestellen: „${antwort}“.`;
  const gekuerzt = text.length > VORSCHAU_MAX;
  if (gekuerzt) text = `${text.slice(0, VORSCHAU_MAX - 60).trimEnd()}\n[… gekürzt]\n\nZum Bestellen: „${antwort}“.`;
  return { ok: true, text, schluessel: v.schluessel, stand: gekuerzt ? null : o.stand, nr: v.nr, befehl: antwort };
}

/**
 * Die per „B2 mail“ gezeigte Fassung zaehlt als gemeldet (07.12.2026: das Ja auf die Vorschau wurde abgelehnt, weil
 * nur das Buendel als Meldung galt). Nur genau diese Option, nur wenn die Vorschau ungekuerzt war; bestehende
 * Staende bleiben. Der Abholer ruft das erst NACH allen Befehlen einer Nachricht auf - ein „ja“ in derselben
 * Nachricht gilt nie fuer die eben erst gezeigte Fassung.
 */
export function vorschauGezeigt(privat, { schluessel, stand }, jetzt = new Date()) {
  if (!schluessel || !stand) return;
  const d = leseGemeldetDatei(privat);
  const alt = d.gemeldet[schluessel];
  const staende = typeof alt === 'string' || !alt ? [] : (alt.staende || []);
  d.gemeldet[schluessel] = { am: jetzt.toISOString(), staende: [...new Set([...staende, stand])] };
  schreiben(bestellPfade(privat).gemeldet, { version: 1, gemeldet: d.gemeldet });
}

// ---------------------------------------------------------------- Entscheidung merken (Telegram-Prozess)

/**
 * Schreibt NUR die Entscheidung nach bestell-entscheidungen.json (der Telegram-Prozess sendet nie und schreibt nie
 * auftragsstatus.json). Prueft gegen die gespeicherten Vorschlaege: Nummer bekannt, Vorschlag frisch, Weg vorhanden.
 * Eine neue Entscheidung zur selben Bestellung ersetzt die alte, noch nicht verarbeitete.
 * @param {string} privat
 * @param {{nr:number, aktion:string, option?:number, weg?:string}} befehl Element aus `erkenneBefehl(...).befehle`
 * @returns {{ok: boolean, text: string, entscheidung?: object}} text = Bestaetigung bzw. Grund der Ablehnung fuer den Inhaber
 */
export function merkeEntscheidung(privat, befehl, { jetzt = new Date(), von = 'telegram' } = {}) {
  const datei = leseVorschlagsDatei(privat);
  const kennung = `B${befehl?.nr}`;
  const offen = (datei?.vorschlaege || []).filter(v => !v.ruht || v.ruht.art === 'spaeter').map(v => v.kennung);
  const v = (datei?.vorschlaege || []).find(x => x.nr === befehl?.nr);
  if (!v) return { ok: false, text: `${kennung} kenne ich nicht${offen.length ? ` (offen: ${offen.join(', ')})` : ''}.` };
  const alter = jetzt.getTime() - Date.parse(datei.erzeugtAm);
  if (!(alter <= VORSCHLAG_MAX_MIN * MIN)) return { ok: false, text: `Mein Bestellstand ist zu alt (${Math.round(alter / MIN)} Minuten). ${kennung} bitte in ein paar Minuten noch einmal.` };
  const bestellen = ['ja', 'option', 'weg'].includes(befehl.aktion);
  if (befehl.aktion === 'raus' && !leseJournal(privat).sendungen.some(s => s.schluessel === v.schluessel && s.status === 'unklar')) {
    return { ok: false, text: `${kennung}: Zu dieser Bestellung ist kein unklarer Mailversand offen. „raus“ brauche ich nur, wenn ich „nicht sicher bestätigt“ gemeldet habe.` };
  }
  let option = null;
  if (bestellen) {
    if (v.nurHinweis) return { ok: false, text: `${kennung} kann ich nicht automatisch bestellen: ${kurz(v.grundHinweis, 200)} Bitte selbst bestellen („${kennung} selbst“, dann lasse ich es ruhen).` };
    if (befehl.aktion === 'ja') option = v.optionen[0];
    else if (befehl.aktion === 'option') option = v.optionen[befehl.option - 1];
    else option = v.optionen.find(o => o.weg === befehl.weg);
    if (!option) return { ok: false, text: `${kennung}: ${befehl.aktion === 'option' ? `Alternative ${befehl.option} gibt es nicht` : `Den Weg „${befehl.weg}“ gibt es hier nicht`}. Möglich: ${v.optionen.map(o => `${o.nr}) ${o.label}`).join(' ')}` };
    const gezeigt = leseGemeldetDatei(privat).gemeldet[v.schluessel];
    if (!gezeigt || typeof gezeigt === 'string' || !gezeigt.staende?.includes(option.stand)) {
      return { ok: false, ungezeigt: true, option: option.nr, text: `${kennung}: Der Vorschlag hat sich seit meiner Nachricht geändert (oder ich habe ihn noch nicht gezeigt). Nichts bestellt – die neue Fassung kommt mit der nächsten Meldung.` };
    }
    const konfig = leseKonfig(privat);
    if (!konfig.aktiv) return { ok: false, text: `Automatisches Bestellen ist noch ausgeschaltet${konfig.fehler ? ` (${konfig.fehler})` : ''}. ${kennung} bitte selbst bestellen.` };
  }
  const eintrag = {
    id: randomUUID(), nr: v.nr, kennung: v.kennung, schluessel: v.schluessel, bestellnummer: v.bestellnummer,
    aktion: bestellen ? 'ja' : befehl.aktion, option: option?.nr ?? null, optionStand: option?.stand ?? null,
    positionenStand: v.positionenStand, am: jetzt.toISOString(), von,
  };
  const alle = leseEntscheidungen(privat);
  const grenze = jetzt.getTime() - 14 * TAG;
  const journal = leseJournal(privat);
  const liste = alle.entscheidungen.filter(e => Date.parse(e.am) >= grenze && !(e.schluessel === v.schluessel && !journal.verarbeitet[e.id]));
  liste.push(eintrag);
  schreiben(bestellPfade(privat).entscheidungen, { version: 1, entscheidungen: liste.slice(-200) });
  const text = bestellen ? `${v.kennung} · ${v.bestellnummer}: ${v.lieferantName} ${option.label} – ich bestelle jetzt und melde das Ergebnis gleich (meist unter einer Minute).`
    : befehl.aktion === 'raus' ? `${v.kennung} · ${v.bestellnummer}: Verstanden, die Mail ist raus. Ich vermerke sie als bestellt (nichts wird neu gesendet).`
    : befehl.aktion === 'selbst' ? `${v.kennung} · ${v.bestellnummer}: Verstanden, du bestellst selbst. Ich lasse es ruhen.`
      : `${v.kennung} · ${v.bestellnummer}: Verstanden, ich frage morgen noch einmal.`;
  return { ok: true, text, entscheidung: eintrag };
}

// ---------------------------------------------------------------- Rueckmeldungen und Bericht

function fuegeRueckmeldung(privat, { nr, bestellnummer, art, text }, jetzt) {
  const d = leseRueckDatei(privat);
  const grenze = jetzt.getTime() - 14 * TAG;
  const eintraege = d.eintraege.filter(e => Date.parse(e.am) >= grenze);
  // Streng steigende Zeitstempel: Alle Meldungen eines Laufs teilen sich `jetzt`, der Telegram-Prozess merkt sich
  // aber den Zeitpunkt der zuletzt gemeldeten (`nach`, echt groesser). Gleiche Zeitstempel gingen sonst verloren.
  const letzt = Math.max(0, ...eintraege.map(e => Date.parse(e.am)).filter(Number.isFinite));
  const am = new Date(Math.max(jetzt.getTime(), letzt + 1)).toISOString();
  eintraege.push({ id: randomUUID(), am, nr, bestellnummer, art, text });
  schreiben(bestellPfade(privat).rueckmeldungen, { version: 1, eintraege });
}

/**
 * Ergebnistexte des Bestell-Laufs fuer den Sekretaer-Bericht, neueste zuletzt. Ohne Kundennamen und Anschriften.
 * @param {string} privat
 * @param {{nach?: string|Date|null}} [opt] nur Eintraege nach diesem Zeitpunkt
 * @returns {{id:string, am:string, nr:number|null, bestellnummer:string|null, art:'bestellt'|'teilweise'|'unklar'|'abgelehnt'|'selbst'|'spaeter', text:string}[]}
 */
export function rueckmeldungen(privat, { nach = null } = {}) {
  const t = nach ? Date.parse(nach instanceof Date ? nach.toISOString() : nach) : -Infinity;
  return leseRueckDatei(privat).eintraege.filter(e => Date.parse(e.am) > t);
}

/** Merkt, dass der Sekretaer diese Vorschlaege (`schluessel`) schon gemeldet hat; `neu` zeigt sie dann nicht mehr. */
export function markiereGemeldet(privat, gezeigt, jetzt = new Date()) {
  const d = leseGemeldetDatei(privat);
  const grenze = jetzt.getTime() - 30 * TAG;
  const gemeldet = Object.fromEntries(Object.entries(d.gemeldet).filter(([, e]) => Date.parse(gemeldetAm(e)) >= grenze));
  for (const g of gezeigt) {
    // Nur das tatsaechlich gezeigte Vorschlagsobjekt traegt einen Fingerabdruck. Ein reiner Schluessel markiert nur
    // „gemeldet“ ohne Fassung: ein Ja darauf wird abgelehnt (nie die inzwischen geaenderte aktuelle Fassung bestellen).
    const schluessel = typeof g === 'string' ? g : g?.schluessel;
    if (!schluessel) continue;
    gemeldet[schluessel] = { am: jetzt.toISOString(), staende: typeof g === 'string' ? [] : (g.optionen || []).map(o => o.stand) };
  }
  schreiben(bestellPfade(privat).gemeldet, { version: 1, gemeldet });
}
const gemeldetAm = e => (typeof e === 'string' ? e : e?.am);
/** Ist dieser Vorschlag genau in dieser Fassung (alle Optionen) schon gemeldet? */
const schonGezeigt = (gemeldet, v) => {
  const e = gemeldet[v.schluessel];
  if (!e || typeof e === 'string') return false;
  const jetzt = (v.optionen || []).map(o => o.stand);
  return jetzt.length === e.staende?.length && jetzt.every((x, i) => x === e.staende[i]);
};

/**
 * Fuer das Sekretaer-Buendel. Signatur stabil: `vorschlaegeFuerBericht(privat, jetzt)`.
 * @returns {{ neu: object[], offen: object[], erledigt: object[], veraltet: boolean }}
 *   neu      Vorschlaege, die der Sekretaer noch nicht gemeldet hat (danach `markiereGemeldet(privat, neu.map(v => v.schluessel))`)
 *   offen    schon gemeldet, noch nicht entschieden (ohne „selbst“; „später“ erst am Folgetag wieder)
 *   erledigt Rueckmeldungen der letzten 24 Stunden (`rueckmeldungen`)
 *   veraltet true, wenn die Vorschlagsdatei aelter als 30 Minuten ist (dann sind neu/offen nicht verlaesslich)
 */
export function vorschlaegeFuerBericht(privat, jetzt = new Date()) {
  const datei = leseVorschlagsDatei(privat);
  const gemeldet = leseGemeldetDatei(privat).gemeldet;
  const veraltet = !datei || !(jetzt.getTime() - Date.parse(datei.erzeugtAm) <= VORSCHLAG_MAX_MIN * MIN);
  const sichtbar = (datei?.vorschlaege || []).filter(v => !v.ruht);
  return {
    // Hat sich ein gemeldeter Vorschlag geaendert (Weg, Positionen, Text), wird er neu gemeldet.
    neu: sichtbar.filter(v => !schonGezeigt(gemeldet, v)),
    offen: sichtbar.filter(v => schonGezeigt(gemeldet, v)),
    erledigt: rueckmeldungen(privat, { nach: new Date(jetzt.getTime() - TAG) }),
    veraltet,
  };
}

// ---------------------------------------------------------------- Lauf im Dashboard-Dienst

async function mitSperre(lock, fn) {
  fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
  const besitz = { pid: process.pid, kennung: randomUUID() };
  const temp = `${lock}.${besitz.kennung}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(besitz), { flag: 'wx', mode: 0o600 });
    fs.linkSync(temp, lock);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const wache = `${lock}.raeumen`;
    let f;
    try { f = fs.openSync(wache, 'wx', 0o600); } catch (err) { if (err.code === 'EEXIST') return { status: 'laeuft', verschickt: 0 }; throw err; }
    let entfernt = false;
    try {
      let alt = {};
      try { alt = JSON.parse(fs.readFileSync(lock, 'utf8')); } catch { throw new BestellAssistentFehler('Bestell-Assistent: Laufsperre prüfen.'); }
      if (!Number.isInteger(alt.pid) || alt.pid < 1) throw new BestellAssistentFehler('Bestell-Assistent: Laufsperre prüfen.');
      try { process.kill(alt.pid, 0); } catch (err) { if (err.code === 'ESRCH') { fs.unlinkSync(lock); entfernt = true; } }
    } finally { fs.closeSync(f); fs.unlinkSync(wache); }
    if (entfernt) return mitSperre(lock, fn);
    return { status: 'laeuft', verschickt: 0 };
  } finally { try { fs.unlinkSync(temp); } catch { /* nicht erzeugt */ } }
  try { return await fn(); } finally {
    try { if (JSON.parse(fs.readFileSync(lock, 'utf8')).kennung === besitz.kennung) fs.unlinkSync(lock); } catch { /* schon weg */ }
  }
}

const GRUND = Object.freeze({ 'daten-alt': 'Daten nicht aktuell', 'schon-versucht': 'schon früher versucht', abgeschaltet: 'Assistent ausgeschaltet', zurueckgenommen: 'Entscheidung geändert', 'nicht-offen': 'Bestellung geändert oder storniert', geaendert: 'Mail hätte sich geändert', 'schon-bestellt': 'Position schon anders bestellt' });
const UEBER = Object.freeze({ kunde: 'kunde', baustelle: 'kunde', laden: 'laden', kettler: 'kettler' });

/**
 * Sendet, was der Inhaber per Telegram mit „ja“ bestaetigt hat - nur im Dashboard-Dienst (einziger Schreiber von
 * auftragsstatus.json), jede Minute. Verarbeitet auch „selbst“ und „später“ (nur Vermerk, nie Senden).
 * Ohne `aktiv: true` in bestell-assistent.json sendet er nie.
 * @param {object} p
 * @param {string} p.privat
 * @param {() => object} p.kontext  wie `_lieferantenKontext()` des Dashboards: { modell, stammdaten, statusAlle, exportGueltig }
 * @param {Date} [p.jetzt]
 * @param {Function} [p.senden]     sendeMail(zugang, mail) - nur fuer Tests ersetzen
 * @param {Function} [p.postfach]   () => { zugang } | { hinweis }
 * @returns {Promise<{status:string, verschickt:number, hinweis?:string}>}
 */
export async function bestellLauf({ privat, kontext, jetzt = new Date(), senden = sendeMail, postfach = () => lesePostfach(postfachPfad(privat)) } = {}) {
  const konfig0 = leseKonfig(privat);
  const inaktiv = { status: konfig0.fehler ? 'konfig-defekt' : 'inaktiv', verschickt: 0, ...(konfig0.fehler ? { hinweis: konfig0.fehler } : {}) };
  const pf = bestellPfade(privat);
  return mitSperre(pf.lauf, async () => {
    const journal = leseJournal(privat);
    const sichern = () => schreiben(pf.journal, journal);
    const statusFile = auftragsstatusPfad(privat);
    const meldung = (v, art, text) => fuegeRueckmeldung(privat, { nr: v.nr ?? null, bestellnummer: v.bestellnummer ?? null, art, text }, jetzt);
    const vermerken = s => {
      const alle = leseAlle(statusFile);
      const frei = s.positionen.filter(p => !alle[positionKey(s.orderId, p.lineItemId)]?.status);
      setzeStatusPositionen(statusFile, frei.map(p => ({
        orderId: s.orderId, lineItemId: p.lineItemId, status: 'bestellt', actor: ACTOR, jetzt: new Date(s.am), ueber: UEBER[s.lieferziel] ?? null,
        abholort: s.lieferziel === 'kettler' ? s.abholort : null, bestellmass: s.lieferziel === 'kettler' ? p.bestellmass ?? null : null, notiz: `Automatisch per E-Mail bestellt (Bestell-Assistent, ${s.kennung}) an ${s.an}. Nachricht ${s.messageId}`,
      })));
      const frisch = leseAlle(statusFile);
      for (const p of s.positionen) { const e = frisch[positionKey(s.orderId, p.lineItemId)]; if (e?.uebernahme?.id === UEBERNAHME) e.uebernahme = null; }
      schreibeAlle(statusFile, frisch);
      s.status = 'vermerkt'; sichern();
    };
    // Abbruch waehrend des Versands (Neustart, Absturz): Unter der Laufsperre kann ein noch offenes „sendet“ nur aus
    // einem abgebrochenen Lauf stammen. Es gilt als „unklar“, damit „Bx raus“ und „Bx selbst“ greifen; nie erneut senden.
    // Das noch offene Ja dazu ist damit erledigt (sonst folgte ein widerspruechliches „Nichts gesendet“).
    const abgebrochen = journal.sendungen.filter(s => s.status === 'sendet');
    if (abgebrochen.length) {
      for (const s of abgebrochen) { s.status = 'unklar'; s.abgebrochen = true; }
      const schluessel = [...new Set(abgebrochen.map(s => s.schluessel))];
      // Die Kurznummer steht an der Entscheidung, nicht an der Sendung.
      const offenZu = leseEntscheidungen(privat).entscheidungen.filter(e => !journal.verarbeitet[e.id] && schluessel.includes(e.schluessel));
      for (const e of offenZu) if (e.aktion === 'ja') journal.verarbeitet[e.id] = { am: jetzt.toISOString(), ergebnis: 'unklar' };
      for (const k of schluessel) {
        const s = abgebrochen.find(x => x.schluessel === k);
        const e = offenZu.find(x => x.schluessel === k);
        const nr = e?.nr ?? s.nr ?? null;
        const kennung = e?.kennung ?? (nr != null ? `B${nr}` : 'Bx');
        meldung({ nr, bestellnummer: s.orderName }, 'unklar', `${kennung} · ${s.orderName}: Mailversand nicht sicher bestätigt (Lauf abgebrochen). Bitte im Postfach unter „Gesendet“ nachsehen – ich sende nicht erneut. Ist sie raus: „${kennung} raus“, dann vermerke ich sie als bestellt. Fehlt sie: „${kennung} selbst“ und selbst bestellen.`);
      }
      sichern();
    }
    // Mail ist raus, Vermerk fehlte noch (Abbruch dazwischen): nachtragen, nie erneut senden.
    for (const s of journal.sendungen) if (s.status === 'gesendet') vermerken(s);

    const offen = leseEntscheidungen(privat).entscheidungen.filter(e => !journal.verarbeitet[e.id]);
    // Aufraeumen: verarbeitete Eintraege nach 30 Tagen vergessen.
    for (const [id, e] of Object.entries(journal.verarbeitet)) if (jetzt.getTime() - Date.parse(e.am) > 30 * TAG) delete journal.verarbeitet[id];
    if (!offen.length) { sichern(); return konfig0.aktiv ? { status: 'ok', verschickt: 0 } : inaktiv; }

    // Eine Entscheidung gilt, solange sie in der Datei steht und keine neuere zum selben Vorschlag kam (z. B. „selbst“).
    const entscheidungGilt = e => {
      const liste = leseEntscheidungen(privat).entscheidungen;
      return liste.some(x => x.id === e.id) && !liste.some(x => x.schluessel === e.schluessel && x.id !== e.id && Date.parse(x.am) >= Date.parse(e.am));
    };
    const fertig = (e, ergebnis) => { journal.verarbeitet[e.id] = { am: jetzt.toISOString(), ergebnis }; sichern(); };
    let verschickt = 0;
    const jas = [];
    for (const e of offen) {
      if (e.aktion === 'selbst' || e.aktion === 'spaeter') {
        journal.ruht[e.schluessel] = e.aktion === 'selbst'
          ? { art: 'selbst', seit: jetzt.toISOString(), positionenStand: e.positionenStand, nr: e.nr }
          : { art: 'spaeter', seit: jetzt.toISOString(), bis: new Date(jetzt.getTime() + 24 * STUNDE).toISOString(), nr: e.nr };
        meldung(e, e.aktion, e.aktion === 'selbst' ? `${e.kennung} · ${e.bestellnummer}: du bestellst selbst, ich lasse es ruhen.` : `${e.kennung} · ${e.bestellnummer}: wird morgen noch einmal gefragt.`);
        fertig(e, e.aktion);
      } else if (e.aktion === 'raus') {
        // Bestaetigung des Inhabers fuer einen unklaren Versand: nur vermerken, nie senden.
        const unklare = journal.sendungen.filter(s => s.schluessel === e.schluessel && s.status === 'unklar');
        for (const s of unklare) { s.status = 'gesendet'; s.bestaetigt = { von: 'inhaber', am: jetzt.toISOString() }; sichern(); vermerken(s); }
        meldung(e, unklare.length ? 'bestellt' : 'abgelehnt', unklare.length
          ? `${e.kennung} · ${e.bestellnummer}: als bestellt vermerkt (Mail laut dir gesendet).`
          : `${e.kennung} · ${e.bestellnummer}: kein unklarer Versand mehr offen, nichts geändert.`);
        fertig(e, unklare.length ? 'raus' : 'raus-nichts');
      } else if (e.aktion === 'ja') {
        if (konfig0.aktiv) jas.push(e);
        else { meldung(e, 'abgelehnt', `${e.kennung} · ${e.bestellnummer}: Automatisches Bestellen ist ausgeschaltet, nichts gesendet. Bitte selbst bestellen.`); fertig(e, 'inaktiv'); }
      } else fertig(e, 'unbekannt');
    }
    if (!konfig0.aktiv) return inaktiv;
    if (!jas.length) return { status: 'ok', verschickt: 0 };

    const quelle = path.join(privat, 'bestelluebersicht', 'orders.json');
    const frischeOk = () => { try { const a = jetzt.getTime() - fs.statSync(quelle).mtimeMs; return a <= FRISCHE_MIN * MIN && a >= -MIN; } catch { return false; } };
    const abgelehnt = (e, text, ergebnis) => { meldung(e, 'abgelehnt', `${e.kennung} · ${e.bestellnummer}: ${text}`); fertig(e, ergebnis); };
    if (!frischeOk()) {
      // Bis zu 30 Minuten warten (der Datenabgleich kommt gleich wieder); danach ablehnen, der Inhaber bestaetigt neu.
      for (const e of jas) if (jetzt.getTime() - Date.parse(e.am) > 30 * MIN) abgelehnt(e, 'Bestelldaten waren nicht aktuell, deshalb nicht bestellt. Bitte noch einmal bestätigen.', 'daten-alt');
      return { status: 'daten-fehlen', verschickt: 0 };
    }
    const k = kontext();
    if (!k?.exportGueltig || !k.modell) return { status: 'daten-fehlen', verschickt: 0 };
    const pfZugang = postfach();
    if (!pfZugang.zugang) return { status: 'postfach-fehlt', verschickt: 0, hinweis: pfZugang.hinweis };
    const zugang = pfZugang.zugang;

    for (const e of jas) {
      if (jetzt.getTime() - Date.parse(e.am) > ENTSCHEIDUNG_MAX_STUNDEN * STUNDE) { abgelehnt(e, `Dein Ja ist älter als ${ENTSCHEIDUNG_MAX_STUNDEN} Stunden. Bitte neu bestätigen.`, 'abgelaufen'); continue; }
      // Nach jedem await neu: Schalter, Daten und Vorschlag koennen sich geaendert haben.
      const konfig = leseKonfig(privat);
      if (!konfig.aktiv) return { status: 'inaktiv', verschickt };
      if (!frischeOk()) break;
      const frischK = kontext();
      if (!frischK?.exportGueltig || !frischK.modell) break;
      const a = (frischK.modell.auftraege || []).find(x => x.name === e.bestellnummer);
      const v = a && istBezahlt(a) && a.offen && !a.storniert && !a.testbestellung
        ? vorschlaegeFuerAuftrag(a, frischK, { jetzt, journal, konfig, postfach: leseTreffer(privat) }).find(x => x.schluessel === e.schluessel) : null;
      if (!v) { abgelehnt(e, 'nicht mehr offen oder nicht mehr automatisch bestellbar. Nichts gesendet.', 'nicht-offen'); continue; }
      if (v.nurHinweis) { abgelehnt(e, `jetzt nicht automatisch bestellbar (${kurz(v.grundHinweis, 150)}). Nichts gesendet.`, 'nur-hinweis'); continue; }
      const o = v.optionen.find(x => x.stand === e.optionStand);
      if (!o) { abgelehnt(e, 'hat sich seit deinem Ja geändert (Positionen, Weg oder Text). Nichts gesendet – bitte neu bestätigen.', 'geaendert'); continue; }

      const ergebnisse = [];
      for (const m of o.mails) {
        const keys = m.positionen.map(p => positionKey(v.orderId, p.lineItemId));
        if (journal.sendungen.some(s => s.positionen.some(p => keys.includes(positionKey(s.orderId, p.lineItemId))))) { ergebnisse.push('schon-versucht'); continue; }
        if (!frischeOk()) { ergebnisse.push('daten-alt'); continue; }
        // Unmittelbar vor SMTP: gilt der Schalter noch, gilt genau diese Entscheidung noch, ist keine Position anders bestellt?
        if (!leseKonfig(privat).aktiv) { ergebnisse.push('abgeschaltet'); continue; }
        if (!entscheidungGilt(e)) { ergebnisse.push('zurueckgenommen'); continue; }
        const kNeu = kontext();
        const aNeu = kNeu?.exportGueltig ? (kNeu.modell?.auftraege || []).find(x => x.name === e.bestellnummer) : null;
        const ids = new Set((aNeu?.positionen || []).map(p => String(p.lineItemId)));
        if (!aNeu || !istBezahlt(aNeu) || !aNeu.offen || aNeu.storniert || aNeu.testbestellung || m.positionen.some(p => !ids.has(String(p.lineItemId)))) { ergebnisse.push('nicht-offen'); continue; }
        // Diese Mail frisch berechnen: nur senden, wenn ihr Fingerabdruck (Positionen, Mengen, Text, Ziel) unveraendert bestellbar ist.
        const vNeu = vorschlaegeFuerAuftrag(aNeu, kNeu, { jetzt, journal, konfig: leseKonfig(privat), postfach: leseTreffer(privat) }).find(x => x.schluessel === v.schluessel);
        if (!vNeu || vNeu.nurHinweis || !vNeu.optionen.some(x => x.mails.some(y => y.stand === m.stand))) { ergebnisse.push('geaendert'); continue; }
        const stand = leseAlle(statusFile);
        if (keys.some(key => stand[key]?.status || (stand[key]?.uebernahme && stand[key].uebernahme.id !== UEBERNAHME))) { ergebnisse.push('schon-bestellt'); continue; }
        const bcc = konfig.bccBis && jetzt.getTime() <= konfig.bccBis ? [konfig.bccAn || zugang.kopie || zugang.absender].filter(x => adresse(x) && x !== m.an) : [];
        const s = {
          id: randomUUID(), schluessel: v.schluessel, nr: v.nr, kennung: v.kennung, orderId: v.orderId, orderName: v.bestellnummer, lieferant: v.lieferant,
          an: m.an, lieferziel: m.lieferziel, abholort: m.abholort, am: jetzt.toISOString(), status: 'sendet', mailStand: m.stand,
          positionen: m.positionen.map(p => ({ lineItemId: p.lineItemId, titel: p.titel, farbe: p.farbe, menge: p.menge, einheit: p.einheit, artikelnummer: p.artikelnummer,
            // Kettler-Weg: Bestellmass so, wie es in der gesendeten Mail stand (Issue #2927).
            ...(m.bestellmasse?.[p.lineItemId] ? { bestellmass: m.bestellmasse[p.lineItemId] } : {}) })),
          messageId: `<${randomUUID()}@${zugang.absender.split('@')[1]}>`,
        };
        journal.sendungen.push(s); sichern();
        // Reservieren: waehrend und nach einem unklaren Versand darf niemand dieselbe Position von Hand bestellen.
        const alle = leseAlle(statusFile);
        for (const z of s.positionen) { const key = positionKey(s.orderId, z.lineItemId); alle[key] = { ...(alle[key] || {}), orderId: s.orderId, lineItemId: z.lineItemId, uebernahme: { id: UEBERNAHME, person: ACTOR, seit: s.am } }; }
        schreibeAlle(statusFile, alle);
        try {
          await senden(zugang, { von: { name: zugang.absenderName, adresse: zugang.absender }, an: [s.an], ...(bcc.length ? { bcc } : {}), betreff: m.betreff, text: m.text, messageId: s.messageId, datum: jetzt });
        } catch {
          s.status = 'unklar'; sichern(); ergebnisse.push('unklar'); continue;
        }
        // Die Kopie (Bcc) soll nicht im Posteingang liegen bleiben: Verlauf nach „04 Bestellungen“ (Inhaber 07.12.).
        s.status = 'gesendet'; s.ablageOffen = true; sichern();
        verschickt += 1;
        try { vermerken(s); } catch { /* der naechste Lauf holt den Vermerk nach, gesendet wird nie erneut */ }
        ergebnisse.push('gesendet');
      }
      const ok = ergebnisse.filter(x => x === 'gesendet').length;
      const kopf = `${e.kennung} · ${e.bestellnummer}`;
      if (ok === o.mails.length) meldung(e, 'bestellt', `${kopf}: bestellt bei ${v.lieferantName} (${o.label}), Auftragsbestätigung angefragt.`);
      else if (ergebnisse.includes('unklar')) meldung(e, ok ? 'teilweise' : 'unklar', `${kopf}: Mailversand nicht sicher bestätigt${ok ? ` (${ok} von ${o.mails.length} Mails gesendet)` : ''}. Bitte im Postfach unter „Gesendet“ nachsehen – ich sende nicht erneut. Ist sie raus: „${e.kennung} raus“, dann vermerke ich sie als bestellt. Fehlt sie: „${e.kennung} selbst“ und selbst bestellen.`);
      else meldung(e, ok ? 'teilweise' : 'abgelehnt', `${kopf}: ${ok ? `${ok} von ${o.mails.length} Mails gesendet, der Rest` : 'nichts gesendet,'} übersprungen (${[...new Set(ergebnisse.filter(x => x !== 'gesendet'))].map(x => GRUND[x] || x).join(', ')}). Bitte im Einkauf prüfen.`);
      fertig(e, ergebnisse.join(','));
    }
    return { status: 'ok', verschickt };
  });
}
