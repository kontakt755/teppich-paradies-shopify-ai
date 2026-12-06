#!/usr/bin/env node
/**
 * Eignungs-Vorpruefung aus den abgelegten Vergabeunterlagen (ohne KI, ohne Netz). Logik:
 * operations/lib/ausschreibung-eignung.mjs. Schreibt EIGNUNG.md in jeden Verfahrensordner, dessen Unterlagen
 * neuer sind als die letzte Auswertung; abgegebene, verpasste und nicht gebotene Verfahren bleiben liegen.
 *
 *   npm run -s ausschreibungen:eignung                 # alle Ordner
 *   npm run -s ausschreibungen:eignung -- <ordnername> # nur dieser, immer neu
 *
 * Die Ausgabe nennt nur Ordnernamen und Zahlen. Exit 0 ok, 1 Fehler.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { pruefeAlle, pruefeOrdner, eckdatenLesen } from '../lib/ausschreibung-eignung.mjs';

export function main(argv = process.argv.slice(2), env = process.env) {
  const privat = privatDir(env);
  const [ordner, ...rest] = argv;
  if (rest.length || (ordner && !/^[a-z0-9][a-z0-9-]*$/.test(ordner))) { console.error('Aufruf: ausschreibung-eignung.mjs [ordnername]'); return 1; }
  const ergebnisse = ordner
    ? [pruefeOrdner(path.join(privat, 'ausschreibungen', ordner), { eckdaten: eckdatenLesen(privat), erzwingen: true })]
    : pruefeAlle(privat);
  for (const r of ergebnisse) {
    if (r.schritt === 'geschrieben') console.log(`${r.ordner}: EIGNUNG.md aus ${r.dateien} Datei(en)${r.unlesbar ? `, ${r.unlesbar} unlesbar` : ''}${r.kritisch.length ? ` – KRITISCH: ${r.kritisch.join(', ')}` : ''}`);
    else if (r.schritt === 'fehler') console.log(`${r.ordner}: Fehler (${r.grund})`);
  }
  const n = ergebnisse.filter(r => r.schritt === 'geschrieben').length;
  console.log(`${n} Auswertung(en) geschrieben, ${ergebnisse.length - n} unverändert oder ohne Unterlagen.`);
  return ergebnisse.some(r => r.schritt === 'fehler') ? 1 : 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = main();
}
