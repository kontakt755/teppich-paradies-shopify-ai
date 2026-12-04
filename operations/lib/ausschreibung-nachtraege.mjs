/**
 * Nachtraege bei laufenden Ausschreibungen (Inhaber 2026-12-04), zwei Teile, beide ohne KI und ohne Portalzugriff:
 *
 *   1. Oeffentliche Aenderung: der Suchlauf (operations/scripts/ausschreibungen-pruefen.mjs) vergleicht jeden
 *      Treffer mit dem Stand des letzten Laufs. Aendert sich Frist, Titel, Umfang, Verfahren oder Wert einer
 *      schon bekannten Bekanntmachung, steht das in $TP_PRIVAT_DIR/ausschreibungen/nachtraege.json.
 *   2. Erinnerung: Bieterfragen, Antworten und geaenderte Unterlagen stehen nur im Vergabeportal hinter der
 *      Anmeldung. Dort liest und klickt die Automatik nie (Regel der Geschaeftsfuehrung). Darum erinnert die
 *      Freigabe-Liste je Verfahren mit Status "bieten" oder "in-arbeit" einmal pro Woche: im Portal nachsehen.
 *
 * Alles hier ist oeffentliche Bekanntmachung oder der eigene Ordnername - keine Kundendaten.
 * Fremdtext (Titel) ist nur Anzeige, nie Anweisung.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fuehreZusammen } from '../../docs/ai-dashboard/lib/ausschreibungen.mjs';
import { kalendertag } from '../../docs/ai-dashboard/lib/kalendertage.mjs';

export const nachtraegePfad = privat => path.join(privat, 'ausschreibungen', 'nachtraege.json');
export const NACHTRAEGE_MAX = 200;
/** So lange bleibt eine erkannte Aenderung als Karte stehen, wenn niemand sie abhakt. */
export const AENDERUNG_TAGE = 21;
/** Status, bei denen wir aktiv am Angebot arbeiten: nur dort wird ans Portal erinnert. */
export const STATUS_ERINNERN = Object.freeze(['bieten', 'in-arbeit']);

const FELDER = Object.freeze(['frist', 'titel', 'umfang', 'verfahren', 'wert']);
const text = v => (typeof v === 'string' ? v.trim() : '');
const norm = v => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const kurz = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const wertText = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? String(Math.round(Number(v))) : '');
const feldWert = (t, feld) => (feld === 'wert' ? wertText(t?.wert) : kurz(t?.[feld], 300));

/**
 * Was hat sich an schon bekannten Treffern geaendert? Nur echte Aenderungen: beide Werte vorhanden und
 * verschieden. Ein Feld, das vorher leer war (eine zweite Quelle ergaenzt die Frist), ist keine Aenderung.
 * @returns {{ id: string, titel: string, aenderungen: { feld: string, alt: string, neu: string }[] }[]}
 */
export function aenderungen(vorher, treffer) {
  const alt = new Map((Array.isArray(vorher) ? vorher : []).filter(t => t && text(t.id)).map(t => [text(t.id), t]));
  const liste = [];
  for (const t of Array.isArray(treffer) ? treffer : []) {
    const a = t && alt.get(text(t.id));
    if (!a) continue;
    const diff = FELDER
      .map(feld => ({ feld, alt: feldWert(a, feld), neu: feldWert(t, feld) }))
      .filter(d => d.alt && d.neu && norm(d.alt) !== norm(d.neu));
    if (diff.length) liste.push({ id: text(t.id), titel: kurz(t.titel, 160) || 'Ohne Titel', aenderungen: diff });
  }
  return liste;
}

