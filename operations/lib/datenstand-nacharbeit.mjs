/**
 * Was von der App-Aufgabe "shop-zahlen-export" uebrig war (w-415), ohne KI: Produktunterschied des
 * Lexikons zum vorigen Lauf melden und die Bestelluebersicht (HTML) aus orders.json neu bauen.
 * Die Daten selbst holt der Sync-Dienst; hier wird nur gelesen. Alles bleibt im Privatordner.
 */
import fs from 'node:fs';
import path from 'node:path';
import { aufbereiten, renderHtml } from './bestelluebersicht.mjs';
import { ladeExport } from '../scripts/bestelluebersicht.mjs';

const MAX_VERLAUF = 200;
const NAMEN = 8;

/** Nur eine FEHLENDE Datei ist leer (null) - eine kaputte ist ein Fehler. */
function lies(datei) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`${path.basename(datei)} ist nicht lesbar: ${e.message}`); }
}

function schreib(datei, inhalt) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${datei}.tmp`, inhalt, { mode: 0o600 });
  fs.renameSync(`${datei}.tmp`, datei);
}

/** Kompakter Stand je Produkt; Schluessel ist die Admin-Adresse (Handles aendern sich beim Umbenennen). */
export function produktStand(modell) {
  const produkte = {};
  for (const p of modell?.produkte || []) produkte[p.adminUrl || p.handle] = [p.titel || p.handle, p.status || null, (p.varianten || []).length];
  return { erstellt: modell?.erstellt || null, produkte };
}

export function vergleiche(alt, neu) {
  const titel = ([t]) => t;
  const da = Object.entries(neu.produkte);
  return {
    neu: da.filter(([k]) => !alt.produkte[k]).map(([, p]) => titel(p)),
    entfernt: Object.entries(alt.produkte).filter(([k]) => !neu.produkte[k]).map(([, p]) => titel(p)),
    statuswechsel: da.filter(([k, p]) => alt.produkte[k] && alt.produkte[k][1] !== p[1]).map(([k, p]) => `${p[0]}: ${alt.produkte[k][1]} → ${p[1]}`),
    produkte: da.length,
    varianten: da.reduce((s, [, p]) => s + p[2], 0),
  };
}

const namen = liste => `${liste.slice(0, NAMEN).join('; ')}${liste.length > NAMEN ? ` … (+${liste.length - NAMEN})` : ''}`;

function produktVergleich(privat, { trocken, jetzt }) {
  const modell = lies(path.join(privat, 'lexikon', 'produkte.json'));
  if (!modell) return { zeilen: [], mitteilung: null };
  const ordner = path.join(privat, 'routinen', 'datenstand');
  const standDatei = path.join(ordner, 'produkte-stand.json');
  const alt = lies(standDatei);
  const neu = produktStand(modell);
  if (alt && alt.erstellt === neu.erstellt) return { zeilen: [], mitteilung: null };
  const v = alt ? vergleiche(alt, neu) : null;
  const zeilen = [];
  if (!v) zeilen.push(`Produkte: Ausgangsstand ${Object.keys(neu.produkte).length} Produkte gemerkt.`);
  else if (v.neu.length || v.entfernt.length || v.statuswechsel.length) {
    zeilen.push(`Produkte: ${v.produkte} / ${v.varianten} Varianten · ${v.neu.length} neu, ${v.entfernt.length} entfernt, ${v.statuswechsel.length} Statuswechsel`);
    if (v.neu.length) zeilen.push(`  neu: ${namen(v.neu)}`);
    if (v.entfernt.length) zeilen.push(`  entfernt: ${namen(v.entfernt)}`);
    if (v.statuswechsel.length) zeilen.push(`  Status: ${namen(v.statuswechsel)}`);
  }
  if (!trocken) {
    if (v && zeilen.length) {
      const verlaufDatei = path.join(ordner, 'produkte-aenderungen.json');
      const verlauf = lies(verlaufDatei) || [];
      verlauf.push({ zeit: jetzt.toISOString(), ...v });
      schreib(verlaufDatei, `${JSON.stringify(verlauf.slice(-MAX_VERLAUF), null, 2)}\n`);
    }
    schreib(standDatei, JSON.stringify(neu));
  }
  const mitteilung = v?.entfernt.length ? `${v.entfernt.length} Produkt(e) aus dem Lexikon verschwunden: ${namen(v.entfernt)}` : null;
  return { zeilen, mitteilung };
}

/** Baut bestelluebersicht.html neu, wenn orders.json juenger ist als die Seite. */
function bestelluebersicht(privat, { trocken }) {
  const ordner = path.join(privat, 'bestelluebersicht');
  const quelle = path.join(ordner, 'orders.json');
  const ziel = path.join(ordner, 'bestelluebersicht.html');
  const zeit = datei => { try { return fs.statSync(datei).mtimeMs; } catch { return null; } };
  const q = zeit(quelle);
  if (q === null || (zeit(ziel) ?? 0) >= q) return null;
  if (trocken) return 'Bestelluebersicht: wuerde neu gebaut.';
  const modell = aufbereiten(ladeExport(fs.readFileSync(quelle, 'utf8')));
  schreib(ziel, renderHtml(modell));
  return 'Bestelluebersicht neu gebaut.';
}

/**
 * Beide Schritte laufen unabhaengig; ein Fehler steht in `fehler`, die alte Datei bleibt stehen.
 * @returns {{zeilen:string[], mitteilung:string|null, fehler:string|null}}
 */
export function nacharbeit(privat, { trocken = false, jetzt = new Date() } = {}) {
  const zeilen = [], fehler = [];
  let mitteilung = null;
  try { const r = produktVergleich(privat, { trocken, jetzt }); zeilen.push(...r.zeilen); mitteilung = r.mitteilung; }
  catch (e) { fehler.push(`Produktvergleich: ${e.message}`); }
  try { const r = bestelluebersicht(privat, { trocken }); if (r) zeilen.push(r); }
  catch (e) { fehler.push(`Bestelluebersicht: ${e.message}`); }
  return { zeilen, mitteilung, fehler: fehler.length ? fehler.join(' · ') : null };
}
