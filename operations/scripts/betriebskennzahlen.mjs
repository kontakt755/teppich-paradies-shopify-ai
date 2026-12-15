#!/usr/bin/env node
/**
 * Betriebskennzahlen: eine Zeile je Tag in $TP_PRIVAT_DIR/betriebskennzahlen/verlauf.json (Gesamtplan 15.12.2026,
 * Abschnitt 8). Nur lesen und die eigene Datei schreiben, ohne KI.
 *
 *   npm run -s betriebskennzahlen              # Trockenlauf: Kurzbericht, nichts schreiben
 *   npm run -s betriebskennzahlen -- --schreiben
 *
 * Quellen: offene Freigaben (operations/lib/freigabe-liste.mjs) und der Stand der Dienste
 * (routinenStand in operations/lib/routinen.mjs). Exit 0 = ok, 2 = nicht lesbar.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { offeneFreigaben } from '../lib/freigabe-liste.mjs';
import { routinenStand } from '../lib/routinen.mjs';
import { kennzahlZeile, kurzbericht, mitZeile } from '../lib/betriebskennzahlen.mjs';
import { heuteBerlin } from '../lib/angebote-abgleich.mjs';

const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
const datei = path.join(privat, 'betriebskennzahlen', 'verlauf.json');
const schreiben = process.argv.includes('--schreiben');

try {
  const jetzt = new Date();
  const tag = heuteBerlin(jetzt);
  const f = offeneFreigaben(privat, jetzt);
  if (f.fehler?.length) console.error(`Hinweis: ${f.fehler.length} Freigabe-Quelle(n) nicht lesbar`);
  const zeile = kennzahlZeile({ tag, offen: f.offen, dienste: routinenStand(privat, { jetzt }), jetzt });
  let alt = [];
  if (fs.existsSync(datei)) {
    const roh = JSON.parse(fs.readFileSync(datei, 'utf8'));
    if (roh?.version !== 1 || !Array.isArray(roh.zeilen)) throw new Error('verlauf.json hat eine unbekannte Form');
    alt = roh.zeilen;
  }
  const vorher = [...alt].reverse().find(z => z.tag < tag) || null;
  console.log(kurzbericht(zeile, vorher));
  if (schreiben) {
    fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
    const tmp = `${datei}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, zeilen: mitZeile(alt, zeile) })}\n`, { mode: 0o600 });
    fs.renameSync(tmp, datei);
    console.log(`Geschrieben: ${datei}`);
  } else console.log('Trockenlauf: nichts geschrieben (mit --schreiben eintragen).');
} catch (err) {
  console.error(`betriebskennzahlen: ${String(err?.message ?? err).slice(0, 200)}`);
  process.exit(2);
}
