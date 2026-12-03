/**
 * Freigabe-Liste v1 (Inhaber 2026-12-03): EINE Stelle fuer alles, was der Sekretaer (Automatik)
 * vorbereitet hat und der Inhaber nur noch pruefen und abhaken muss. v1 sendet nichts und loest
 * nichts aus: sie sammelt Vorschlaege aus privaten Quellen und merkt sich den Abhak-Stand.
 *
 * Stufe 2 (Inhaber 2026-12-03): dritte Quelle "Einkauf klaeren", Quellenstand je Quelle (`quellen`),
 * feste Ablehnungsgruende bei "nicht noetig" und eine Auswertung nur mit Zahlen.
 *
 * Quellen (alle nur lesend, nur im privaten Ordner):
 *   1. "Antwort-Entwurf pruefen": Messung des Laufs postfach-entwuerfe (messung.jsonl), je Mail,
 *      fuer die wirklich ein Entwurf angelegt wurde. Die Messung enthaelt absichtlich keine
 *      Inhalte oder Namen - die Liste zeigt nur Klasse, Eingangszeit und einen Gmail-Link.
 *   2. "Neue Ausschreibung ansehen": `neu` in ausschreibungen/status.json (oeffentliche Bekanntmachung).
 *   3. "Einkauf klaeren": bezahlte Bestellungen mit offenem/ungeklaertem Einkauf (dieselbe Ermittlung
 *      wie im Sekretaer-Bericht, einkauf-offen.mjs). Nur die Vorgangsnummer. Diese Art wird NIE von
 *      Hand abgehakt: sie verschwindet, sobald die Quelle den Einkauf als geklaert meldet.
 *
 * Abhak-Stand: $TP_PRIVAT_DIR/sekretaer/freigaben.json
 *   { "F-1a2b3c": { status: "erledigt" | "nicht-noetig", grund?: <fester Grund>, quelle, am: ISO, von: <Benutzer> } }
 * Eine FEHLENDE Datei gilt als leer, eine beschaedigte ist ein Fehler (nie still leer lesen -
 * sonst schriebe der naechste Klick eine Datei mit einem einzigen Eintrag).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { berlinZeit, liesStatus, fensterMinuten, STATUS_DATEIEN } from './routinen.mjs';
import { liesMessung } from './postfach-entwuerfe.mjs';
import { leseBestellExport, bestellExportZeit, echteBestellungen, einkaufOffeneBestellungen } from './einkauf-offen.mjs';

/** So alt darf ein Antwort-Entwurf hoechstens sein, um noch in der Liste zu stehen. */
export const ENTWURF_TAGE = 14;
export const STATUS_ABGEHAKT = Object.freeze(['erledigt', 'nicht-noetig']);
/** Feste Gruende bei "nicht noetig" (ein Klick, kein Tippen); die Oberflaeche zeigt dieselben vier. */
export const GRUENDE = Object.freeze(['schon-erledigt', 'unbrauchbar', 'nicht-relevant', 'doppelt']);
export const ART = Object.freeze({
  entwurf: 'Antwort-Entwurf prüfen',
  ausschreibung: 'Neue Ausschreibung ansehen',
  einkauf: 'Einkauf klären',
});
/** Wie alt der letzte erfolgreiche Lauf hoechstens sein darf, bevor die Liste als unvollstaendig gilt. */
export const AUSSCHREIBUNG_MAX_TAGE = 8;
export const EINKAUF_MAX_STUNDEN = 26;

export class FreigabeFehler extends Error {}

export const freigabenPfad = privat => path.join(privat, 'sekretaer', 'freigaben.json');
export const ausschreibungenStatusPfad = privat => path.join(privat, 'ausschreibungen', 'status.json');

const HEX = /^[0-9a-f]{6,32}$/i;
const text = v => (typeof v === 'string' ? v.trim() : '');

/**
 * Stabile Vorschlagsnummer: haengt nur an Quelle und Kennung, nicht an Lauf, Reihenfolge oder
 * Zeit. 6 Hex-Zeichen (24 Bit) reichen fuer einige hundert Vorschlaege; ein Zusammentreffen
 * waere nur ein gemeinsames Abhaken zweier Zeilen, nie ein Verlust.
 */
