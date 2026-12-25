#!/usr/bin/env node
/**
 * Bestelltext je Lieferant aus einem angenommenen Lexware-Angebot - nur Text zum Kopieren.
 *
 *   npm run -s angebot:bestelltext -- AG123            ein abgelegtes Angebot (Text)
 *   npm run -s angebot:bestelltext -- --alle           Uebersicht: wie viele vollstaendig, teilweise, unklar
 *   npm run -s angebot:bestelltext -- --datei a.json   Antwort(en) von get_lexware_quotation direkt, ohne Ablage
 *   npm run -s angebot:bestelltext -- --ablegen < a.json   Antworten privat ablegen (ohne Preise und Kontaktdaten)
 *
 * Sendet nichts, bestellt nichts, aendert keinen Status und nichts in Lexware. Die Ausgabe enthaelt Kunden- und
 * Lieferantennamen: nie ins Repository, in Issues oder PRs kopieren.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { artikelIndex, bestelltexte, alsText } from '../lib/bestelltext-angebot.mjs';
import { leseAngenommene, legeAngenommeneAb, schlankesAngebot } from '../lib/angenommene-angebote.mjs';
import { leseStammdaten, stammdatenPfad } from '../lib/lieferanten.mjs';
import { leseBelege, lieferbelegePfad } from '../lib/lieferbelege.mjs';

const AUFRUF = 'Aufruf: npm run -s angebot:bestelltext -- <AG-Nummer> | --alle | --datei <json> | --ablegen < json  [--json]';
const jsonOder = (datei, ersatz) => { try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return ersatz; throw e; } };

/** Alles, was bestelltexte() neben dem Angebot braucht - nur gelesen. */
export function kontextLesen(dir) {
  const lexikon = jsonOder(path.join(dir, 'lexikon', 'produkte.json'), null);
  if (!lexikon) throw new Error('Lexikon fehlt (npm run lexikon:export): ohne Artikelliste ist keine Zuordnung möglich');
  return {
    index: artikelIndex(lexikon), stammdaten: leseStammdaten(stammdatenPfad(dir)),
    belege: Object.values(leseBelege(lieferbelegePfad(dir)).belege || {}), auchBei: jsonOder(path.join(dir, 'lexikon', 'auch-bei.json'), {}).produkte || {},
  };
}

export function main(argv = process.argv.slice(2), { dir = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), log = console.log, fehler = console.error, stdin = () => fs.readFileSync(0, 'utf8'), jetzt = new Date() } = {}) {
  const json = argv.includes('--json');
  const rest = argv.filter(a => a !== '--json');
  if (rest.length === 1 && rest[0] === '--ablegen') {
    const r = legeAngenommeneAb(dir, JSON.parse(stdin()), jetzt);
    log(`${r.gelesen} Angebote gelesen, ${r.abgelegt} angenommene liegen in der Ablage.`);
    return 0;
  }
  let angebote;
  if (rest.length === 2 && rest[0] === '--datei') {
    const roh = JSON.parse(fs.readFileSync(rest[1], 'utf8'));
    angebote = (Array.isArray(roh) ? roh : [roh]).map(schlankesAngebot).filter(Boolean);
    if (!angebote.length) { fehler('Kein angenommenes Angebot in der Datei.'); return 1; }
  } else if (rest.length === 1 && (rest[0] === '--alle' || /^AG\d{3,}$/i.test(rest[0]))) {
    const alle = leseAngenommene(dir).angebote;
    angebote = rest[0] === '--alle' ? alle : alle.filter(a => a.voucherNumber.toUpperCase() === rest[0].toUpperCase());
    if (!angebote.length) { fehler(rest[0] === '--alle' ? 'Noch keine angenommenen Angebote abgelegt.' : `${rest[0]} liegt nicht in der Ablage (nicht angenommen, noch nicht abgeholt oder älter als 60 Tage).`); return 1; }
  } else { fehler(AUFRUF); return 2; }
  const kontext = kontextLesen(dir);
  const ergebnisse = angebote.map(angebot => bestelltexte({ angebot, ...kontext, jetzt }));
  if (json) log(JSON.stringify(ergebnisse, null, 1));
  else if (rest[0] === '--alle') {
    const zaehl = {};
    for (const r of ergebnisse) zaehl[r.ergebnis] = (zaehl[r.ergebnis] || 0) + 1;
    log(`${ergebnisse.length} angenommene Angebote: ${zaehl.vollstaendig || 0} mit vollständigem Bestelltext, ${zaehl.teilweise || 0} teilweise, ${zaehl.unklar || 0} unklar, ${zaehl.nichtsZuBestellen || 0} ohne Bestellung.`);
    for (const r of ergebnisse) log(`  ${r.nummer}  ${r.ergebnis}  ${r.bestellungen.reduce((n, b) => n + b.positionen, 0)} im Text, ${r.unklar.length} unklar`);
  } else log(ergebnisse.map(alsText).join('\n\n'));
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); } catch (e) { console.error(String(e?.message || e)); process.exitCode = 1; }
}
