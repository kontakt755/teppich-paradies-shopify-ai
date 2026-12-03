#!/usr/bin/env node
/**
 * Uebersicht aller Automationen, rein lesend (Logik: operations/lib/automationen-uebersicht.mjs).
 *
 *   npm run -s automationen:uebersicht            # Tabelle und Zeile "Auffällig: …"
 *   npm run -s automationen:uebersicht -- --json  # dasselbe als JSON
 *
 * Exit 0 immer, wenn gelesen werden konnte (auch bei Auffaelligem); 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sammleUebersicht, rendere } from '../lib/automationen-uebersicht.mjs';

export function main(argv = process.argv.slice(2), deps = {}) {
  const aus = deps.aus || console.log;
  const unbekannt = argv.filter(a => a !== '--json');
  if (unbekannt.length) { (deps.fehler || console.error)(`Unbekanntes Argument: ${unbekannt.join(' ')} (erlaubt: --json)`); return 2; }
  const u = sammleUebersicht({ jetzt: deps.jetzt || new Date(), env: deps.env || process.env, home: deps.home }, deps.quellen || {});
  aus(argv.includes('--json') ? JSON.stringify(u, null, 2) : rendere(u));
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