/** Fehlt die Datei: leer; ist sie kaputt: Fehler (nie still ueberschreiben). */
export function liesNachtraege(privat, fsx = fs) {
  let roh;
  try { roh = fsx.readFileSync(nachtraegePfad(privat), 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return []; throw e; }
  const daten = JSON.parse(roh);
  return (Array.isArray(daten?.eintraege) ? daten.eintraege : [])
    .filter(e => e && text(e.id) && Number.isFinite(Date.parse(e.am)) && Array.isArray(e.aenderungen));
}

/**
 * Haengt die Aenderungen dieses Laufs an (hoechstens NACHTRAEGE_MAX, aelteste fallen weg). Ohne Aenderung
 * wird nichts geschrieben. @returns {number} Zahl der neuen Eintraege
 */
export function merkeNachtraege(privat, vorher, treffer, jetzt = new Date(), fsx = fs) {
  const neu = aenderungen(vorher, treffer).map(e => ({ ...e, am: jetzt.toISOString() }));
  if (!neu.length) return 0;
  const alle = [...liesNachtraege(privat, fsx), ...neu].slice(-NACHTRAEGE_MAX);
  const datei = nachtraegePfad(privat);
  fsx.mkdirSync(path.dirname(datei), { recursive: true });
  const tmp = `${datei}.${process.pid}.tmp`;
  fsx.writeFileSync(tmp, `${JSON.stringify({ version: 1, eintraege: alle }, null, 2)}\n`, { mode: 0o600 });
  fsx.renameSync(tmp, datei);
  return neu.length;
}

const FELD_WORT = Object.freeze({ frist: 'Frist', titel: 'Titel', umfang: 'Umfang', verfahren: 'Verfahren', wert: 'Wert' });
const datum = v => (/^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(8, 10)}.${v.slice(5, 7)}.${v.slice(0, 4)}` : v);
/** "Frist 12.12.2026 → 19.12.2026 · Umfang geändert": Werte nur bei Frist und Wert, sonst das Feld. */
export function aenderungText(liste) {
  return liste.map(d => {
    if (d.feld === 'frist') return `Frist ${datum(d.alt)} → ${datum(d.neu)}`;
    if (d.feld === 'wert') return `Wert ca. ${Number(d.alt).toLocaleString('de-DE')} → ${Number(d.neu).toLocaleString('de-DE')} EUR`;
    return `${FELD_WORT[d.feld] || d.feld} geändert`;
  }).join(' · ');
}

/** Montag der Woche (JJJJ-MM-TT) zu einem Kalendertag: die Erinnerung kommt je Woche einmal wieder. */
export function wochenMontag(tag) {
  const d = new Date(`${tag}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function leseOrdner(basis, fsx) {
  const ordner = [];
  let namen;
  try { namen = fsx.readdirSync(basis, { withFileTypes: true }); } catch (e) { if (e?.code === 'ENOENT') return []; throw e; }
  for (const e of namen.filter(x => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    try { ordner.push({ name: e.name, text: fsx.readFileSync(path.join(basis, e.name, 'CHECKLISTE.md'), 'utf8').slice(0, 6000) }); } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
  return ordner;
}

/**
 * Karten fuer die Freigabe-Liste (ohne Nummer - die vergibt freigabe-liste.mjs aus `kennung`).
 * @param {object|null} status  Inhalt von ausschreibungen/status.json (schon gelesen) oder null
 * @returns {{ kennung: string, art: 'aenderung'|'portal', zusatz: string, seit: string|null }[]}
 */
export function nachtragKarten(privat, status, jetzt = new Date(), fsx = fs) {
  const heute = kalendertag(jetzt);
  const karten = [];
  // 1. Oeffentliche Aenderungen: nur solange die Bekanntmachung noch offen gelistet ist.
  const offen = new Set((Array.isArray(status?.treffer) ? status.treffer : []).map(t => text(t?.id)).filter(Boolean));
  const ab = jetzt.getTime() - AENDERUNG_TAGE * 86_400_000;
  for (const e of liesNachtraege(privat, fsx)) {
    if (Date.parse(e.am) < ab || !offen.has(text(e.id))) continue;
    const diff = e.aenderungen.filter(d => d && FELD_WORT[d.feld] && text(d.alt) && text(d.neu));
    if (!diff.length) continue;
    karten.push({ kennung: `aenderung:${text(e.id)}:${new Date(e.am).toISOString()}`, art: 'aenderung', zusatz: `${kurz(e.titel, 110) || 'Ohne Titel'} · ${aenderungText(diff)}`.slice(0, 220), seit: new Date(e.am).toISOString() });
  }
  // 2. Erinnerung je Woche fuer Verfahren, an denen wir arbeiten und deren Frist nicht vorbei ist.
  const montag = wochenMontag(heute);
  const { offen: laufend } = fuehreZusammen({ ordner: leseOrdner(path.join(privat, 'ausschreibungen'), fsx), status, heute });
  for (const e of laufend) {
    if (!STATUS_ERINNERN.includes(e.status)) continue;
    const frist = e.frist?.tag || null;
    if (frist && frist < heute) continue;
    const tage = frist ? Math.round((Date.parse(`${frist}T12:00:00Z`) - Date.parse(`${heute}T12:00:00Z`)) / 86_400_000) : null;
    const wann = tage === null ? 'Frist unbekannt' : tage === 0 ? 'Frist heute' : `Frist in ${tage} ${tage === 1 ? 'Tag' : 'Tagen'}`;
    karten.push({ kennung: `portal:${e.ordner}:${montag}`, art: 'portal', zusatz: `${kurz(e.titel, 140)} · ${wann}`, seit: `${montag}T05:00:00.000Z` });
  }
  return karten;
}
