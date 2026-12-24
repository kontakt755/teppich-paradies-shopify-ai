#!/usr/bin/env node
/**
 * Verschnitt je Bestellposition: bestellte gegen verkaufte Flaeche - liest nur, bestellt und aendert nichts.
 *
 *   npm run -s verschnitt                    # Summen je Monat und Lieferant, Positionen mit Mehrflaeche
 *   npm run -s verschnitt -- --alle          # auch Positionen ohne Mehrflaeche
 *   npm run -s verschnitt -- --json <datei>  # Zeilen und Summen zusaetzlich als JSON (nur ausserhalb des Repositorys)
 *
 * Quellen im Privatordner: Bestellungen, Auftragsfluss, Stammdaten, gelesene Auftragsbestaetigungen (`pdf.ab`) und die
 * Belegsammlung der neuesten Rentabilitaetsrechnung (rentabilitaet-JJJJ-MM-TT/belege-daten.json). Regeln: ../lib/verschnitt.mjs.
 * Die Summe in Euro steht nur im Control Center unter Onlineshop > Gewinn je Kauf (nur Inhaber).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verschnittJePosition, verschnittSummen, verschnittText, abFlaechen } from '../lib/verschnitt.mjs';
import { stammdatenFuer } from '../lib/lieferanten.mjs';
import { pruefeZiel } from './kennzahlen-export.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Belegsammlung der neuesten Rentabilitaetsrechnung; fehlt sie, bleibt nur AB, Bestellmass und Rechnung. */
export function leseBelegsammlung(dir) {
  const ordner = fs.readdirSync(dir).filter(n => /^rentabilitaet-\d{4}-\d{2}-\d{2}$/.test(n) && fs.existsSync(path.join(dir, n, 'belege-daten.json'))).sort().at(-1);
  return ordner ? JSON.parse(fs.readFileSync(path.join(dir, ordner, 'belege-daten.json'), 'utf8')).kauefe ?? {} : {};
}

export async function verschnittLauf({ privatDir }) {
  const { createApi } = await import('../../scripts/dashboard-api.mjs');
  const api = createApi({ root: ROOT, privatDirPath: privatDir, gh: async () => '' });
  const kontext = api._belegKontext();
  if (!kontext.verfuegbar) return { verfuegbar: false, hinweis: kontext.hinweis };
  const { k } = kontext;
  const zeilen = verschnittJePosition(k.modell.auftraege, {
    statusAlle: k.statusAlle, kaeufe: leseBelegsammlung(privatDir),
    abM2: abFlaechen(api._abAbgleich(kontext, { tage: 400 }).befunde),
    stammdatenVon: id => stammdatenFuer(k.stammdaten, id),
  });
  return { verfuegbar: true, zeilen };
}

export async function main(argv = process.argv.slice(2), { privatDir = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse') } = {}) {
  const i = argv.indexOf('--json');
  const ziel = i >= 0 ? argv[i + 1] : null;
  if (i >= 0 && !ziel) { console.error('--json braucht einen Dateipfad'); return 2; }
  if (ziel) pruefeZiel(ziel);
  const r = await verschnittLauf({ privatDir });
  if (!r.verfuegbar) { console.error(r.hinweis || 'Bestelldaten fehlen.'); return 2; }
  console.log(verschnittText(r.zeilen, { alle: argv.includes('--alle') }));
  if (ziel) fs.writeFileSync(ziel, `${JSON.stringify({ summen: verschnittSummen(r.zeilen), zeilen: r.zeilen }, null, 2)}\n`, { mode: 0o600 });
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(c => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 2; });
}
