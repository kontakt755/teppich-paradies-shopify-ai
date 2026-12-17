#!/usr/bin/env node
/**
 * Bankumsaetze aus Lexware Office als Ergaenzung zum Commerzbank-Export (Benutzer 17.12.2026).
 *
 *   npm run -s bank:lexware -- <textdatei> [...]              # Probe: lesen und vergleichen, nichts schreiben
 *   npm run -s bank:lexware -- <textdatei> [...] --schreiben  # zusaetzlich in bank-export/ ablegen
 *
 * Textdatei: Seitentext von app.lexware.de, Finanzen > Umsaetze (Claude in Chrome, get_page_text), ab Seite 1
 * lueckenlos und so weit zurueck, dass sich der Zeitraum mit dem letzten Bank-Export ueberschneidet.
 * Geschrieben wird nur, wenn im gemeinsamen Zeitraum beide Seiten dieselben Buchungen kennen.
 * Die Ausgabe nennt nur Zahlen und Tage. Kein Zugriff auf Bank oder Lexware, keine Zahlung.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { auszugLesen } from '../lib/belege-bank.mjs';
import { BANK_EXPORT } from '../lib/auszug-telegram.mjs';
import { seitenLesen, vergleichen, alsCsv } from '../lib/lexware-umsaetze.mjs';
import { exporteZusammenfuehren } from './zahlung-sammeldatei.mjs';

export function lexwareLauf({ privat, texte, schreiben = false }) {
  const ordner = path.join(privat, ...BANK_EXPORT);
  const lexware = seitenLesen(texte);
  const bankDateien = fs.existsSync(ordner) ? fs.readdirSync(ordner).filter(n => /\.(csv|xml)$/i.test(n) && !/^(\.|lexware_)/i.test(n)) : [];
  const bank = exporteZusammenfuehren(bankDateien.map(n => auszugLesen(fs.readFileSync(path.join(ordner, n))).buchungen)).buchungen;
  const v = vergleichen(lexware, bank);
  let gesperrt = null;
  if (v.fehltInBank.length || v.fehltInLexware.length) gesperrt = 'Lexware passt nicht zum Bank-Export';
  else if (v.mehrdeutig.length) gesperrt = `gleich hohe Umsätze am ${v.mehrdeutig.join(', ')} nicht eindeutig, neuer Bank-Export nötig`;
  else if (!v.gleich) gesperrt = 'keine Überlappung mit dem Bank-Export, weiter zurück lesen';
  const datei = schreiben && !gesperrt ? `lexware_${v.lexVon}_${v.lexBis}.csv` : null;
  if (datei) {
    const temp = path.join(ordner, `.${datei}.${process.pid}.tmp`);
    fs.writeFileSync(temp, alsCsv(lexware), { mode: 0o600 });
    fs.renameSync(temp, path.join(ordner, datei));
  }
  return { gelesen: lexware.length, von: v.lexVon, bis: v.lexBis, bankBis: v.bankBis, gleich: v.gleich, neu: v.neu, fehltInBank: v.fehltInBank.length, fehltInLexware: v.fehltInLexware.length, gesperrt, datei };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const dateien = args.filter(a => !a.startsWith('--'));
    const fremd = args.filter(a => a.startsWith('--') && a !== '--schreiben');
    if (fremd.length || !dateien.length) throw new Error('Aufruf: bank:lexware -- <textdatei> [...] [--schreiben]');
    const r = lexwareLauf({ privat: privatDir(), texte: dateien.map(d => fs.readFileSync(d, 'utf8')), schreiben: args.includes('--schreiben') });
    console.log(JSON.stringify(r, null, 1));
    if (r.gesperrt) process.exitCode = 1;
  } catch (e) {
    console.error(String(e?.message || e));
    process.exitCode = 1;
  }
}
