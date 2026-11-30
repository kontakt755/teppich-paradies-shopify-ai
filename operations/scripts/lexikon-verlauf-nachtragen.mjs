#!/usr/bin/env node
/**
 * Einmaliger Nachtrag: geloeschte Farben und Produkte aus aelteren Lexikon-Staenden retten.
 *
 *   node operations/scripts/lexikon-verlauf-nachtragen.mjs [--privat-dir <pfad>] [--schreiben]
 *
 * Liest alle produkte-vorher.json / produkte-neu.json im Privatordner (Sicherungen der
 * Laeufe) und vergleicht sie mit dem heutigen Lexikon. Ohne --schreiben nur Zahlen.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entfalleneErmitteln, mitVerlauf } from '../lib/lexikon-verlauf.mjs';

const argv = process.argv.slice(2);
const dirIndex = argv.indexOf('--privat-dir');
const dir = dirIndex >= 0 ? argv[dirIndex + 1] : (process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'));
const ziel = path.join(dir, 'lexikon', 'produkte.json');

const lies = datei => { try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch { return null; } };
const dateien = fs.readdirSync(dir, { recursive: true })
  .filter(f => /(^|\/)produkte-(vorher|neu)\.json$/.test(f))
  .map(f => path.join(dir, f));
// Nur Staende im Lexikonformat (erstellt + produkte); andere Exporte heissen zufaellig gleich.
const staende = dateien.map(lies).filter(m => m?.erstellt && Array.isArray(m.produkte))
  .map(m => ({ erstellt: m.erstellt, produkte: m.produkte, archiviert: m.archiviert }))
  .sort((a, b) => String(a.erstellt).localeCompare(String(b.erstellt)));
const modell = lies(ziel);
if (!modell) throw new Error(`Kein Lexikon unter ${ziel}`);

const zahl = liste => `${liste.length} Produkte, ${liste.reduce((s, p) => s + p.varianten.length, 0)} Farben/Ausfuehrungen (davon ${liste.filter(p => p.ganzWeg).length} Produkte ganz weg)`;
console.log(`${staende.length} aeltere Staende${staende.length ? ` (${staende[0].erstellt.slice(0, 10)} bis ${staende.at(-1).erstellt.slice(0, 10)})` : ''}`);
if (!argv.includes('--schreiben')) {
  console.log(`Probelauf: ${zahl(entfalleneErmitteln({ neu: modell, aeltere: staende }))}. Mit --schreiben uebernehmen.`);
} else {
  const fertig = mitVerlauf(modell, ziel, { aeltere: staende });
  fs.writeFileSync(`${ziel}.tmp`, JSON.stringify(fertig, null, 2));
  fs.renameSync(`${ziel}.tmp`, ziel);
  console.log(`Uebernommen: ${zahl(fertig.entfallen)}`);
}
