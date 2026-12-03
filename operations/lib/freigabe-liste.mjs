/**
 * Freigabe-Liste v1 (Inhaber 2026-12-03): EINE Stelle fuer alles, was der Sekretaer (Automatik)
 * vorbereitet hat und der Inhaber nur noch pruefen und abhaken muss. v1 sendet nichts und loest
 * nichts aus: sie sammelt Vorschlaege aus privaten Quellen und merkt sich den Abhak-Stand.
 *
 * Quellen (alle nur lesend, nur im privaten Ordner):
 *   1. "Antwort-Entwurf pruefen": Messung des Laufs postfach-entwuerfe (messung.jsonl), je Mail,
 *      fuer die wirklich ein Entwurf angelegt wurde. Die Messung enthaelt absichtlich keine
 *      Inhalte oder Namen - die Liste zeigt nur Klasse, Eingangszeit und einen Gmail-Link.
 *   2. "Neue Ausschreibung ansehen": `neu` in ausschreibungen/status.json (oeffentliche Bekanntmachung).
 *
 * Abhak-Stand: $TP_PRIVAT_DIR/sekretaer/freigaben.json
 *   { "F-1a2b3c": { status: "erledigt" | "nicht-noetig", am: ISO, von: <Benutzer> } }
 * Eine FEHLENDE Datei gilt als leer, eine beschaedigte ist ein Fehler (nie still leer lesen -
 * sonst schriebe der naechste Klick eine Datei mit einem einzigen Eintrag).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { berlinZeit } from './routinen.mjs';
import { liesMessung } from './postfach-entwuerfe.mjs';

/** So alt darf ein Antwort-Entwurf hoechstens sein, um noch in der Liste zu stehen. */
export const ENTWURF_TAGE = 14;
export const STATUS_ABGEHAKT = Object.freeze(['erledigt', 'nicht-noetig']);
export const ART = Object.freeze({
  entwurf: 'Antwort-Entwurf prüfen',
  ausschreibung: 'Neue Ausschreibung ansehen',
});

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

/** Quelle 1: je Mail mit angelegtem Entwurf ein Vorschlag, nur die letzten ENTWURF_TAGE Tage. */
export function entwurfVorschlaege(privat, jetzt = new Date()) {
  let messung;
  try { messung = liesMessung(privat); } catch (e) {
    throw new FreigabeFehler(`Messung der Postfach-Entwürfe nicht lesbar: ${e instanceof SyntaxError ? 'beschädigte Zeile' : (e?.code || e?.message)}`);
  }
  const ab = jetzt.getTime() - ENTWURF_TAGE * 86_400_000;
  return messung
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
    }));
}

/** Quelle 2: Treffer in `neu` des woechentlichen Suchlaufs; abgelaufene Fristen fallen weg. */
export function ausschreibungVorschlaege(privat, jetzt = new Date()) {
  const status = liesJson(ausschreibungenStatusPfad(privat), null);
  const neu = Array.isArray(status?.neu) ? status.neu : [];
  const heute = berlinZeit(jetzt).datum;
  const seit = Number.isFinite(Date.parse(status?.geprueftAm)) ? new Date(status.geprueftAm).toISOString() : null;
  return neu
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
    }));
}

/** Abhak-Stand lesen; kaputte Datei ist ein Fehler. */
export function liesAbgehakt(privat) {
  const j = liesJson(freigabenPfad(privat), {});
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new FreigabeFehler('freigaben.json ist beschädigt (kein Objekt) – bitte prüfen, nichts überschrieben.');
  return j;
}

/**
 * Alle Vorschlaege (auch schon abgehakte). Eine ausgefallene Quelle stoppt die andere nicht,
 * steht aber in `fehler` - die Liste ist dann unvollstaendig und sagt es.
 */
export function alleVorschlaege(privat, jetzt = new Date()) {
  const vorschlaege = [];
  const fehler = [];
  for (const [name, holen] of [['Antwort-Entwürfe', entwurfVorschlaege], ['Ausschreibungen', ausschreibungVorschlaege]]) {
    try { vorschlaege.push(...holen(privat, jetzt)); } catch (e) {
      if (!(e instanceof FreigabeFehler)) throw e;
      fehler.push(`${name}: ${e.message}`);
    }
  }
  return { vorschlaege, fehler };
}

/** Aelteste zuerst; ohne Zeit zuletzt, dann nach Nummer (stabil). */
const aelterZuerst = (a, b) => {
  const x = a.seit ? Date.parse(a.seit) : Infinity;
  const y = b.seit ? Date.parse(b.seit) : Infinity;
  return x === y ? a.nummer.localeCompare(b.nummer) : (x < y ? -1 : 1);
};

/** @returns {{ offen: object[], erledigtHeute: number, fehler: string[] }} */
export function offeneFreigaben(privat, jetzt = new Date()) {
  const stand = liesAbgehakt(privat);
  const { vorschlaege, fehler } = alleVorschlaege(privat, jetzt);
  const offen = vorschlaege.filter(v => !stand[v.nummer]).sort(aelterZuerst);
  const heute = berlinZeit(jetzt).datum;
  const erledigtHeute = Object.values(stand).filter(s => STATUS_ABGEHAKT.includes(s?.status) && Number.isFinite(Date.parse(s.am)) && berlinZeit(new Date(s.am)).datum === heute).length;
  return { offen, erledigtHeute, fehler };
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
 */
export function hakeAb(privat, { nummer, status, von = 'unbekannt', jetzt = new Date() } = {}) {
  if (!STATUS_ABGEHAKT.includes(status)) throw new FreigabeFehler(`Status unbekannt (erlaubt: ${STATUS_ABGEHAKT.join(', ')}).`);
  if (typeof nummer !== 'string' || !/^F-[0-9a-f]{6}$/.test(nummer)) throw new FreigabeFehler('Nummer unbekannt.');
  const stand = liesAbgehakt(privat);
  if (!alleVorschlaege(privat, jetzt).vorschlaege.some(v => v.nummer === nummer)) throw new FreigabeFehler('Nummer unbekannt.');
  stand[nummer] = { status, am: jetzt.toISOString(), von: String(von).slice(0, 80) };
  schreibeAtomar(freigabenPfad(privat), stand);
  return { ok: true, nummer, status };
}