export function freigabeNummer(quelle, kennung) {
  return `F-${crypto.createHash('sha256').update(`${quelle}:${kennung}`).digest('hex').slice(0, 6)}`;
}

/** Datei lesen: fehlt sie -> `leer`, ist sie kaputt oder nicht lesbar -> Fehler. */
function liesJson(datei, leer) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return leer;
    throw new FreigabeFehler(`${path.basename(datei)} nicht lesbar: ${e?.code || e?.message}`);
  }
  try { return JSON.parse(roh); } catch {
    throw new FreigabeFehler(`${path.basename(datei)} ist beschädigt (kein gültiges JSON) – bitte prüfen, nichts überschrieben.`);
  }
}

const iso = v => (Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);

/**
 * Quelle 1: je Mail mit angelegtem Entwurf ein Vorschlag, nur die letzten ENTWURF_TAGE Tage.
 * `zeit` ist der letzte vollstaendig erfolgreiche Lauf (Status des Laufs postfach-entwuerfe), nicht die
 * Zeit der Messung: eine Messung entsteht auch bei Laeufen, die danach scheitern.
 */
function entwurfQuelle(privat, jetzt) {
  let messung;
  try { messung = liesMessung(privat); } catch (e) {
    throw new FreigabeFehler(`Messung der Postfach-Entwürfe nicht lesbar: ${e instanceof SyntaxError ? 'beschädigte Zeile' : (e?.code || e?.message)}`);
  }
  const ab = jetzt.getTime() - ENTWURF_TAGE * 86_400_000;
  const vorschlaege = messung
    .filter(z => z?.entwurf === true && HEX.test(String(z.mailId)) && Date.parse(z.erfasst) >= ab)
    .map(z => ({
      nummer: freigabeNummer('entwurf', z.mailId),
      quelle: 'entwurf',
      art: ART.entwurf,
      // Klartext je Klasse gibt es im Code (noch) nicht: die Kennung (K1, F3 ...) ist die Auskunft.
      zusatz: typeof z.klasse === 'string' ? `Klasse ${z.klasse.slice(0, 4)}` : '',
      seit: new Date(z.erfasst).toISOString(),
      link: HEX.test(String(z.threadId)) ? `https://mail.google.com/mail/u/0/#all/${z.threadId}` : null,
      intern: false,
      abhakbar: true,
    }));
  try {
    const zeit = iso(liesStatus(privat, 'postfach-entwuerfe').letzterErfolg);
    return { vorschlaege, zeit, hinweis: zeit ? null : 'noch kein Lauf' };
  } catch { return { vorschlaege, zeit: null, hinweis: 'Status nicht lesbar' }; }
}

/** Quelle 2: Treffer in `neu` des woechentlichen Suchlaufs; abgelaufene Fristen fallen weg. */
function ausschreibungQuelle(privat, jetzt) {
  const status = liesJson(ausschreibungenStatusPfad(privat), null);
  const neu = Array.isArray(status?.neu) ? status.neu : [];
  const heute = berlinZeit(jetzt).datum;
  const seit = iso(status?.geprueftAm);
  const vorschlaege = neu
    .filter(n => n && typeof n === 'object')
    .map(n => ({ n, kennung: text(n.id) || text(n.link) }))
    .filter(({ kennung }) => kennung)
    .filter(({ n }) => !(/^\d{4}-\d{2}-\d{2}/.test(text(n.frist)) && text(n.frist).slice(0, 10) < heute))
    .map(({ n, kennung }) => ({
      nummer: freigabeNummer('ausschreibung', kennung),
      quelle: 'ausschreibung',
      art: ART.ausschreibung,
      zusatz: text(n.titel).slice(0, 160) || 'Ohne Titel',
      seit,
      link: '#/ausschreibungen',
      intern: true,
      abhakbar: true,
    }));
  return { vorschlaege, zeit: seit, hinweis: seit ? null : 'noch kein Lauf' };
}

