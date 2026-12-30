#!/usr/bin/env node
/**
 * Bestell-Ampel: geschaetzter Deckungsbeitrag je Warenbestellung - liest nur, aendert und sendet nichts.
 *
 *   npm run -s bestell-ampel                    # rot, gelb und nicht berechenbar der letzten 14 Tage
 *   npm run -s bestell-ampel -- --tage 60       # anderer Zeitraum
 *   npm run -s bestell-ampel -- --alle          # auch unauffaellige Bestellungen
 *   npm run -s bestell-ampel -- --probe <csv>   # alle Bestellungen wie am Eingangstag schaetzen und gegen eine gepruefte
 *                                                 Auswertung stellen (Spalten name;db, optional netto; Trennzeichen ;)
 *   npm run -s bestell-ampel -- --probe <csv> --heute   # dasselbe mit dem Wissen von heute, ohne den eigenen Beleg
 *   npm run -s bestell-ampel -- --kosten        # dazu je Bestellung die Kostenposten: tatsaechlich, geschaetzt, unbekannt
 *
 * Regeln: ../lib/bestell-ampel.mjs. Anzeige: Control Center, "Heute" > Warenbestellungen (nur Inhaber).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vergleiche } from '../lib/bestell-ampel.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const wert = (argv, name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] ?? null : null; };

/** Spalten `name` und `db` einer Auswertung (Semikolon, Punkt als Dezimalzeichen). */
export function leseGeprueft(text) {
  const [kopf, ...zeilen] = text.trim().split(/\r?\n/).map(l => l.split(';'));
  const n = kopf.indexOf('name'), d = kopf.indexOf('db');
  if (n < 0 || d < 0) throw new Error('Die CSV braucht die Spalten name und db.');
  return new Map(zeilen.filter(z => Number.isFinite(Number(z[d]))).map(z => [z[n], Number(z[d])]));
}

export function probeText(v) {
  const liste = l => l.map(p => `${p.name} (geprüft ${p.soll}, geschätzt ${p.db})`).join(', ') || 'keine';
  return [
    `Verglichen ${v.verglichen}, berechenbar ${v.gerechnet}, nicht berechenbar ${v.unbekannt.length}.`,
    `Mittlere Abweichung (Median) ${v.medianAbweichung ?? '–'} €, Summe ${v.summeAbweichung} €.`,
    `Auffällig laut Prüfung ${v.auffaellig}, davon erkannt ${v.getroffen}.`,
    `Verpasst: ${liste(v.verpasst)}`, `Falscher Alarm: ${liste(v.falscherAlarm)}`, `Nur Spanne (Weg offen): ${liste(v.wegOffen)}`,
    `Größte Abweichungen: ${liste(v.groesste)}`,
    `Nicht berechenbar: ${v.unbekannt.map(p => `${p.name} ${p.titel}`).join(' | ') || 'keine'}`,
  ].join('\n');
}

const betrag = x => (x === null ? 'unbekannt' : `${x.toFixed(2)} €`);
export function kostenText(k) {
  return [...k.posten.map(p => `    ${p.art}${p.enthaltenIn ? ` (in ${p.enthaltenIn})` : ''}: ${p.betrag === null ? 'unbekannt' : `${betrag(p.betrag)} ${p.stand}`}${p.grundlage ? ` · ${p.grundlage}` : ''}`),
    `    Rohertrag ${betrag(k.rohertrag)} | Deckungsbeitrag vor Werbung ${betrag(k.dbVorWerbung)} | nach Werbung ${betrag(k.dbNachWerbung)} | nach allen Kosten ${betrag(k.vollkosten)}`].join('\n');
}

export async function main(argv = process.argv.slice(2), { privatDir = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse') } = {}) {
  const { createApi } = await import('../../scripts/dashboard-api.mjs');
  const api = createApi({ root: ROOT, privatDirPath: privatDir, gh: async () => '' });
  const probe = argv.includes('--probe');
  const csv = wert(argv, '--probe');
  const tage = Number(wert(argv, '--tage') ?? 14);
  if (probe && !csv || !(tage > 0)) { console.error('Aufruf: npm run -s bestell-ampel -- [--tage <n>] [--alle] [--kosten] [--probe <csv> [--heute]]'); return 2; }
  const r = api.bestellAmpel(null, probe ? { tage: 36500, probe: argv.includes('--heute') ? 'heute' : true } : { tage, kosten: argv.includes('--kosten') });
  if (!r.verfuegbar) { console.error(r.hinweis); return 1; }
  if (probe) { console.log(probeText(vergleiche(r.bestellungen, leseGeprueft(fs.readFileSync(csv, 'utf8'))))); return 0; }
  const liste = r.bestellungen.filter(b => argv.includes('--alle') || b.stufe || b.unbekannt || b.vorlaeufig);
  console.log(`${r.bestellungen.length} Warenbestellungen in ${tage} Tagen, ${r.bestellungen.filter(b => b.stufe === 'rot').length} rot, ${r.bestellungen.filter(b => b.stufe === 'gelb').length} gelb, ${r.bestellungen.filter(b => b.unbekannt).length} nicht berechenbar.`);
  for (const b of liste) {
    console.log(`${b.name} ${b.stufe ?? (b.unbekannt ? 'offen' : b.vorlaeufig ? 'vorläufig' : 'ok')}: ${b.wort} · ${b.titel}`);
    if (b.kosten) console.log(kostenText(b.kosten));
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
