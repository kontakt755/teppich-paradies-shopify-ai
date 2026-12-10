#!/usr/bin/env node
/**
 * Einmaliger Nachlauf: gespeicherte Lieferbelege nach den heutigen Regeln neu bewerten
 * (docs/ai-dashboard/lib/lieferbelege.mjs, neuBewertet).
 *
 *   node operations/scripts/lieferbelege-neu-bewerten.mjs              # Trockenlauf (Standard): nur zaehlen, nichts schreiben
 *   node operations/scripts/lieferbelege-neu-bewerten.mjs --schreiben  # Sicherungskopie anlegen, dann schreiben
 *
 * Aendert nur `art`/`artGrund` (zwischen "rechnung" und "beleg") und ergaenzt `refs.anhangNummern`. Entscheidungen von
 * Hand (`entscheidung`, `erledigt`, `quittiert`) und alle anderen Felder bleiben unveraendert. Schreibt unter der Sperre
 * des Postfach-Imports. Bezuege aus dem Belegarchiv werden nie gespeichert, sondern beim Lesen ergaenzt.
 * Ausgabe: nur Zahlen, keine Namen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lieferbelegePfad, leseBelege, mitSperre } from '../lib/lieferbelege.mjs';
import { neuBewertet } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';
import { archivBezuege } from '../lib/lieferbeleg-archiv.mjs';

/** Zaehlt (und ersetzt, wenn `aendern`) in `d.belege`; rein, damit Tests ohne Dateien auskommen. */
export function bewerteNeu(d, { aendern = false, archiv = null } = {}) {
  const z = { gesamt: 0, artGeaendert: 0, zuRechnung: 0, zuBeleg: 0, anhangNummern: 0, mitBestellbezug: 0, archivBestellbezug: 0 };
  for (const [id, b] of Object.entries(d.belege)) {
    z.gesamt += 1;
    const { beleg, geaendert } = neuBewertet(b);
    if (geaendert.art) { z.artGeaendert += 1; if (beleg.art === 'rechnung') z.zuRechnung += 1; else z.zuBeleg += 1; }
    if (geaendert.anhangNummern && beleg.refs.anhangNummern.length) z.anhangNummern += 1;
    const hatBezug = (beleg.refs?.betreffNummern?.length || beleg.refs?.textNummern?.length || beleg.refs?.anhangNummern?.length);
    if (!(b.refs?.betreffNummern?.length || b.refs?.textNummern?.length || b.refs?.anhangNummern?.length) && hatBezug) z.mitBestellbezug += 1;
    if (!hatBezug && archiv?.get(id)?.nummern?.length) z.archivBestellbezug += 1;
    if (aendern && (geaendert.art || geaendert.anhangNummern)) d.belege[id] = beleg;
  }
  return z;
}

function main() {
  const schreiben = process.argv.includes('--schreiben');
  const privat = process.env.TP_PRIVAT_DIR || path.join(process.env.HOME, 'teppich-paradies-analyse');
  const datei = lieferbelegePfad(privat);
  const archiv = archivBezuege(privat);
  if (!schreiben) {
    const z = bewerteNeu(leseBelege(datei), { archiv });
    console.log(`Trockenlauf (nichts geschrieben): ${JSON.stringify(z)}`);
    console.log('Schreiben: node operations/scripts/lieferbelege-neu-bewerten.mjs --schreiben');
    return;
  }
  const sicherung = `${datei}.vor-neu-bewerten-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.copyFileSync(datei, sicherung);
  fs.chmodSync(sicherung, 0o600);
  const z = mitSperre(datei, d => bewerteNeu(d, { aendern: true, archiv }));
  console.log(`Geschrieben: ${JSON.stringify(z)}\nSicherung: ${sicherung}`);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