/**
 * Quelle 3: bezahlte Bestellungen mit offenem/ungeklaertem Einkauf. Nur die Vorgangsnummer; der Link
 * oeffnet "Bestellen > Je Auftrag" mit dieser Nummer in der Suche. Nicht abhakbar: die Zeile geht von
 * selbst, sobald der Einkauf geklaert ist.
 */
function einkaufQuelle(privat, jetzt) {
  let daten;
  try { daten = leseBestellExport(privat); } catch (e) {
    throw new FreigabeFehler(`Bestelldaten nicht lesbar: ${e instanceof SyntaxError ? 'beschädigt' : (e?.code || e?.message)}`);
  }
  if (!daten) return { vorschlaege: [], zeit: null, hinweis: 'noch kein Export' };
  let offen;
  try { offen = einkaufOffeneBestellungen(echteBestellungen(daten, { jetzt })); } catch {
    throw new FreigabeFehler('Bestelldaten nicht auswertbar');
  }
  const vorschlaege = offen.map(x => {
    const nr = String(x.name).replace(/^#/, '');
    return {
      nummer: freigabeNummer('einkauf', nr),
      quelle: 'einkauf',
      art: ART.einkauf,
      zusatz: `#${nr}`,
      seit: iso(x.datum),
      link: `#/einkauf?abq=${encodeURIComponent(`#${nr}`)}`,
      intern: true,
      abhakbar: false,
    };
  });
  const zeit = bestellExportZeit(privat, daten);
  return { vorschlaege, zeit, hinweis: zeit ? null : 'Zeit des Exports unbekannt' };
}

export const entwurfVorschlaege = (privat, jetzt = new Date()) => entwurfQuelle(privat, jetzt).vorschlaege;
export const ausschreibungVorschlaege = (privat, jetzt = new Date()) => ausschreibungQuelle(privat, jetzt).vorschlaege;
export const einkaufVorschlaege = (privat, jetzt = new Date()) => einkaufQuelle(privat, jetzt).vorschlaege;

/**
 * Ausschreibungen mit Frist in hoechstens `tage` Tagen (heute eingeschlossen), aus `treffer` und `neu`.
 * Nur Nummer und Tage - nie der Titel (der Sekretaer meldet das per Telegram).
 * @returns {{ nummer: string, tage: number }[]} naechste Frist zuerst
 */
export function ausschreibungFristen(privat, jetzt = new Date(), tage = 3) {
  const status = liesJson(ausschreibungenStatusPfad(privat), null);
  const liste = [...(Array.isArray(status?.treffer) ? status.treffer : []), ...(Array.isArray(status?.neu) ? status.neu : [])];
  const tag = d => { const [j, m, t] = d.split('-').map(Number); return Date.UTC(j, m - 1, t) / 86_400_000; };
  const heute = tag(berlinZeit(jetzt).datum);
  const gesehen = new Map();
  for (const n of liste) {
    if (!n || typeof n !== 'object') continue;
    const kennung = text(n.id) || text(n.link);
    const frist = text(n.frist).slice(0, 10);
    if (!kennung || !/^\d{4}-\d{2}-\d{2}$/.test(frist)) continue;
    const rest = tag(frist) - heute;
    if (rest >= 0 && rest <= tage) gesehen.set(freigabeNummer('ausschreibung', kennung), rest);
  }
  return [...gesehen].map(([nummer, rest]) => ({ nummer, tage: rest })).sort((a, b) => a.tage - b.tage || a.nummer.localeCompare(b.nummer));
}

/** Abhak-Stand lesen; kaputte Datei ist ein Fehler. */
export function liesAbgehakt(privat) {
  const j = liesJson(freigabenPfad(privat), {});
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new FreigabeFehler('freigaben.json ist beschädigt (kein Objekt) – bitte prüfen, nichts überschrieben.');
  return j;
}

/**
 * Wann gilt der letzte Lauf einer Quelle als zu alt (die Liste kann dann unvollstaendig sein)?
 * Entwuerfe: wie die Ueberwachung des Laufs (Fenster Mo-Sa 7-19 Uhr, `stummNachMin` in routinen.mjs) -
 * so ist die Nacht und der Sonntag kein Alarm. Ausschreibungen laufen woechentlich, der Einkauf mit dem
 * Datenstand-Export.
 */
const AKTUELL = {
  entwurf: (zeit, jetzt) => {
    const def = STATUS_DATEIEN.find(d => d.id === 'postfach-entwuerfe');
    return fensterMinuten(zeit, jetzt, def.fenster, def.stummNachMin) <= def.stummNachMin;
  },
  ausschreibung: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= AUSSCHREIBUNG_MAX_TAGE * 86_400_000,
  einkauf: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= EINKAUF_MAX_STUNDEN * 3_600_000,
};

const QUELLEN = [
  { quelle: 'entwurf', name: 'Antwort-Entwürfe', lade: entwurfQuelle },
  { quelle: 'ausschreibung', name: 'Ausschreibungen', lade: ausschreibungQuelle },
  { quelle: 'einkauf', name: 'Einkauf', lade: einkaufQuelle },
];

/**
 * Alle Vorschlaege (auch schon abgehakte). Eine ausgefallene Quelle stoppt die anderen nicht,
 * steht aber in `fehler` - die Liste ist dann unvollstaendig und sagt es. `quellen` nennt je Quelle
 * den letzten vollstaendig erfolgreichen Lauf ("Herzschlag"): `ok: false`, wenn er fehlt oder zu alt ist.
 */
export function alleVorschlaege(privat, jetzt = new Date()) {
  const vorschlaege = [];
  const fehler = [];
  const quellen = [];
  for (const { quelle, name, lade } of QUELLEN) {
    try {
      const r = lade(privat, jetzt);
      vorschlaege.push(...r.vorschlaege);
      const ok = r.zeit !== null && AKTUELL[quelle](r.zeit, jetzt);
      quellen.push({ name, zuletzt: r.zeit, ok, hinweis: ok ? '' : (r.zeit ? 'zu alt' : (r.hinweis || 'noch kein Lauf')) });
    } catch (e) {
      if (!(e instanceof FreigabeFehler)) throw e;
      fehler.push(`${name}: ${e.message}`);
      quellen.push({ name, zuletzt: null, ok: false, hinweis: 'nicht lesbar' });
    }
  }
  return { vorschlaege, fehler, quellen };
}

/** Aelteste zuerst; ohne Zeit zuletzt, dann nach Nummer (stabil). */
const aelterZuerst = (a, b) => {
  const x = a.seit ? Date.parse(a.seit) : Infinity;
  const y = b.seit ? Date.parse(b.seit) : Infinity;
  return x === y ? a.nummer.localeCompare(b.nummer) : (x < y ? -1 : 1);
};

/** @returns {{ offen: object[], erledigtHeute: number, fehler: string[], quellen: { name: string, zuletzt: string|null, ok: boolean, hinweis: string }[] }} */
export function offeneFreigaben(privat, jetzt = new Date()) {
  const stand = liesAbgehakt(privat);
  const { vorschlaege, fehler, quellen } = alleVorschlaege(privat, jetzt);
  const offen = vorschlaege.filter(v => !stand[v.nummer]).sort(aelterZuerst);
  const heute = berlinZeit(jetzt).datum;
  const erledigtHeute = Object.values(stand).filter(s => STATUS_ABGEHAKT.includes(s?.status) && Number.isFinite(Date.parse(s.am)) && berlinZeit(new Date(s.am)).datum === heute).length;
  return { offen, erledigtHeute, fehler, quellen };
}

/** Atomar schreiben: Ordner 0700, Datei 0600, tmp + rename. */
function schreibeAtomar(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

/**
 * Haken setzen. Die Nummer muss ein bekannter Vorschlag sein (sonst koennte jeder Wert in die
 * Datei wandern); erneutes Abhaken darf den Status aendern (erledigt <-> nicht-noetig).
 * `grund` (nur bei "nicht-noetig", nur einer der festen Werte) ist freiwillig: die Oberflaeche sendet
 * ihn immer, aeltere Aufrufe ohne Grund bleiben gueltig. Nicht abhakbare Arten (Einkauf) lehnt sie ab.
 */
export function hakeAb(privat, { nummer, status, grund = null, von = 'unbekannt', jetzt = new Date() } = {}) {
  if (!STATUS_ABGEHAKT.includes(status)) throw new FreigabeFehler(`Status unbekannt (erlaubt: ${STATUS_ABGEHAKT.join(', ')}).`);
  if (grund !== null) {
    if (status === 'erledigt') throw new FreigabeFehler('Bei „erledigt“ gibt es keinen Grund.');
    if (!GRUENDE.includes(grund)) throw new FreigabeFehler(`Grund unbekannt (erlaubt: ${GRUENDE.join(', ')}).`);
  }
  if (typeof nummer !== 'string' || !/^F-[0-9a-f]{6}$/.test(nummer)) throw new FreigabeFehler('Nummer unbekannt.');
  const stand = liesAbgehakt(privat);
  const vorschlag = alleVorschlaege(privat, jetzt).vorschlaege.find(v => v.nummer === nummer);
  if (!vorschlag) throw new FreigabeFehler('Nummer unbekannt.');
  if (vorschlag.abhakbar === false) throw new FreigabeFehler(`„${vorschlag.art}“ wird nicht von Hand abgehakt – der Eintrag verschwindet, sobald die Quelle ihn als geklärt meldet.`);
  stand[nummer] = { status, ...(grund ? { grund } : {}), quelle: vorschlag.quelle, am: jetzt.toISOString(), von: String(von).slice(0, 80) };
  schreibeAtomar(freigabenPfad(privat), stand);
  return { ok: true, nummer, status };
}

/**
 * Auswertung nur mit Zahlen (keine Inhalte): je Art, was vorgelegt, erledigt und als nicht noetig
 * (je Grund) abgehakt wurde. `vorgelegt` = im Zeitraum abgehakt + jetzt noch offen. Die Quote
 * "erledigt / abgehakt" zeigt, wie oft ein Vorschlag wirklich gebraucht wurde. Eintraege aus der Zeit
 * vor Stufe 2 tragen keine Art und zaehlen unter "unbekannt".
 * @param {object} stand  Inhalt von freigaben.json
 * @param {{ quelle: string }[]} offen  aktuell offene Vorschlaege
 */
export function freigabenAuswertung(stand, offen, { jetzt = new Date(), tage = 14 } = {}) {
  const ab = jetzt.getTime() - tage * 86_400_000;
  const arten = new Map();
  const zeile = quelle => {
    if (!arten.has(quelle)) arten.set(quelle, { quelle, art: ART[quelle] || 'Art unbekannt (vor Stufe 2)', vorgelegt: 0, offen: 0, abgehakt: 0, erledigt: 0, nichtNoetig: 0, gruende: Object.fromEntries([...GRUENDE, 'ohne-angabe'].map(g => [g, 0])), quote: null });
    return arten.get(quelle);
  };
  for (const v of offen || []) zeile(v.quelle).offen += 1;
  for (const e of Object.values(stand || {})) {
    if (!e || !STATUS_ABGEHAKT.includes(e.status) || !(Date.parse(e.am) >= ab)) continue;
    const z = zeile(ART[e.quelle] ? e.quelle : 'unbekannt');
    z.abgehakt += 1;
    if (e.status === 'erledigt') z.erledigt += 1;
    else { z.nichtNoetig += 1; z.gruende[GRUENDE.includes(e.grund) ? e.grund : 'ohne-angabe'] += 1; }
  }
  const liste = [...arten.values()].map(z => ({ ...z, vorgelegt: z.offen + z.abgehakt, quote: z.abgehakt ? Math.round((z.erledigt / z.abgehakt) * 100) : null }));
  return { tage, arten: liste.sort((a, b) => a.art.localeCompare(b.art, 'de')) };
}
