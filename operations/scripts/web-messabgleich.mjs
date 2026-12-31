#!/usr/bin/env node
// stdin: geprüfter Summenbericht oder {shop, ga} mit beiden vollständigen Exporten.
// Kein Netz, keine Rohdaten auf der Platte. Erst --speichern schreibt die freigegebenen Felder.
import fs from 'node:fs';
import path from 'node:path';
import { privatDir } from '../../scripts/dashboard-api/json-lesen.mjs';
import { abgleich, pruefeMessung } from '../lib/web-messabgleich.mjs';

let temp;
try {
  const d = JSON.parse(fs.readFileSync(0, 'utf8'));
  const ergebnis = d?.shop && d?.ga ? abgleich(d.shop, d.ga) : pruefeMessung(d);
  if (!ergebnis) throw Error();
  const text = JSON.stringify(ergebnis, null, 2) + '\n';
  if (!process.argv.includes('--speichern')) process.stdout.write(text);
  else {
    const privat = privatDir();
    const ziel = path.join(privat, 'kennzahlen', 'web-messabgleich.json');
    fs.mkdirSync(path.dirname(ziel), { recursive: true, mode: 0o700 });
    if (fs.existsSync(ziel)) {
      const alt = pruefeMessung(JSON.parse(fs.readFileSync(ziel, 'utf8')));
      if (!alt || alt.bis > ergebnis.bis || (alt.bis === ergebnis.bis && alt.von !== ergebnis.von)) throw Error();
    }
    temp = fs.mkdtempSync(path.join(privat, 'kennzahlen', '.messung-'));
    const datei = path.join(temp, 'summen.json');
    fs.writeFileSync(datei, text, { mode: 0o600, flag: 'wx' });
    fs.renameSync(datei, ziel);
  }
} catch {
  console.error('Kein Import. Bericht, Zeitraum, vorhandenen Stand und Schreibrechte prüfen.');
  process.exitCode = 1;
} finally {
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
}
