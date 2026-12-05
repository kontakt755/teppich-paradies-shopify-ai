import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { bestand, alsBaseline, vergleiche } from './gestaltung-guard.mjs';

const wurzel = process.cwd();
const pfad = path.join(wurzel, 'qa/gestaltung-baseline.json');
const dateien = bestand(wurzel);

if (process.argv.includes('--schreiben')) {
  const neu = alsBaseline(dateien);
  fs.writeFileSync(pfad, `${JSON.stringify(neu, null, 1)}\n`);
  console.log(`Gestaltungs-Guard: Baseline geschrieben (${Object.keys(neu).length} Dateien mit festen Werten).`);
  process.exit(0);
}

const baseline = JSON.parse(fs.readFileSync(pfad, 'utf8'));
const { fehler, gesunken } = vergleiche(dateien, baseline);
const NAME = { hex: 'feste Farben', radius: 'feste Radien' };
const TOKEN = {
  hex: 'Token nehmen: var(--tp-ink|muted|flaeche-2|linie|linie-2|linie-eingabe|kauf|preis|fehler|status, Rueckfallwert)',
  radius: 'Token nehmen: var(--tp-r-knopf, 6px), var(--tp-r-karte, 10px) oder var(--tp-r-pille, 999px)',
};
for (const f of fehler) {
  console.log(`FEHLER ${f.datei}: ${f.ist} ${NAME[f.art]}, erlaubt ${f.soll} (Baseline). ${TOKEN[f.art]} (snippets/tp-gestaltung.liquid).`);
  for (const s of f.stellen) console.log(`  Zeile ${s.zeile}: ${s.wert}`);
}
if (!fehler.length && gesunken.length) {
  console.log(`Hinweis: ${gesunken.length} Eintraege liegen unter der Baseline - mit "npm run gestaltung:guard -- --schreiben" senken.`);
}
console.log(`Gestaltungs-Guard: ${Object.keys(dateien).length} Dateien geprueft, ${fehler.length} Fehler.`);
process.exit(fehler.length ? 1 : 0);
